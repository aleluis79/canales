import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { gunzipSync } from 'node:zlib'
import type { CatalogEntry, EpgFile, EpgProgram } from '../shared/types'

/**
 * Builds data/epg.json from:
 *
 * 1. mi.tv's Argentina guide (HTML, per channel/day).
 * 2. Every XMLTV source listed by iptv-org for channels in our catalog.
 * 3. Extra XMLTV URLs passed through EPG_URLS (comma separated).
 *
 * mi.tv covers the free-to-air Argentine channels; iptv-org covers the extra
 * FAST channels (Pluto TV, etc.). Set EPG_DISABLE_MITV=1 to skip mi.tv.
 */

const UA =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
const TIMEZONE = 'America/Argentina/Buenos_Aires'
// Argentina has no DST: UTC-03:00 all year round.
const TZ_OFFSET_MINUTES = -180
const GUIDE_API = 'https://iptv-org.github.io/api/guides.json'
const MITV_CHANNELS =
  'https://raw.githubusercontent.com/iptv-org/epg/master/sites/mi.tv/mi.tv_ar.channels.xml'
const MITV_DAYS = 2
const WINDOW_BEFORE_MS = 12 * 60 * 60 * 1000
const WINDOW_AFTER_MS = 60 * 60 * 60 * 1000
const MITV_CONCURRENCY = 4
const XMLTV_CONCURRENCY = 2

interface CatalogFile {
  channels: CatalogEntry[]
}

function baseChannelId(id: string): string {
  return id.trim().replace(/@.*$/, '')
}

/**
 * Some public guides list a channel under an older iptv-org id. Map those to
 * the ids used by our catalog so their programmes are not discarded.
 */
const CHANNEL_ALIASES: Record<string, string> = {
  // mi.tv still publishes TV Pública as `TVPublica.ar`.
  'TVPublica.ar': 'TelevisionPublica.ar',
}

function canonicalChannelId(id: string): string {
  const base = baseChannelId(id)
  return CHANNEL_ALIASES[base] ?? base
}

function decode(value: string): string {
  return value
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&#x([0-9a-f]+);/gi, (_whole, hex: string) =>
      String.fromCodePoint(Number.parseInt(hex, 16)),
    )
    .replace(/&#(\d+);/g, (_whole, dec: string) => String.fromCodePoint(Number(dec)))
    .replace(/&nbsp;/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim()
}

function attr(source: string, name: string): string {
  const match = new RegExp(`\\b${name}="([^"]*)"`, 'i').exec(source)
  return match ? match[1] : ''
}

function child(source: string, tag: string): string | null {
  const match = new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i').exec(source)
  return match ? match[1] : null
}

function tagAttr(source: string, tag: string, name: string): string {
  const match = new RegExp(`<${tag}\\b[^>]*\\b${name}="([^"]*)"`, 'i').exec(source)
  return match ? match[1] : ''
}

async function fetchText(url: string, timeoutMs = 60_000): Promise<string | null> {
  try {
    const res = await fetch(url, {
      redirect: 'follow',
      headers: { 'user-agent': UA, accept: '*/*' },
      signal: AbortSignal.timeout(timeoutMs),
    })
    if (!res.ok) {
      console.warn(`  ! ${url}: HTTP ${res.status}`)
      return null
    }

    const bytes = Buffer.from(await res.arrayBuffer())
    // Some XMLTV sources advertise .xml but serve gzip, and vice versa.
    if (bytes[0] === 0x1f && bytes[1] === 0x8b) {
      return gunzipSync(bytes).toString('utf8')
    }
    return bytes.toString('utf8')
  } catch (error) {
    console.warn(`  ! ${url}: ${error instanceof Error ? error.message : 'error'}`)
    return null
  }
}

function parseXmltvDate(raw: string): number | null {
  const match = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})(?:\s*([+-]\d{2}:?\d{2}))?/.exec(
    raw.trim(),
  )
  if (!match) return null

  const [, year, month, day, hour, minute, second, offset] = match
  let ms = Date.UTC(
    Number(year),
    Number(month) - 1,
    Number(day),
    Number(hour),
    Number(minute),
    Number(second),
  )

  if (offset) {
    const sign = offset.startsWith('-') ? -1 : 1
    const digits = offset.replace(':', '')
    const offsetHours = Number(digits.slice(1, 3))
    const offsetMinutes = Number(digits.slice(3, 5))
    ms -= sign * (offsetHours * 60 + offsetMinutes) * 60_000
  }

  return ms
}

function parseArWallTime(date: string, time: string): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(time.trim())
  if (!match) return null

  const [year, month, day] = date.split('-').map(Number)
  const asUtc = Date.UTC(year, month - 1, day, Number(match[1]), Number(match[2]))
  return asUtc - TZ_OFFSET_MINUTES * 60_000
}

