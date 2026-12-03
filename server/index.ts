import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs'
import { stat } from 'node:fs/promises'
import path from 'node:path'
import { Readable } from 'node:stream'
import { serve } from '@hono/node-server'
import { serveStatic } from '@hono/node-server/serve-static'
import { Hono, type Context } from 'hono'
import { cors } from 'hono/cors'
import { categoryLabel, OFFICIAL_SOURCES } from '../shared/official-sources'
import { TranscodeManager } from './transcode'
import { resolveYouTubeLive, resolveYouTubeVideo, youtubeHlsEnabled } from './youtube-live'
import type {
  CatalogEntry,
  Channel,
  EpgFile,
  PlaybackSource,
  StatusFile,
} from '../shared/types'

const ROOT = process.cwd()
const DATA_DIR = path.join(ROOT, 'data')
const PORT = Number(process.env.PORT ?? 8787)
const UA =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'

interface CatalogFile {
  generatedAt: string
  source: string
  channels: CatalogEntry[]
}

function loadCatalog(): CatalogFile {
  const file = path.join(DATA_DIR, 'catalog.json')
  if (!existsSync(file)) {
    console.warn('No existe data/catalog.json. Ejecutá `pnpm sync:catalog`.')
    return { generatedAt: '', source: '', channels: [] }
  }
  return JSON.parse(readFileSync(file, 'utf8')) as CatalogFile
}

const catalog = loadCatalog()

const channels: Channel[] = catalog.channels.map((entry) => {
  const official = OFFICIAL_SOURCES[entry.id] ?? []
  const publicSources: PlaybackSource[] = (entry.streams ?? []).map((stream) => ({
    kind: 'hls',
    label: `Señal pública${stream.quality ? ` · ${stream.quality}` : ''}`,
    url: stream.url,
    tier: 'public',
    proxy: true,
    ...(stream.referrer ? { referrer: stream.referrer } : {}),
    ...(stream.userAgent ? { userAgent: stream.userAgent } : {}),
  }))

  const sources = [...official, ...publicSources]

  return {
    ...entry,
    streams: undefined,
    sources,
    official: official.length > 0,
    available: sources.length > 0,
  }
})

const channelsById = new Map(channels.map((channel) => [channel.id, channel]))

function loadStatus(): StatusFile {
  const file = path.join(DATA_DIR, 'status.json')
  if (!existsSync(file)) return { updatedAt: '', results: {} }
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as StatusFile
  } catch {
    return { updatedAt: '', results: {} }
  }
}

const EMPTY_EPG: EpgFile = {
  generatedAt: '',
  timezone: 'America/Argentina/Buenos_Aires',
  channels: {},
}

let epgCache: { mtimeMs: number; data: EpgFile } | null = null

function loadEpg(): EpgFile {
  const file = path.join(DATA_DIR, 'epg.json')
  try {
    const stat = statSync(file)
    if (epgCache && epgCache.mtimeMs === stat.mtimeMs) return epgCache.data

    const data = JSON.parse(readFileSync(file, 'utf8')) as EpgFile
    epgCache = { mtimeMs: stat.mtimeMs, data }
    return data
  } catch {
    return EMPTY_EPG
  }
}

function isPrivateHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '')
  if (host === 'localhost' || host.endsWith('.local') || host === '0.0.0.0') return true
  if (host === '::1' || host === '::') return true

  const match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/)
  if (!match) return false
  const [a, b] = [Number(match[1]), Number(match[2])]
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 100 && b >= 64 && b <= 127)
  )
}

function proxyUrl(
  absoluteUrl: string,
  headers: ProxyHeaders = {},
  kind?: ProxyKind,
): string {
  const params = new URLSearchParams({ url: absoluteUrl })
  if (headers.referrer) params.set('ref', headers.referrer)
  if (headers.userAgent) params.set('ua', headers.userAgent)
  return `/proxy/${proxyFileName(absoluteUrl, kind)}?${params.toString()}`
}

interface ProxyHeaders {
  referrer?: string
  userAgent?: string
}

type ProxyKind = 'playlist' | 'segment' | 'map' | 'key' | 'subtitle'

