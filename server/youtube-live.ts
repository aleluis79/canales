/**
 * Resolves the HLS manifest of a YouTube live stream.
 *
 * YouTube does not expose a plain HLS URL in the regular watch page, but its
 * internal player API returns one for the Android client. We use that manifest
 * from `/live/:channelId/stream.m3u8` and proxy it so Jellyfin/ffmpeg can play
 * it like any other HLS channel.
 *
 * Set `YOUTUBE_HLS=0` to disable this behaviour.
 */

const UA =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
const DEFAULT_CLIENT_VERSION = '21.26.364'
const INNERTUBE_API_KEY = 'AIzaSyAO_FJ2SlqU8Q4STEHLGCilw_Y9_11qcW8'
const CANONICAL_VIDEO =
  /<link rel="canonical" href="https:\/\/www\.youtube\.com\/watch\?v=([A-Za-z0-9_-]{11})"/
const INNERTUBE_KEY = /"INNERTUBE_API_KEY":"([^"]+)"/
const REQUEST_TIMEOUT_MS = 15_000
const LIVE_CACHE_TTL_MS = 10 * 60_000
const ERROR_CACHE_TTL_MS = 60_000

export interface YouTubeLive {
  videoId: string
  /** Direct HLS master playlist URL, signed for the server's IP. */
  manifestUrl: string
  /** False when the broadcaster disabled the official YouTube embed. */
  playableInEmbed: boolean
  resolvedAt: number
}

interface PlayerResponse {
  playabilityStatus?: {
    status?: string
    liveStreamability?: unknown
    playableInEmbed?: boolean
  }
  videoDetails?: {
    videoId?: string
    isLive?: boolean
  }
  streamingData?: {
    hlsManifestUrl?: string
  }
}

interface CacheEntry {
  value: YouTubeLive | null
  expiresAt: number
}

const cache = new Map<string, CacheEntry>()
const pending = new Map<string, Promise<YouTubeLive | null>>()

export function youtubeHlsEnabled(): boolean {
  const value = process.env.YOUTUBE_HLS?.trim().toLowerCase()
  return !(value === '0' || value === 'false' || value === 'off' || value === 'no')
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null
    ? (value as Record<string, unknown>)
    : null
}

/** Extracts `ytInitialPlayerResponse` (or a similar object) from a page. */
function extractJsonObject(html: string, marker: string): unknown {
  const markerIndex = html.indexOf(marker)
  if (markerIndex === -1) return null

  const start = html.indexOf('{', markerIndex)
  if (start === -1) return null

  let depth = 0
  let inString = false
  let escaped = false

  for (let index = start; index < html.length; index += 1) {
    const char = html[index]

    if (inString) {
      if (escaped) escaped = false
      else if (char === '\\') escaped = true
      else if (char === '"') inString = false
      continue
    }

    if (char === '"') {
      inString = true
      continue
    }

    if (char === '{') {
      depth += 1
      continue
    }

    if (char === '}') {
      depth -= 1
      if (depth === 0) {
        try {
          return JSON.parse(html.slice(start, index + 1)) as unknown
        } catch {
          return null
        }
      }
    }
  }

  return null
}

async function readLivePage(
  channelId: string,
): Promise<{ videoId?: string; apiKey: string }> {
  const res = await fetch(
    `https://www.youtube.com/channel/${encodeURIComponent(channelId)}/live`,
    {
      redirect: 'follow',
      headers: {
        'user-agent': UA,
        'accept-language': 'es-AR,es;q=0.9',
      },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    },
  )

  if (!res.ok) return { apiKey: INNERTUBE_API_KEY }

  const html = await res.text()
  const player = asRecord(extractJsonObject(html, 'ytInitialPlayerResponse'))
  const details = asRecord(player?.videoDetails)
  const playability = asRecord(player?.playabilityStatus)
  const canonical = CANONICAL_VIDEO.exec(html)
  const playerVideoId =
    typeof details?.videoId === 'string' ? details.videoId : undefined
  const isLive = details?.isLive === true || Boolean(playability?.liveStreamability)
  // On an offline channel `/live` resolves to the channel page, not to a video.
  const offline =
    player !== null &&
    details?.isLive === false &&
    !playability?.liveStreamability
  const keyMatch = INNERTUBE_KEY.exec(html)

  const videoId = offline
    ? undefined
    : (canonical?.[1] ?? (isLive ? playerVideoId : undefined))

  return {
    videoId,
    apiKey: keyMatch?.[1] ?? INNERTUBE_API_KEY,
  }
}

