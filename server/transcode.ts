import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { DEFAULT_AUDIO_TRANSCODE_IDS } from '../shared/transcode'
import type { Channel } from '../shared/types'

export interface TranscodeInput {
  manifestUrl: string
  referrer: string
  userAgent: string
}

export interface TranscodeSegment {
  filePath: string
  contentType: string
}

export interface TranscodeManagerOptions {
  /** Resolves the final HLS URL (after redirects) and the headers to use. */
  resolveInput: (channel: Channel) => Promise<TranscodeInput>
  idleTimeoutMs?: number
  ffmpegPath?: string
  log?: (message: string) => void
}

export interface TranscodeSession {
  channelId: string
  dir: string
  process: ChildProcess
  lastAccess: number
  stderr: string
  error?: string
  stopped: boolean
  starting: boolean
  cleanupScheduled: boolean
}

const STARTUP_TIMEOUT_MS = 25_000
const DEFAULT_IDLE_TIMEOUT_MS = 60_000
const RETIRED_DIR_TTL_MS = 30_000
const SEGMENT_TYPES: Record<string, string> = {
  '.ts': 'video/mp2t',
  '.m4s': 'video/mp4',
  '.mp4': 'video/mp4',
  '.aac': 'audio/aac',
}

/**
 * Runs one ffmpeg per channel on demand, copies the video and re-encodes the
 * audio to AAC. The generated HLS playlist uses relative segment names, so it
 * can be served from `/live/:channelId/transcode/index.m3u8` and the segments
 * from `/live/:channelId/transcode/:file`.
 */
export class TranscodeManager {
  private readonly sessions = new Map<string, TranscodeSession>()
  private readonly starting = new Map<string, Promise<TranscodeSession>>()
  private readonly channelIds: Set<string>
  private readonly resolveInput: (channel: Channel) => Promise<TranscodeInput>
  private readonly idleTimeoutMs: number
  private readonly ffmpegPath: string
  private readonly log: (message: string) => void
  private readonly sweeper: NodeJS.Timeout
  private ffmpegAvailable: boolean | null = null

  constructor(options: TranscodeManagerOptions) {
    this.resolveInput = options.resolveInput
    this.idleTimeoutMs = Math.max(15_000, options.idleTimeoutMs ?? DEFAULT_IDLE_TIMEOUT_MS)
    this.ffmpegPath = options.ffmpegPath?.trim() || 'ffmpeg'
    this.log = options.log ?? ((message) => console.log(message))
    this.channelIds = parseChannelIds(process.env.AUDIO_TRANSCODE_IDS)

    this.sweeper = setInterval(() => this.sweep(), 15_000)
    this.sweeper.unref()
  }

  /** True when the channel should be served through ffmpeg with AAC audio. */
  shouldTranscode(channelId: string, audioParam?: string): boolean {
    if (audioParam !== undefined) {
      const value = audioParam.trim().toLowerCase()
      if (['aac', 'transcode', '1', 'true', 'on'].includes(value)) return true
      if (['copy', 'direct', '0', 'false', 'off'].includes(value)) return false
    }

    return this.channelIds.has('*') || this.channelIds.has(channelId.toLowerCase())
  }

  /** Human-readable channel list, used in the startup log. */
  describeChannels(): string {
    if (this.channelIds.has('*')) return 'todos'
    const ids = [...this.channelIds].sort()
    return ids.length > 0 ? ids.join(', ') : 'ninguno'
  }

  /** Master playlist that points the player to the shared transcode session. */
  masterPlaylist(channelId: string): string {
    const variant = `/live/${encodeURIComponent(channelId)}/transcode/index.m3u8`
    return [
      '#EXTM3U',
      '#EXT-X-VERSION:3',
      '#EXT-X-STREAM-INF:BANDWIDTH=6000000',
      variant,
      '',
    ].join('\n')
  }

