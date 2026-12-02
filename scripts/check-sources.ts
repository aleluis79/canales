import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { OFFICIAL_SOURCES } from '../shared/official-sources'
import type { SourceStatus, StatusFile } from '../shared/types'

const UA =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
const TIMEOUT_MS = 12_000

async function checkHls(url: string): Promise<SourceStatus> {
  const started = Date.now()
  try {
    const res = await fetch(url, {
      headers: { 'user-agent': UA, referer: new URL(url).origin },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    const body = res.ok ? await res.text() : ''
    const ok = res.ok && body.includes('#EXTM3U')
    return {
      ok,
      checkedAt: new Date().toISOString(),
      latencyMs: Date.now() - started,
      detail: ok ? 'Playlist HLS válida' : `HTTP ${res.status}`,
    }
  } catch (error) {
    return {
      ok: false,
      checkedAt: new Date().toISOString(),
      latencyMs: Date.now() - started,
      detail: error instanceof Error ? error.message : 'Error desconocido',
    }
  }
}

async function checkYouTube(channelId: string): Promise<SourceStatus> {
  const started = Date.now()
  try {
    const res = await fetch(`https://www.youtube.com/channel/${channelId}/live`, {
      headers: { 'user-agent': UA, 'accept-language': 'es-AR,es;q=0.9' },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    const html = res.ok ? await res.text() : ''
    const live = /"isLive":true|"hlsManifestUrl"/.test(html)
    return {
      ok: res.ok && live,
      checkedAt: new Date().toISOString(),
      latencyMs: Date.now() - started,
      detail: !res.ok ? `HTTP ${res.status}` : live ? 'Transmisión en vivo' : 'Sin vivo ahora',
    }
  } catch (error) {
    return {
      ok: false,
      checkedAt: new Date().toISOString(),
      latencyMs: Date.now() - started,
      detail: error instanceof Error ? error.message : 'Error desconocido',
    }
  }
}

async function main() {
  const entries = Object.entries(OFFICIAL_SOURCES)
  console.log(`Verificando ${entries.length} canales con fuente oficial…`)

  const results: Record<string, SourceStatus> = {}
  await Promise.all(
    entries.map(async ([channelId, sources]) => {
      const checks = await Promise.all(
        sources.map((source) =>
          source.kind === 'hls' && source.url
            ? checkHls(source.url)
            : source.kind === 'youtube' && source.channelId
              ? checkYouTube(source.channelId)
              : Promise.resolve<SourceStatus>({
                  ok: false,
                  checkedAt: new Date().toISOString(),
                  detail: 'Fuente incompleta',
                }),
        ),
      )
      const ok = checks.some((check) => check.ok)
      results[channelId] = {
        ok,
        checkedAt: new Date().toISOString(),
        latencyMs: checks[0]?.latencyMs,
        detail: checks.map((check) => check.detail).join(' · '),
      }
      console.log(`${ok ? 'OK  ' : 'FAIL'} ${channelId} — ${results[channelId].detail}`)
    }),
  )

  const status: StatusFile = { updatedAt: new Date().toISOString(), results }
  const dir = path.join(process.cwd(), 'data')
  await mkdir(dir, { recursive: true })
  await writeFile(path.join(dir, 'status.json'), `${JSON.stringify(status, null, 2)}\n`)

  const okCount = Object.values(results).filter((r) => r.ok).length
  console.log(`\n${okCount}/${entries.length} fuentes disponibles. Escrito en data/status.json`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