function parseXmltv(text: string, allowed: Set<string>): Map<string, EpgProgram[]> {
  const result = new Map<string, EpgProgram[]>()

  // Splitting is much cheaper than a lazy regex over a multi-megabyte file.
  const parts = text.split(/<programme\b/i)
  for (let index = 1; index < parts.length; index += 1) {
    const raw = parts[index]
    const end = raw.indexOf('</programme>')
    const block = end >= 0 ? raw.slice(0, end) : raw

    const channel = canonicalChannelId(attr(block, 'channel'))
    if (!allowed.has(channel)) continue

    const start = parseXmltvDate(attr(block, 'start'))
    if (start === null) continue

    let stop = parseXmltvDate(attr(block, 'stop'))
    if (stop === null || stop <= start) stop = start + 60 * 60 * 1000

    const title = decode(child(block, 'title') ?? child(block, 'sub-title') ?? '')
    if (!title) continue

    const description = decode(child(block, 'desc') ?? '')
    const category = decode(child(block, 'category') ?? '')
    const icon = decode(tagAttr(block, 'icon', 'src'))

    const list = result.get(channel) ?? []
    list.push({
      title,
      start: new Date(start).toISOString(),
      stop: new Date(stop).toISOString(),
      ...(description ? { description } : {}),
      ...(category ? { category } : {}),
      ...(icon ? { icon } : {}),
    })
    result.set(channel, list)
  }

  return result
}

function arDate(offsetDays: number): string {
  const target = new Date(Date.now() + offsetDays * 86_400_000)
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(target)
  const value = (type: string) => parts.find((part) => part.type === type)?.value ?? ''
  return `${value('year')}-${value('month')}-${value('day')}`
}

function parseMiTvDay(html: string, date: string): EpgProgram[] {
  const programs: EpgProgram[] = []

  // Each programme is an <li> containing an <a class="program-link">. Ad slots
  // are also <li> elements, so we only keep blocks with that link.
  for (const block of html.split(/<li\b/i).slice(1)) {
    if (!block.includes('program-link')) continue

    const time = /<span\s+class="time">\s*([^<]+?)\s*<\/span>/i.exec(block)?.[1]
    if (!time) continue

    const start = parseArWallTime(date, time)
    if (start === null) continue

    const title = decode(/<h2\b[^>]*>([\s\S]*?)<\/h2>/i.exec(block)?.[1] ?? '')
    if (!title) continue

    const category = decode(
      /<span\s+class="sub-title">([\s\S]*?)<\/span>/i.exec(block)?.[1] ?? '',
    )
    const description = decode(
      /<p\s+class="synopsis">([\s\S]*?)<\/p>/i.exec(block)?.[1] ?? '',
    )
    const icon = decode(
      /background-image:\s*url\(['"]?([^'")]+)['"]?\)/i.exec(block)?.[1] ?? '',
    )

    programs.push({
      title,
      start: new Date(start).toISOString(),
      stop: new Date(start + 60 * 60 * 1000).toISOString(),
      ...(description ? { description } : {}),
      ...(category ? { category } : {}),
      ...(icon ? { icon } : {}),
    })
  }

  programs.sort((a, b) => Date.parse(a.start) - Date.parse(b.start))

  // The site does not expose an end time: each programme lasts until the next
  // one starts (with one hour as a fallback for the last of the day).
  for (let index = 0; index < programs.length; index += 1) {
    const next = programs[index + 1]
    const start = Date.parse(programs[index].start)
    const stop = next ? Date.parse(next.start) : start + 60 * 60 * 1000
    programs[index].stop = new Date(Math.max(stop, start + 60_000)).toISOString()
  }

  return programs
}

async function fetchMiTvDay(siteId: string, date: string): Promise<EpgProgram[]> {
  // mi.tv stores the country and the channel slug as `ar#america-24`.
  const channelSlug = siteId.split('#').at(-1) ?? siteId
  const url = `https://mi.tv/ar/async/channel/${encodeURIComponent(channelSlug)}/${date}/0`
  const html = await fetchText(url, 30_000)
  return html ? parseMiTvDay(html, date) : []
}

async function loadMiTvMapping(ids: Set<string>): Promise<Map<string, string>> {
  const mapping = new Map<string, string>()
  const xml = await fetchText(MITV_CHANNELS, 30_000)
  if (!xml) return mapping

  for (const match of xml.matchAll(/<channel\b([^>]*?)\/?>/gi)) {
    const attrs = match[1]
    const xmltvId = canonicalChannelId(attr(attrs, 'xmltv_id'))
    const siteId = attr(attrs, 'site_id')
    if (!xmltvId || !siteId || !ids.has(xmltvId) || mapping.has(xmltvId)) continue
    mapping.set(xmltvId, siteId)
  }

  return mapping
}

async function discoverXmltvUrls(ids: Set<string>): Promise<string[]> {
  const json = await fetchText(GUIDE_API, 120_000)
  if (!json) return []

  let guides: Array<{ channel?: string | null; sources?: Array<{ url?: string; format?: string }> }>
  try {
    guides = JSON.parse(json) as typeof guides
  } catch {
    console.warn('  ! guides.json inválido')
    return []
  }

  const urls = new Set<string>()
  for (const guide of guides) {
    if (!guide.channel || !ids.has(canonicalChannelId(guide.channel)) || !guide.sources?.length) {
      continue
    }
    // Prefer the compressed version when available (the parser handles both).
    const source =
      guide.sources.find((item) => item.format === 'GZIP' && item.url) ??
      guide.sources.find((item) => item.url)
    if (source?.url) urls.add(source.url)
  }

  return [...urls]
}

