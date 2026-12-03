import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import {
  CINE_LATINO_CATEGORY,
  extraCategoryFor,
  isExtraChannel,
  preferredFeedFor,
  SPORTS_CATEGORY,
  SPORTS_IDS,
} from '../shared/extra-channels'
import { CUSTOM_CHANNELS, DISPLAY_NAMES, OFFICIAL_SOURCES } from '../shared/official-sources'
import type { CatalogEntry, PublicStream } from '../shared/types'

const API = 'https://iptv-org.github.io/api'
const UA =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
const MAX_STREAMS_PER_CHANNEL = 3
const MAX_WORKING_PER_CHANNEL = 2
const CHECK_TIMEOUT_MS = 6_000
const CHECK_CONCURRENCY = 20

interface ApiChannel {
  id: string
  name: string
  country: string
  categories?: string[]
  closed?: string | null
  is_nsfw?: boolean
}

interface ApiStream {
  channel: string | null
  url: string
  feed?: string | null
  quality?: string | null
  referrer?: string | null
  user_agent?: string | null
}

interface ApiLogo {
  channel: string
  feed: string | null
  in_use: boolean
  width: number
  height: number
  format: string
  url: string
}

async function getJson<T>(file: string): Promise<T> {
  const res = await fetch(`${API}/${file}`, { signal: AbortSignal.timeout(60_000) })
  if (!res.ok) throw new Error(`${file}: HTTP ${res.status}`)
  return (await res.json()) as T
}

function isBareIp(hostname: string): boolean {
  return /^\d{1,3}(\.\d{1,3}){3}$/.test(hostname)
}

function collectPublicStreams(list: ApiStream[], preferredFeed?: string): PublicStream[] {
  const seen = new Set<string>()
  const result: PublicStream[] = []

  // Some channels publish one stream per region/language under the same id.
  // When a pack is curated for a specific feed (e.g. LatAm), keep only that
  // feed so the player never falls back to the Portuguese or US version.
  const preferred = preferredFeed ? list.filter((stream) => stream.feed === preferredFeed) : []
  const candidates = preferred.length > 0 ? preferred : list

  for (const stream of candidates) {
    if (!stream.url || seen.has(stream.url)) continue
    try {
      const url = new URL(stream.url)
      if (url.protocol !== 'http:' && url.protocol !== 'https:') continue
      // Bare-IP hosts are usually third-party restreams; exclude them.
      if (isBareIp(url.hostname)) continue
    } catch {
      continue
    }

    seen.add(stream.url)
    result.push({
      url: stream.url,
      ...(stream.quality ? { quality: stream.quality } : {}),
      ...(stream.referrer ? { referrer: stream.referrer } : {}),
      ...(stream.user_agent ? { userAgent: stream.user_agent } : {}),
    })
  }

  result.sort((a, b) => Number(b.url.startsWith('https')) - Number(a.url.startsWith('https')))
  return result.slice(0, MAX_STREAMS_PER_CHANNEL)
}

async function isPlayable(stream: PublicStream): Promise<boolean> {
  try {
    const res = await fetch(stream.url, {
      redirect: 'follow',
      headers: {
        'user-agent': stream.userAgent || UA,
        ...(stream.referrer ? { referer: stream.referrer } : {}),
        range: 'bytes=0-16000',
      },
      signal: AbortSignal.timeout(CHECK_TIMEOUT_MS),
    })
    if (!res.ok) return false

    const type = res.headers.get('content-type') ?? ''
    if (/video\//i.test(type) && !/mpegurl/i.test(type)) return false

    const body = await res.text()
    return /mpegurl/i.test(type) || body.includes('#EXTM3U')
  } catch {
    return false
  }
}

async function mapLimit<T, R>(
  items: T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length)
  let next = 0

  async function worker() {
    while (next < items.length) {
      const index = next++
      results[index] = await fn(items[index], index)
    }
  }

  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
  return results
}