async function requestPlayer(
  videoId: string,
  apiKey: string,
): Promise<PlayerResponse> {
  const clientVersion =
    process.env.YOUTUBE_CLIENT_VERSION?.trim() || DEFAULT_CLIENT_VERSION

  const res = await fetch(
    `https://www.youtube.com/youtubei/v1/player?key=${encodeURIComponent(apiKey)}`,
    {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'user-agent': UA,
        origin: 'https://www.youtube.com',
        referer: 'https://www.youtube.com/',
      },
      body: JSON.stringify({
        context: {
          client: {
            clientName: 'ANDROID',
            clientVersion,
            androidSdkVersion: 30,
            userAgent: `com.google.android.youtube/${clientVersion} (Linux; U; Android 11) gzip`,
            osName: 'Android',
            osVersion: '11',
            hl: 'es',
            gl: 'AR',
          },
        },
        videoId,
      }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    },
  )

  if (!res.ok) {
    throw new Error(`YouTube player API respondió ${res.status}`)
  }

  return (await res.json()) as PlayerResponse
}

async function resolve(channelId: string): Promise<YouTubeLive | null> {
  const page = await readLivePage(channelId)
  if (!page.videoId) return null

  const player = await requestPlayer(page.videoId, page.apiKey)
  if (player.playabilityStatus?.status !== 'OK') return null

  const manifestUrl = player.streamingData?.hlsManifestUrl
  if (!manifestUrl) return null

  return {
    videoId: page.videoId,
    manifestUrl,
    // Some broadcasters disable embedding (e.g. Telefe Noticias). The web
    // player then falls back to the proxied HLS manifest.
    playableInEmbed: player.playabilityStatus?.playableInEmbed !== false,
    resolvedAt: Date.now(),
  }
}

/**
 * Returns the current live stream of a YouTube channel, or `null` if offline.
 * Cached so the web embed and the HLS proxy share a single resolution.
 */
async function resolveLiveChannel(channelId: string): Promise<YouTubeLive | null> {
  const now = Date.now()
  const cached = cache.get(channelId)
  if (cached && cached.expiresAt > now) return cached.value

  const inFlight = pending.get(channelId)
  if (inFlight) return inFlight

  const promise = resolve(channelId)
    .then((value) => {
      cache.set(channelId, {
        value,
        expiresAt: Date.now() + (value ? LIVE_CACHE_TTL_MS : ERROR_CACHE_TTL_MS),
      })
      return value
    })
    .catch((error: unknown) => {
      const detail = error instanceof Error ? error.message : 'error desconocido'
      console.warn(`No se pudo resolver el vivo de YouTube ${channelId}: ${detail}`)
      cache.set(channelId, {
        value: null,
        expiresAt: Date.now() + ERROR_CACHE_TTL_MS,
      })
      return null
    })
    .finally(() => {
      pending.delete(channelId)
    })

  pending.set(channelId, promise)
  return promise
}

/** Returns the live HLS manifest for a YouTube channel, or `null` if offline. */
export async function resolveYouTubeLive(
  channelId: string,
): Promise<YouTubeLive | null> {
  if (!youtubeHlsEnabled()) return null
  return resolveLiveChannel(channelId)
}

export interface YouTubeVideo {
  videoId: string
  playableInEmbed: boolean
}

/**
 * Returns the current live video and whether it can be embedded, regardless
 * of the `YOUTUBE_HLS` setting. Used by the web player: it embeds YouTube's
 * official player when possible and falls back to the HLS proxy otherwise.
 */
export async function resolveYouTubeVideo(
  channelId: string,
): Promise<YouTubeVideo | null> {
  const live = await resolveLiveChannel(channelId)
  return live
    ? { videoId: live.videoId, playableInEmbed: live.playableInEmbed }
    : null
}