function normalizePrograms(programs: EpgProgram[]): EpgProgram[] {
  const sorted = [...programs].sort((a, b) => Date.parse(a.start) - Date.parse(b.start))
  const result: EpgProgram[] = []

  for (const program of sorted) {
    const start = Date.parse(program.start)
    let stop = Date.parse(program.stop)
    if (!Number.isFinite(start)) continue
    if (!Number.isFinite(stop) || stop <= start) stop = start + 30 * 60 * 1000

    const previous = result[result.length - 1]
    if (previous) {
      const previousStart = Date.parse(previous.start)
      // Same start means a duplicated feed; keep the first one.
      if (start <= previousStart) continue
      const previousStop = Date.parse(previous.stop)
      if (start < previousStop) {
        previous.stop = new Date(start).toISOString()
      }
    }

    result.push({
      ...program,
      start: new Date(start).toISOString(),
      stop: new Date(stop).toISOString(),
    })
  }

  return result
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
  const catalogPath = path.join(process.cwd(), 'data', 'catalog.json')
  let catalog: CatalogFile
  try {
    catalog = JSON.parse(await readFile(catalogPath, 'utf8')) as CatalogFile
  } catch {
    console.error('No se pudo leer data/catalog.json. Ejecutá `pnpm sync:catalog` primero.')
    process.exit(1)
    return
  }

  const ids = new Set(catalog.channels.map((channel) => channel.id))
  const byChannel = new Map<string, EpgProgram[]>()
  const sources: Record<string, number> = {}

  const push = (channelId: string, programs: EpgProgram[]) => {
    if (!ids.has(channelId) || programs.length === 0) return
    const current = byChannel.get(channelId) ?? []
    current.push(...programs)
    byChannel.set(channelId, current)
  }

  if (process.env.EPG_DISABLE_MITV !== '1') {
    console.log('Cargando guía de mi.tv (Argentina)…')
    const mapping = await loadMiTvMapping(ids)
    console.log(`  ${mapping.size} canales mapeados en mi.tv`)

    let done = 0
    await mapLimit([...mapping.entries()], MITV_CONCURRENCY, async ([channelId, siteId]) => {
      const dates = Array.from({ length: MITV_DAYS }, (_value, offset) => arDate(offset))
      const days = await Promise.all(dates.map((date) => fetchMiTvDay(siteId, date)))
      const programs = days.flat()
      push(channelId, programs)
      sources['mi.tv'] = (sources['mi.tv'] ?? 0) + programs.length

      done += 1
      if (done % 10 === 0 || done === mapping.size) {
        console.log(`  ${done}/${mapping.size} canales de mi.tv revisados…`)
      }
    })
  }

  const urls = new Set(await discoverXmltvUrls(ids))
  for (const url of (process.env.EPG_URLS ?? '')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean)) {
    urls.add(url)
  }

  if (urls.size > 0) {
    console.log(`Descargando ${urls.size} fuente(s) XMLTV…`)
    await mapLimit([...urls], XMLTV_CONCURRENCY, async (url) => {
      const text = await fetchText(url, 120_000)
      if (!text) return

      const parsed = parseXmltv(text, ids)
      let count = 0
      for (const [channelId, programs] of parsed) {
        push(channelId, programs)
        count += programs.length
      }
      sources.xmltv = (sources.xmltv ?? 0) + count

      let host = url
      try {
        host = new URL(url).host
      } catch {
        /* keep the raw URL */
      }
      console.log(`  ${count} programas desde ${host}`)
    })
  }

  const now = Date.now()
  const channels: Record<string, EpgProgram[]> = {}
  for (const [channelId, programs] of byChannel) {
    const normalized = normalizePrograms(programs).filter((program) => {
      const start = Date.parse(program.start)
      const stop = Date.parse(program.stop)
      return stop >= now - WINDOW_BEFORE_MS && start <= now + WINDOW_AFTER_MS
    })
    if (normalized.length > 0) channels[channelId] = normalized
  }

  const output: EpgFile = {
    generatedAt: new Date().toISOString(),
    timezone: TIMEZONE,
    sources,
    channels,
  }

  const dir = path.join(process.cwd(), 'data')
  await mkdir(dir, { recursive: true })
  await writeFile(path.join(dir, 'epg.json'), `${JSON.stringify(output, null, 2)}\n`)

  const totalPrograms = Object.values(channels).reduce((total, list) => total + list.length, 0)
  console.log(`\nGuía: ${Object.keys(channels).length} canales, ${totalPrograms} programas`)
  for (const [source, count] of Object.entries(sources)) {
    console.log(`  ${source}: ${count} programas`)
  }
  console.log('Escrito en data/epg.json')
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