  /** Starts ffmpeg if it is not running and returns the shared session. */
  async ensureSession(channel: Channel): Promise<TranscodeSession> {
    const existing = this.sessions.get(channel.id)
    if (existing && !existing.stopped) {
      existing.lastAccess = Date.now()
      return existing
    }

    const pending = this.starting.get(channel.id)
    if (pending) return pending

    const promise = this.startSession(channel)
    this.starting.set(channel.id, promise)
    try {
      return await promise
    } finally {
      this.starting.delete(channel.id)
    }
  }

  /** Returns the current media playlist, creating the session if needed. */
  async getPlaylist(channel: Channel): Promise<string> {
    const session = await this.ensureSession(channel)
    session.lastAccess = Date.now()
    const playlistPath = path.join(session.dir, 'index.m3u8')

    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        return await readFile(playlistPath, 'utf8')
      } catch (error) {
        if (attempt === 2) throw error
        await delay(150)
      }
    }

    throw new Error('No se pudo leer la lista de reproducción transcodificada')
  }

  /** Resolves a segment inside the active session, if it exists. */
  getSegment(channelId: string, file: string): TranscodeSegment | null {
    if (!/^[A-Za-z0-9._-]+$/.test(file)) return null

    const extension = path.extname(file).toLowerCase()
    const contentType = SEGMENT_TYPES[extension]
    if (!contentType) return null

    const session = this.sessions.get(channelId)
    if (!session || session.stopped) return null
    session.lastAccess = Date.now()

    return {
      filePath: path.join(session.dir, file),
      contentType,
    }
  }

  /** Stops every ffmpeg process (used on SIGINT/SIGTERM). */
  stopAll(): void {
    clearInterval(this.sweeper)
    for (const session of [...this.sessions.values()]) {
      this.stopSession(session)
    }
  }

  private async startSession(channel: Channel): Promise<TranscodeSession> {
    this.assertFfmpeg()

    const input = await this.resolveInput(channel)
    const dir = await mkdtemp(path.join(tmpdir(), `canales-${safeName(channel.id)}-`))
    const playlistPath = path.join(dir, 'index.m3u8')
    // A per-session token keeps segment names unique across restarts, so a
    // client or cache cannot confuse a new session with an old one.
    const segmentToken = randomBytes(4).toString('hex')
    const args = [
      '-hide_banner',
      '-loglevel',
      'warning',
      '-nostdin',
      '-y',
      '-user_agent',
      input.userAgent,
      '-referer',
      input.referrer,
      '-reconnect',
      '1',
      '-reconnect_streamed',
      '1',
      '-reconnect_delay_max',
      '5',
      '-rw_timeout',
      '15000000',
      '-i',
      input.manifestUrl,
      '-map',
      '0:v:0?',
      '-map',
      '0:a:0?',
      '-c:v',
      'copy',
      '-c:a',
      'aac',
      '-b:a',
      '128k',
      '-ac',
      '2',
      '-sn',
      '-dn',
      '-avoid_negative_ts',
      'make_zero',
      '-f',
      'hls',
      '-hls_time',
      '4',
      '-hls_list_size',
      '6',
      '-hls_flags',
      'delete_segments+omit_endlist+independent_segments+temp_file',
      // Keep segment names and the media sequence monotonic across restarts,
      // so clients and caches do not confuse a new session with an old one.
      '-hls_start_number_source',
      'epoch',
      '-hls_segment_filename',
      path.join(dir, `segment-${segmentToken}-%06d.ts`),
      playlistPath,
    ]

    const child = spawn(this.ffmpegPath, args, {
      stdio: ['ignore', 'ignore', 'pipe'],
    })

    const session: TranscodeSession = {
      channelId: channel.id,
      dir,
      process: child,
      lastAccess: Date.now(),
      stderr: '',
      stopped: false,
      starting: true,
      cleanupScheduled: false,
    }

    child.stderr?.on('data', (chunk: Buffer) => {
      session.stderr = (session.stderr + chunk.toString()).slice(-8_000)
    })

    child.once('error', (error) => {
      session.error = error.message
      session.stopped = true
      if (this.sessions.get(channel.id) === session) {
        this.sessions.delete(channel.id)
      }
      this.scheduleCleanup(session)
    })

    child.once('exit', (code, signal) => {
      const wasStopped = session.stopped
      session.stopped = true
      if (this.sessions.get(channel.id) === session) {
        this.sessions.delete(channel.id)
      }
      if (!wasStopped) {
        const detail =
          session.error ||
          lastLines(session.stderr) ||
          `ffmpeg terminó (${signal ?? code ?? 'sin código'})`
        this.log(`[transcode] ${channel.name}: ${detail}`)
      }
      this.scheduleCleanup(session)
    })

    this.sessions.set(channel.id, session)

    try {
      await this.waitForPlaylist(session)
    } catch (error) {
      session.starting = false
      this.stopSession(session)
      throw error
    }

    session.starting = false
    session.lastAccess = Date.now()
    return session
  }

  private async waitForPlaylist(session: TranscodeSession): Promise<void> {
    const playlistPath = path.join(session.dir, 'index.m3u8')
    const deadline = Date.now() + STARTUP_TIMEOUT_MS

    while (Date.now() < deadline) {
      if (session.stopped) {
        throw new Error(
          session.error ||
            lastLines(session.stderr) ||
            'ffmpeg terminó antes de generar la lista de reproducción',
        )
      }

      try {
        const info = await stat(playlistPath)
        if (info.size > 0) return
      } catch {
        // ffmpeg todavía no escribió la lista; seguimos esperando.
      }

      session.lastAccess = Date.now()
      await delay(200)
    }

    throw new Error('ffmpeg no generó la lista de reproducción a tiempo')
  }

  private assertFfmpeg(): void {
    if (this.ffmpegAvailable === true) return
    if (this.ffmpegAvailable === false) {
      throw new Error(
        `ffmpeg no está disponible (${this.ffmpegPath}). Instalalo o configurá FFMPEG_PATH.`,
      )
    }

    const result = spawnSync(this.ffmpegPath, ['-version'], { stdio: 'ignore' })
    this.ffmpegAvailable = !result.error && result.status === 0

    if (!this.ffmpegAvailable) {
      throw new Error(
        `ffmpeg no está disponible (${this.ffmpegPath}). Instalalo o configurá FFMPEG_PATH.`,
      )
    }
  }

  private sweep(): void {
    const now = Date.now()
    for (const session of [...this.sessions.values()]) {
      if (session.starting) continue
      if (now - session.lastAccess > this.idleTimeoutMs) {
        this.stopSession(session)
      }
    }
  }

  private stopSession(session: TranscodeSession): void {
    if (session.stopped) return
    session.stopped = true
    if (this.sessions.get(session.channelId) === session) {
      this.sessions.delete(session.channelId)
    }
    session.process.kill('SIGTERM')

    const killTimer = setTimeout(() => {
      session.process.kill('SIGKILL')
    }, 5_000)
    killTimer.unref()
  }

  private scheduleCleanup(session: TranscodeSession): void {
    if (session.cleanupScheduled) return
    session.cleanupScheduled = true

    const cleanup = setTimeout(() => {
      void rm(session.dir, { recursive: true, force: true })
    }, RETIRED_DIR_TTL_MS)
    cleanup.unref()
  }
}

function parseChannelIds(value: string | undefined): Set<string> {
  if (value === undefined || value.trim() === '') {
    return new Set(DEFAULT_AUDIO_TRANSCODE_IDS.map((id) => id.toLowerCase()))
  }

  const trimmed = value.trim().replace(/^['"]|['"]$/g, '')
  const normalized = trimmed.toLowerCase()

  if (['0', 'off', 'none', 'false', 'no'].includes(normalized)) return new Set()
  if (['*', 'all', 'todos'].includes(normalized)) return new Set(['*'])

  return new Set(
    trimmed
      .split(',')
      .map((id) => id.trim().toLowerCase())
      .filter(Boolean),
  )
}

function safeName(value: string): string {
  return value.replace(/[^A-Za-z0-9._-]+/g, '_').slice(0, 40)
}

function lastLines(value: string, count = 8): string {
  return value.trim().split(/\r?\n/).slice(-count).join(' ').slice(-1_200)
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}