const SEGMENT_EXTENSIONS = new Set([
  'ts',
  'm4s',
  'mp4',
  'm4a',
  'aac',
  'ac3',
  'eac3',
  'vtt',
  'webvtt',
  'jpg',
  'jpeg',
  'png',
  'webp',
])

function extensionOf(value: string): string {
  try {
    const match = /\.([a-z0-9]{1,5})$/i.exec(new URL(value).pathname)
    return match ? match[1].toLowerCase() : ''
  } catch {
    return ''
  }
}

/**
 * ffmpeg (used by Jellyfin) validates HLS segment extensions from the URL
 * path, not from the query string. Keep a meaningful filename so
 * `/proxy/segment.ts?...` and `/proxy/playlist.m3u8?...` are accepted.
 */
function proxyFileName(absoluteUrl: string, kind?: ProxyKind): string {
  const extension = extensionOf(absoluteUrl)

  if (kind === 'playlist' || extension === 'm3u8') return 'playlist.m3u8'
  if (kind === 'key' || extension === 'key') return 'key.key'
  if (kind === 'map') return extension === 'm4s' ? 'init.m4s' : 'init.mp4'
  if (kind === 'subtitle' || extension === 'vtt' || extension === 'webvtt') {
    return 'subtitle.vtt'
  }
  if (extension && SEGMENT_EXTENSIONS.has(extension)) return `segment.${extension}`
  return 'segment.ts'
}

