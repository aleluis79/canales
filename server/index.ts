import { existsSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { serve } from '@hono/node-server'
import { serveStatic } from '@hono/node-server/serve-static'
import { Hono } from 'hono'
import { cors } from 'hono/cors'
import { OFFICIAL_SOURCES } from '../shared/official-sources'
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

function proxyUrl(absoluteUrl: string): string {
  return `/proxy?url=${encodeURIComponent(absoluteUrl)}`
}

function rewritePlaylist(body: string, baseUrl: URL): string {
  return body
    .split(/\r?\n/)
    .map((line) => {
      const trimmed = line.trim()
      if (!trimmed) return line

      if (trimmed.startsWith('#')) {
        return line.replace(/URI="([^"]+)"/g, (_whole, uri: string) => {
          try {
            return `URI="${proxyUrl(new URL(uri, baseUrl).toString())}"`
          } catch {
            return _whole
          }
        })
      }

      try {
        return proxyUrl(new URL(trimmed, baseUrl).toString())
      } catch {
        return line
      }
    })
    .join('\n')
}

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

app.get('/proxy', async (c) => {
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

  const referer = c.req.query('ref') ?? `${url.origin}/`
  const requestedUa = c.req.query('ua')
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
      return new Response(rewritePlaylist(body, finalUrl), {
        status: 200,
        headers: {
          'content-type': 'application/vnd.apple.mpegurl',
          'access-control-allow-origin': '*',
          'cache-control': 'no-store',
        },
      })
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
})

app.all('/api/*', (c) => c.json({ error: 'No encontrado' }, 404))

if (process.env.NODE_ENV === 'production' && existsSync(path.join(ROOT, 'dist'))) {
  app.use('/*', serveStatic({ root: './dist' }))
  app.get('*', serveStatic({ path: './dist/index.html' }))
}

serve({ fetch: app.fetch, port: PORT }, (info) => {
  console.log(`API en http://localhost:${info.port} · ${channels.length} canales cargados`)
})