async function main() {
  const shouldCheck = !process.argv.includes('--no-check')

  console.log('Descargando catálogo de iptv-org…')
  const [channels, streams, logos] = await Promise.all([
    getJson<ApiChannel[]>('channels.json'),
    getJson<ApiStream[]>('streams.json'),
    getJson<ApiLogo[]>('logos.json'),
  ])

  const logoScore = (logo: ApiLogo) =>
    (logo.feed ? 0 : 1_000_000) + (logo.format === 'SVG' ? 250_000 : 0) + logo.width * logo.height

  const bestLogo = new Map<string, ApiLogo>()
  for (const logo of logos) {
    if (!logo.in_use || !logo.url) continue
    const current = bestLogo.get(logo.channel)
    if (!current || logoScore(logo) > logoScore(current)) {
      bestLogo.set(logo.channel, logo)
    }
  }

  const streamsByChannel = new Map<string, ApiStream[]>()
  for (const stream of streams) {
    if (!stream.channel) continue
    const list = streamsByChannel.get(stream.channel) ?? []
    list.push(stream)
    streamsByChannel.set(stream.channel, list)
  }

  const selected = channels.filter(
    (channel) =>
      !channel.closed &&
      !channel.is_nsfw &&
      (streamsByChannel.has(channel.id) || Boolean(OFFICIAL_SOURCES[channel.id])) &&
      (channel.country === 'AR' || isExtraChannel(channel.id)),
  )

  const entries: CatalogEntry[] = selected.map((channel) => {
    const logo = bestLogo.get(channel.id)?.url
    const publicStreams = collectPublicStreams(
      streamsByChannel.get(channel.id) ?? [],
      preferredFeedFor(channel.id),
    )
    const categories = (channel.categories ?? []).map((c) => c.toLowerCase())
    const extraCategory = extraCategoryFor(channel.id)
    if (extraCategory && !categories.includes(extraCategory)) {
      categories.push(extraCategory)
    }
    return {
      id: channel.id,
      name: DISPLAY_NAMES[channel.id] ?? channel.name,
      ...(logo ? { logo } : {}),
      categories,
      country: channel.country,
      ...(publicStreams.length ? { streams: publicStreams } : {}),
    }
  })

  for (const custom of CUSTOM_CHANNELS) {
    if (!entries.some((entry) => entry.id === custom.id)) {
      entries.push(custom)
    }
  }

  // Deduplicate by id (some feeds share the same tvg-id).
  const unique = [...new Map(entries.map((entry) => [entry.id, entry])).values()]

  let verified = unique
  if (shouldCheck) {
    const candidates = unique.reduce(
      (total, entry) => total + (entry.streams?.length ?? 0),
      0,
    )
    console.log(`Verificando ${candidates} señales públicas (esto puede tardar un poco)…`)

    let done = 0
    verified = await mapLimit(unique, CHECK_CONCURRENCY, async (entry) => {
      const streams = entry.streams ?? []
      if (streams.length === 0) {
        done += 1
        return entry
      }

      const working: PublicStream[] = []
      for (const stream of streams) {
        if (working.length >= MAX_WORKING_PER_CHANNEL) break
        if (await isPlayable(stream)) working.push(stream)
      }

      done += 1
      if (done % 25 === 0 || done === unique.length) {
        console.log(`  ${done}/${unique.length} canales revisados…`)
      }

      return { ...entry, streams: working }
    })
  }

  verified.sort((a, b) => a.name.localeCompare(b.name, 'es', { sensitivity: 'base' }))

  const output = {
    generatedAt: new Date().toISOString(),
    source: 'https://github.com/iptv-org/iptv',
    channels: verified,
  }

  const dir = path.join(process.cwd(), 'data')
  await mkdir(dir, { recursive: true })
  await writeFile(path.join(dir, 'catalog.json'), `${JSON.stringify(output, null, 2)}\n`)

  const withOfficial = verified.filter((entry) => OFFICIAL_SOURCES[entry.id]).length
  const withPublic = verified.filter((entry) => (entry.streams?.length ?? 0) > 0).length
  const playable = verified.filter(
    (entry) => OFFICIAL_SOURCES[entry.id] || (entry.streams?.length ?? 0) > 0,
  ).length
  const cineLatino = verified.filter((entry) =>
    entry.categories.includes(CINE_LATINO_CATEGORY),
  ).length
  const sportsIds = new Set<string>(SPORTS_IDS)
  const sports = verified.filter(
    (entry) => sportsIds.has(entry.id) && entry.categories.includes(SPORTS_CATEGORY),
  ).length

  console.log(`\nCatálogo: ${verified.length} canales`)
  console.log(`  ${withOfficial} con fuente oficial`)
  console.log(`  ${withPublic} con señal pública verificada`)
  console.log(`  ${cineLatino} de cine latino`)
  console.log(`  ${sports} de deportes gratis`)
  console.log(`  ${playable} reproducibles en total`)
  console.log('Escrito en data/catalog.json')
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