function rewritePlaylist(body: string, baseUrl: URL, headers: ProxyHeaders = {}): string {
  let nextKind: ProxyKind | undefined

  return body
    .split(/\r?\n/)
    .map((line) => {
      const kind = nextKind
      nextKind = undefined
      const trimmed = line.trim()
      if (!trimmed) return line

      if (trimmed.startsWith('#')) {
        const isStreamInf = /^#EXT-X-STREAM-INF\b/i.test(trimmed)
        const isIFrameStreamInf = /^#EXT-X-I-FRAME-STREAM-INF\b/i.test(trimmed)
        let uriKind: ProxyKind | undefined

        if (isStreamInf) nextKind = 'playlist'
        if (isStreamInf || isIFrameStreamInf) uriKind = 'playlist'
        else if (/^#EXT-X-MEDIA\b/i.test(trimmed)) uriKind = 'playlist'
        else if (/^#EXT-X-MAP\b/i.test(trimmed)) uriKind = 'map'
        else if (/^#EXT-X-(?:SESSION-)?KEY\b/i.test(trimmed)) uriKind = 'key'
        else if (/^#EXT-X-RENDITION-REPORT\b/i.test(trimmed)) uriKind = 'playlist'
        else if (/^#EXT-X-(?:PART|PRELOAD-HINT)\b/i.test(trimmed)) uriKind = 'segment'

        return line.replace(/URI="([^"]+)"/g, (_whole, uri: string) => {
          try {
            const absolute = new URL(uri, baseUrl)
            if (absolute.protocol !== 'http:' && absolute.protocol !== 'https:') {
              return _whole
            }
            return `URI="${proxyUrl(absolute.toString(), headers, uriKind)}"`
          } catch {
            return _whole
          }
        })
      }

      try {
        const absolute = new URL(trimmed, baseUrl)
        if (absolute.protocol !== 'http:' && absolute.protocol !== 'https:') return line
        return proxyUrl(absolute.toString(), headers, kind)
      } catch {
        return line
      }
    })
    .join('\n')
}

function publicBaseUrl(c: Context): string {
  const configured = process.env.PUBLIC_BASE_URL?.trim()
  if (configured) return configured.replace(/\/+$/, '')

  const url = new URL(c.req.url)
  const forwardedProto = c.req.header('x-forwarded-proto')?.split(',')[0]?.trim()
  const forwardedHost = c.req.header('x-forwarded-host')?.split(',')[0]?.trim()
  return `${forwardedProto || url.protocol.replace(':', '')}://${forwardedHost || c.req.header('host') || url.host}`
}

function hasPlayableSource(channel: Channel): boolean {
  return channel.sources.some((source) =>
    source.kind === 'hls'
      ? Boolean(source.url)
      : Boolean(source.channelId) && youtubeHlsEnabled(),
  )
}

function m3uAttribute(value: string): string {
  return value.replace(/"/g, "'").replace(/[\r\n]+/g, ' ').trim()
}

function m3uText(value: string): string {
  return value.replace(/[\r\n]+/g, ' ').trim()
}

function xmlEscape(value: string): string {
  return value
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

function xmltvDate(iso: string): string {
  const date = new Date(iso)
  const pad = (value: number) => String(value).padStart(2, '0')
  return (
    `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}` +
    `${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())} +0000`
  )
}

async function fetchHlsPlaylist(
  source: PlaybackSource,
  timeoutMs = 15_000,
): Promise<{ body: string; baseUrl: URL } | null> {
  if (!source.url) return null

  const originalUrl = new URL(source.url)
  if (originalUrl.protocol !== 'http:' && originalUrl.protocol !== 'https:') return null
  if (isPrivateHost(originalUrl.hostname)) return null

  const res = await fetch(originalUrl, {
    redirect: 'follow',
    headers: {
      'user-agent': source.userAgent || UA,
      referer: source.referrer ?? `${originalUrl.origin}/`,
      accept: '*/*',
    },
    signal: AbortSignal.timeout(timeoutMs),
  })

  if (!res.ok) return null

  const contentLength = Number(res.headers.get('content-length') ?? 0)
  if (contentLength > 5_000_000) return null

  const contentType = res.headers.get('content-type') ?? ''
  const finalUrl = new URL(res.url || originalUrl.toString())
  const body = await res.text()
  const isPlaylist =
    /mpegurl/i.test(contentType) ||
    /\.m3u8$/i.test(finalUrl.pathname) ||
    body.includes('#EXTM3U')

  return isPlaylist ? { body, baseUrl: finalUrl } : null
}

interface ResolvedPlayback {
  baseUrl: URL
  body: string
  headers: ProxyHeaders
  /** Effective headers for ffmpeg, which are also used for transcoding. */
  ffmpegHeaders: { referrer: string; userAgent: string }
}

/**
 * Tries every source in order (official first) and returns the first HLS
 * playlist that responds. Used both for direct playback and for the ffmpeg
 * transcoder, so both paths share the same fallback logic.
 */
async function resolveChannelPlayback(
  channel: Channel,
): Promise<{ playback?: ResolvedPlayback; error?: string }> {
  let lastError = ''

  for (const source of channel.sources) {
    try {
      let manifestUrl: string | undefined

      if (source.kind === 'hls') {
        manifestUrl = source.url
      } else if (source.kind === 'youtube' && source.channelId) {
        if (!youtubeHlsEnabled()) {
          lastError = `${source.label}: YouTube HLS deshabilitado con YOUTUBE_HLS=0`
          continue
        }

        const live = await resolveYouTubeLive(source.channelId)
        if (!live) {
          lastError = `${source.label}: sin transmisión en vivo`
          continue
        }

        manifestUrl = live.manifestUrl
      }

      if (!manifestUrl) continue

      const referrer =
        source.kind === 'youtube' ? 'https://www.youtube.com/' : source.referrer
      const headers: ProxyHeaders = referrer ? { referrer } : {}
      if (source.userAgent) headers.userAgent = source.userAgent

      const playlist = await fetchHlsPlaylist({
        kind: 'hls',
        label: source.label,
        url: manifestUrl,
        ...headers,
      })
      if (!playlist) {
        lastError = `${source.label}: la fuente no devolvió una playlist HLS`
        continue
      }

      return {
        playback: {
          baseUrl: playlist.baseUrl,
          body: playlist.body,
          headers,
          ffmpegHeaders: {
            referrer: headers.referrer ?? `${playlist.baseUrl.origin}/`,
            userAgent: headers.userAgent ?? UA,
          },
        },
      }
    } catch (error) {
      lastError = error instanceof Error ? error.message : 'Error desconocido'
    }
  }

  return { error: lastError }
}

function positiveSeconds(value: string | undefined, fallback: number): number {
  const parsed = Number(value)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback
}

const transcode = new TranscodeManager({
  resolveInput: async (channel) => {
    const { playback, error } = await resolveChannelPlayback(channel)
    if (!playback) throw new Error(error || 'El canal no tiene una fuente reproducible')

    return {
      manifestUrl: playback.baseUrl.toString(),
      referrer: playback.ffmpegHeaders.referrer,
      userAgent: playback.ffmpegHeaders.userAgent,
    }
  },
  idleTimeoutMs: positiveSeconds(process.env.TRANSCODE_IDLE_TIMEOUT_SECONDS, 60) * 1000,
  ffmpegPath: process.env.FFMPEG_PATH,
})

const app = new Hono()
app.use('*', cors())

app.get('/api/health', (c) => c.json({ ok: true }))

app.get('/api/channels', (c) =>
  c.json({
    generatedAt: catalog.generatedAt,
    source: catalog.source,
    total: channels.length,
    available: channels.filter((channel) => channel.available).length,
    official: channels.filter((channel) => channel.official).length,
    channels,
  }),
)

app.get('/api/status', (c) => c.json(loadStatus()))

// The legacy `embed/live_stream?channel=` URL no longer plays, so the web
// player needs the current live video ID to use `/embed/<videoId>`.
app.get('/api/youtube/:channelId', async (c) => {
  const channelId = c.req.param('channelId')

  if (!/^UC[\w-]{22}$/.test(channelId)) {
    return c.json({ error: 'Canal de YouTube inválido' }, 400)
  }

  const live = await resolveYouTubeVideo(channelId)
  if (!live) {
    return c.json({ error: 'Sin transmisión en vivo' }, 404)
  }

  return c.json(
    {
      channelId,
      videoId: live.videoId,
      embedUrl: `https://www.youtube.com/embed/${live.videoId}`,
      playableInEmbed: live.playableInEmbed,
    },
    200,
    { 'cache-control': 'no-store' },
  )
})

app.get('/api/epg', (c) => {
  const epg = loadEpg()
  return c.json(epg, 200, { 'cache-control': 'public, max-age=60' })
})

app.get('/api/epg/:channelId', (c) => {
  const epg = loadEpg()
  const channelId = c.req.param('channelId')
  const programs = epg.channels[channelId] ?? []

  if (programs.length === 0) {
    return c.json({ error: 'Sin datos de programación para ese canal' }, 404)
  }

  return c.json(
    {
      channelId,
      generatedAt: epg.generatedAt,
      timezone: epg.timezone,
      programs,
    },
    200,
    { 'cache-control': 'public, max-age=60' },
  )
})

app.get('/playlist.m3u', (c) => {
  const baseUrl = publicBaseUrl(c)
  const lines = [
    `#EXTM3U x-tvg-url="${baseUrl}/epg.xml" url-tvg="${baseUrl}/epg.xml"`,
  ]
  let channelNumber = 1

  for (const channel of channels) {
    // YouTube-only channels are exposed through `/live/:id/stream.m3u8`, which
    // resolves the live HLS manifest and proxies it. With `YOUTUBE_HLS=0` they
    // are left out because IPTV players cannot play YouTube embeds.
    if (!hasPlayableSource(channel)) continue

    const group = channel.categories[0] ? categoryLabel(channel.categories[0]) : 'General'
    const logo = channel.logo ? ` tvg-logo="${m3uAttribute(channel.logo)}"` : ''
    const audioQuery = transcode.shouldTranscode(channel.id) ? '?audio=aac' : ''
    lines.push(
      `#EXTINF:-1 tvg-id="${m3uAttribute(channel.id)}" tvg-chno="${channelNumber}" tvg-name="${m3uAttribute(channel.name)}"${logo} group-title="${m3uAttribute(group)}",${m3uText(channel.name)}`,
      `${baseUrl}/live/${encodeURIComponent(channel.id)}/stream.m3u8${audioQuery}`,
    )
    channelNumber += 1
  }

  return c.text(`${lines.join('\n')}\n`, 200, {
    'content-type': 'application/vnd.apple.mpegurl; charset=utf-8',
    'cache-control': 'public, max-age=60',
  })
})

app.get('/epg.xml', (c) => {
  const epg = loadEpg()
  const entries = Object.entries(epg.channels).filter(([, programs]) => programs.length > 0)

  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE tv SYSTEM "xmltv.dtd">',
    '<tv generator-info-name="Canales AR" source-info-name="Canales AR">',
  ]

  for (const [channelId] of entries) {
    const channel = channelsById.get(channelId)
    const name = channel?.name ?? channelId
    const icon = channel?.logo
      ? `<icon src="${xmlEscape(channel.logo)}" />`
      : ''
    lines.push(
      `  <channel id="${xmlEscape(channelId)}"><display-name>${xmlEscape(name)}</display-name>${icon}</channel>`,
    )
  }

  for (const [channelId, programs] of entries) {
    for (const program of programs) {
      const start = Date.parse(program.start)
      const stop = Date.parse(program.stop)
      if (!Number.isFinite(start) || !Number.isFinite(stop) || stop <= start) continue

      lines.push(
        `  <programme start="${xmltvDate(program.start)}" stop="${xmltvDate(program.stop)}" channel="${xmlEscape(channelId)}">`,
        `    <title lang="es">${xmlEscape(program.title)}</title>`,
      )
      if (program.description) {
        lines.push(`    <desc lang="es">${xmlEscape(program.description)}</desc>`)
      }
      if (program.category) {
        lines.push(`    <category lang="es">${xmlEscape(program.category)}</category>`)
      }
      if (program.icon) {
        lines.push(`    <icon src="${xmlEscape(program.icon)}" />`)
      }
      lines.push('  </programme>')
    }
  }

  lines.push('</tv>')

  return c.text(`${lines.join('\n')}\n`, 200, {
    'content-type': 'application/xml; charset=utf-8',
    'cache-control': 'public, max-age=60',
  })
})

app.get('/live/:channelId/stream.m3u8', async (c) => {
  const channelId = c.req.param('channelId')
  const channel = channelsById.get(channelId)

  if (!channel) return c.text('Canal no encontrado', 404)

  if (channel.sources.length === 0) {
    return c.text('El canal no tiene una fuente reproducible', 404)
  }

  if (transcode.shouldTranscode(channelId, c.req.query('audio'))) {
    if (!hasPlayableSource(channel)) {
      return c.text('El canal no tiene una fuente reproducible', 404)
    }

    // Start ffmpeg in the background: the player requests the variant right
    // after this master, and both share the same startup promise.
    void transcode.ensureSession(channel).catch((error) => {
      const detail = error instanceof Error ? error.message : 'Error desconocido'
      console.warn(`[transcode] ${channel.name}: ${detail}`)
    })

    return c.text(transcode.masterPlaylist(channelId), 200, {
      'content-type': 'application/vnd.apple.mpegurl; charset=utf-8',
      'access-control-allow-origin': '*',
      'cache-control': 'no-store',
    })
  }

  const { playback, error } = await resolveChannelPlayback(channel)
  if (!playback) {
    return c.text(`No se pudo reproducir el canal: ${error || 'sin respuesta'}`, 502)
  }

  return new Response(rewritePlaylist(playback.body, playback.baseUrl, playback.headers), {
    status: 200,
    headers: {
      'content-type': 'application/vnd.apple.mpegurl; charset=utf-8',
      'access-control-allow-origin': '*',
      'cache-control': 'no-store',
    },
  })
})

app.get('/live/:channelId/transcode/index.m3u8', async (c) => {
  const channelId = c.req.param('channelId')
  const channel = channelsById.get(channelId)

  if (!channel) return c.text('Canal no encontrado', 404)

  try {
    const playlist = await transcode.getPlaylist(channel)
    return c.text(playlist, 200, {
      'content-type': 'application/vnd.apple.mpegurl; charset=utf-8',
      'access-control-allow-origin': '*',
      'cache-control': 'no-store',
    })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'Error desconocido'
    return c.text(`No se pudo transcodificar el canal: ${detail}`, 502)
  }
})

app.get('/live/:channelId/transcode/:file', async (c) => {
  const channelId = c.req.param('channelId')
  const file = c.req.param('file')
  const segment = transcode.getSegment(channelId, file)

  if (!segment) return c.text('Segmento no encontrado', 404)

  const info = await stat(segment.filePath).catch(() => null)
  if (!info || !info.isFile() || info.size === 0) {
    return c.text('Segmento no encontrado', 404)
  }

  const body = Readable.toWeb(createReadStream(segment.filePath)) as unknown as ReadableStream

  return new Response(body, {
    status: 200,
    headers: {
      'content-type': segment.contentType,
      'content-length': String(info.size),
      'access-control-allow-origin': '*',
      'cache-control': 'public, max-age=60',
    },
  })
})

const proxyHandler = async (c: Context) => {
  const target = c.req.query('url')
  if (!target) return c.text('Falta el parámetro url', 400)

  let url: URL
  try {
    url = new URL(target)
  } catch {
    return c.text('URL inválida', 400)
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return c.text('Protocolo no permitido', 400)
  }
  if (isPrivateHost(url.hostname)) {
    return c.text('Host no permitido', 403)
  }

  const requestedReferer = c.req.query('ref')
  const requestedUa = c.req.query('ua')
  const referer = requestedReferer ?? `${url.origin}/`
  const userAgent = requestedUa ? requestedUa.replace(/[\r\n]/g, '') : UA

  try {
    const upstream = await fetch(url, {
      redirect: 'follow',
      headers: {
        'user-agent': userAgent,
        referer,
        accept: '*/*',
      },
    })

    if (!upstream.ok) {
      return c.text(`El origen respondió ${upstream.status}`, 502)
    }

    const contentType = upstream.headers.get('content-type') ?? ''
    const finalUrl = new URL(upstream.url || url.toString())
    const isPlaylist =
      /mpegurl/i.test(contentType) || /\.m3u8$/i.test(finalUrl.pathname)

    if (isPlaylist) {
      const body = await upstream.text()
      return new Response(
        rewritePlaylist(body, finalUrl, {
          referrer: requestedReferer,
          userAgent: requestedUa ? userAgent : undefined,
        }),
        {
          status: 200,
          headers: {
            'content-type': 'application/vnd.apple.mpegurl',
            'access-control-allow-origin': '*',
            'cache-control': 'no-store',
          },
        },
      )
    }

    const headers = new Headers({ 'access-control-allow-origin': '*' })
    for (const name of [
      'content-type',
      'content-length',
      'content-range',
      'accept-ranges',
      'cache-control',
    ]) {
      const value = upstream.headers.get(name)
      if (value) headers.set(name, value)
    }

    return new Response(upstream.body, { status: upstream.status, headers })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'Error desconocido'
    return c.text(`No se pudo obtener el recurso: ${detail}`, 502)
  }
}

// The filename is cosmetic: ffmpeg/Jellyfin use it to infer the HLS segment
// extension. The real URL still travels in the `url` query parameter.
app.get('/proxy', proxyHandler)
app.get('/proxy/:filename', proxyHandler)

app.all('/api/*', (c) => c.json({ error: 'No encontrado' }, 404))

if (process.env.NODE_ENV === 'production' && existsSync(path.join(ROOT, 'dist'))) {
  app.use('/*', serveStatic({ root: './dist' }))
  app.get('*', serveStatic({ path: './dist/index.html' }))
}

let shuttingDown = false
function shutdown(): void {
  if (shuttingDown) return
  shuttingDown = true
  transcode.stopAll()
  // Give ffmpeg a moment to receive SIGTERM before the process exits.
  setTimeout(() => process.exit(0), 250)
}
process.once('SIGTERM', shutdown)
process.once('SIGINT', shutdown)

serve({ fetch: app.fetch, port: PORT }, (info) => {
  const youtube = youtubeHlsEnabled() ? 'YouTube HLS activo' : 'YouTube HLS deshabilitado'
  const audioTranscode = transcode.describeChannels()
  console.log(
    `API en http://localhost:${info.port} · ${channels.length} canales cargados · ${youtube} · audio AAC: ${audioTranscode}`,
  )
})
