import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { categoryLabel } from '../shared/official-sources'
import { fetchChannels, fetchEpg, fetchStatus, type ChannelsResponse } from './lib/api'
import type { Channel, EpgFile, StatusFile } from './lib/types'
import { useNow } from './lib/useNow'
import { ChannelCard } from './components/ChannelCard'
import { GuideOverlay } from './components/GuideOverlay'
import { CalendarIcon, CloseIcon, SearchIcon, StarIcon, TvIcon } from './components/icons'

const PlayerOverlay = lazy(() =>
  import('./components/PlayerOverlay').then((module) => ({ default: module.PlayerOverlay })),
)

const FAVORITES_KEY = 'canales:favoritos'
const HISTORY_KEY = 'canales'
const CHANNEL_PARAM = 'canal'
const GUIDE_PARAM = 'guia'

type OverlayState =
  | { overlay: 'player'; channelId: string }
  | { overlay: 'guide' }
  | null

function overlayFromState(state: unknown): OverlayState {
  if (!state || typeof state !== 'object') return null
  const value = (state as Record<string, unknown>)[HISTORY_KEY]
  if (!value || typeof value !== 'object') return null

  const candidate = value as Record<string, unknown>
  if (candidate.overlay === 'player' && typeof candidate.channelId === 'string') {
    return { overlay: 'player', channelId: candidate.channelId }
  }
  if (candidate.overlay === 'guide') return { overlay: 'guide' }
  return null
}

function overlayFromUrl(): OverlayState {
  const params = new URLSearchParams(window.location.search)
  const channelId = params.get(CHANNEL_PARAM)
  if (channelId) return { overlay: 'player', channelId }
  if (params.get(GUIDE_PARAM) === '1') return { overlay: 'guide' }
  return null
}

function overlayUrl(overlay: OverlayState): string {
  const url = new URL(window.location.href)
  url.searchParams.delete(CHANNEL_PARAM)
  url.searchParams.delete(GUIDE_PARAM)
  if (overlay?.overlay === 'player') url.searchParams.set(CHANNEL_PARAM, overlay.channelId)
  if (overlay?.overlay === 'guide') url.searchParams.set(GUIDE_PARAM, '1')
  return `${url.pathname}${url.search}${url.hash}`
}

function normalize(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
}

function readFavorites(): string[] {
  try {
    const raw = localStorage.getItem(FAVORITES_KEY)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : []
  } catch {
    return []
  }
}

function SearchField({
  value,
  onChange,
  className = '',
}: {
  value: string
  onChange: (value: string) => void
  className?: string
}) {
  return (
    <div className={`relative ${className}`}>
      <SearchIcon className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
      <input
        type="search"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Escape') onChange('')
        }}
        placeholder="Buscar canal…"
        aria-label="Buscar canal"
        className="w-full rounded-lg border border-white/10 bg-white/[0.04] py-2 pl-9 pr-9 text-sm text-zinc-100 placeholder:text-zinc-500 transition focus:border-sky-400/50 focus:bg-white/[0.06] focus:outline-none"
      />
      {value && (
        <button
          type="button"
          onClick={() => onChange('')}
          aria-label="Limpiar búsqueda"
          title="Limpiar búsqueda"
          className="absolute right-2 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-md text-zinc-500 transition hover:bg-white/10 hover:text-zinc-200"
        >
          <CloseIcon className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  )
}

function Chip({
  active,
  onClick,
  children,
}: {
  active: boolean
  onClick: () => void
  children: React.ReactNode
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={[
        'shrink-0 rounded-full border px-3 py-1.5 text-xs font-medium transition',
        active
          ? 'border-sky-400/50 bg-sky-400/15 text-sky-300'
          : 'border-white/[0.07] bg-white/[0.03] text-zinc-400 hover:border-white/15 hover:text-zinc-200',
      ].join(' ')}
    >
      {children}
    </button>
  )
}

export default function App() {
  const [data, setData] = useState<ChannelsResponse | null>(null)
  const [status, setStatus] = useState<StatusFile | null>(null)
  const [epg, setEpg] = useState<EpgFile | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('todas')
  const [onlyAvailable, setOnlyAvailable] = useState(true)
  const [onlyOfficial, setOnlyOfficial] = useState(false)
  const [onlyFavorites, setOnlyFavorites] = useState(false)
  const [favorites, setFavorites] = useState<string[]>(() => readFavorites())
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [showGuide, setShowGuide] = useState(false)
  const now = useNow()

  const syncUrl = useCallback((overlay: OverlayState, mode: 'push' | 'replace') => {
    const state = { [HISTORY_KEY]: overlay }
    const url = overlayUrl(overlay)
    if (mode === 'push') window.history.pushState(state, '', url)
    else window.history.replaceState(state, '', url)
  }, [])

  const load = useCallback(() => {
    setLoading(true)
    setError(null)
    let alive = true

    fetchChannels()
      .then((response) => {
        if (alive) setData(response)
      })
      .catch((cause: unknown) => {
        if (alive) setError(cause instanceof Error ? cause.message : 'Error desconocido')
      })
      .finally(() => {
        if (alive) setLoading(false)
      })

    fetchStatus().then((response) => {
      if (alive) setStatus(response)
    })

    fetchEpg().then((response) => {
      if (alive) setEpg(response)
    })

    return () => {
      alive = false
    }
  }, [])

  useEffect(() => {
    const cleanup = load()
    return cleanup
  }, [load])

  useEffect(() => {
    localStorage.setItem(FAVORITES_KEY, JSON.stringify(favorites))
  }, [favorites])

  // Every overlay gets its own history entry so the browser back button closes
  // it instead of leaving the app. The current entry is always normalized to
  // the base page first, even when landing on a deep link.
  const initialized = useRef(false)

  useEffect(() => {
    if (initialized.current) return
    initialized.current = true

    const overlay = overlayFromUrl()
    window.history.replaceState({ [HISTORY_KEY]: null }, '', overlayUrl(null))

    if (!overlay) return
    if (overlay.overlay === 'player') setSelectedId(overlay.channelId)
    else setShowGuide(true)
    syncUrl(overlay, 'push')
  }, [syncUrl])

  useEffect(() => {
    const onPopState = (event: PopStateEvent) => {
      const overlay = overlayFromState(event.state)
      if (overlay?.overlay === 'player') {
        setSelectedId(overlay.channelId)
        setShowGuide(false)
        return
      }
      if (overlay?.overlay === 'guide') {
        setSelectedId(null)
        setShowGuide(true)
        return
      }
      setSelectedId(null)
      setShowGuide(false)
    }

    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [])

  useEffect(() => {
    // A stale deep link (?canal=…) should fall back to the catalog.
    if (!data || !selectedId) return
    if (data.channels.some((channel) => channel.id === selectedId)) return
    window.history.back()
  }, [data, selectedId])

  const channels = data?.channels ?? []
  const guides = epg?.channels ?? {}

  const categories = useMemo(() => {
    const counts = new Map<string, number>()
    for (const channel of channels) {
      for (const name of channel.categories) {
        counts.set(name, (counts.get(name) ?? 0) + 1)
      }
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 14)
  }, [channels])

  const filtered = useMemo(() => {
    const search = normalize(query)
    return channels
      .filter((channel) => !onlyAvailable || channel.available)
      .filter((channel) => !onlyOfficial || channel.official)
      .filter((channel) => !onlyFavorites || favorites.includes(channel.id))
      .filter((channel) => category === 'todas' || channel.categories.includes(category))
      .filter((channel) => {
        if (!search) return true
        if (normalize(channel.name).includes(search)) return true
        return channel.categories.some((name) => normalize(categoryLabel(name)).includes(search))
      })
      .sort(
        (a, b) =>
          Number(b.official) - Number(a.official) ||
          Number(b.available) - Number(a.available) ||
          a.name.localeCompare(b.name, 'es'),
      )
  }, [channels, query, category, onlyAvailable, onlyOfficial, onlyFavorites, favorites])

  const playable = useMemo(() => filtered.filter((channel) => channel.available), [filtered])
  const selected = selectedId ? channels.find((channel) => channel.id === selectedId) : undefined
  const selectedIndex = selected ? playable.findIndex((channel) => channel.id === selected.id) : -1

  const toggleFavorite = useCallback((id: string) => {
    setFavorites((current) =>
      current.includes(id) ? current.filter((value) => value !== id) : [...current, id],
    )
  }, [])

  const showChannel = useCallback(
    (id: string, mode: 'push' | 'replace') => {
      setSelectedId(id)
      setShowGuide(false)
      syncUrl({ overlay: 'player', channelId: id }, mode)
    },
    [syncUrl],
  )

  const openChannel = useCallback(
    (channel: Channel) => showChannel(channel.id, 'push'),
    [showChannel],
  )

  const closePlayer = useCallback(() => {
    if (overlayFromState(window.history.state)) {
      window.history.back()
      return
    }
    setSelectedId(null)
  }, [])

  const openGuide = useCallback(() => {
    setSelectedId(null)
    setShowGuide(true)
    syncUrl({ overlay: 'guide' }, 'push')
  }, [syncUrl])

  const closeGuide = useCallback(() => {
    if (overlayFromState(window.history.state)?.overlay === 'guide') {
      window.history.back()
      return
    }
    setShowGuide(false)
  }, [])

  const prevChannel = useCallback(() => {
    if (playable.length === 0) return
    const index = selectedIndex <= 0 ? playable.length : selectedIndex
    showChannel(playable[(index - 1) % playable.length].id, 'replace')
  }, [playable, selectedIndex, showChannel])

  const nextChannel = useCallback(() => {
    if (playable.length === 0) return
    showChannel(playable[(selectedIndex + 1) % playable.length].id, 'replace')
  }, [playable, selectedIndex, showChannel])

  const total = data?.total ?? channels.length
  const available = data?.available ?? channels.filter((channel) => channel.available).length
  const official = data?.official ?? channels.filter((channel) => channel.official).length

  return (
    <div className="relative min-h-screen">
      <div className="pointer-events-none fixed inset-x-0 top-0 -z-10 h-[420px] bg-[radial-gradient(ellipse_at_top,rgba(14,165,233,0.10),transparent_70%)]" />

      <header className="sticky top-0 z-40 border-b border-white/5 bg-[#07070a]/85 backdrop-blur-xl">
        <div className="mx-auto flex max-w-7xl items-center gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-sky-500 text-black shadow-lg shadow-sky-500/20">
              <TvIcon className="h-5 w-5" />
            </span>
            <div className="leading-none">
              <p className="text-sm font-semibold tracking-tight">
                Canales<span className="text-sky-400">AR</span>
              </p>
              <p className="mt-1 text-[10px] uppercase tracking-[0.18em] text-zinc-500">
                TV en vivo
              </p>
            </div>
          </div>

          <SearchField
            value={query}
            onChange={setQuery}
            className="ml-auto hidden w-full max-w-sm sm:block"
          />

          <button
            type="button"
            onClick={openGuide}
            className="ml-auto flex shrink-0 items-center gap-1.5 rounded-lg border border-sky-400/30 bg-sky-400/10 px-3 py-2 text-xs font-medium text-sky-300 transition hover:bg-sky-400/20 sm:ml-0"
          >
            <CalendarIcon className="h-4 w-4" />
            <span className="hidden sm:inline">Guía</span>
          </button>

          <button
            type="button"
            onClick={() => setOnlyFavorites((value) => !value)}
            aria-pressed={onlyFavorites}
            className={[
              'flex shrink-0 items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition',
              onlyFavorites
                ? 'border-amber-400/40 bg-amber-400/10 text-amber-300'
                : 'border-white/10 bg-white/[0.04] text-zinc-400 hover:text-zinc-200',
            ].join(' ')}
          >
            <StarIcon filled={onlyFavorites} className="h-4 w-4" />
            <span className="hidden xs:inline">Favoritos</span>
            <span className="rounded bg-black/30 px-1.5 py-0.5 text-[10px] text-zinc-400">
              {favorites.length}
            </span>
          </button>
        </div>

        <div className="px-4 pb-3 sm:hidden">
          <SearchField value={query} onChange={setQuery} />
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 pb-16 pt-6 sm:px-6 sm:pt-10">
        <section className="mb-6">
          <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
            La TV argentina, <span className="text-sky-400">en vivo</span>.
          </h1>
          <p className="mt-2 max-w-2xl text-sm text-zinc-400">
            Catálogo completo de iptv-org. Priorizamos las señales oficiales de cada canal y
            sumamos señales públicas verificadas cuando no hay una oficial.
          </p>

          <div className="mt-4 flex flex-wrap items-center gap-2 text-xs">
            <span className="rounded-full border border-white/[0.07] bg-white/[0.03] px-2.5 py-1 text-zinc-400">
              {total} canales
            </span>
            <span className="rounded-full border border-sky-400/20 bg-sky-400/10 px-2.5 py-1 text-sky-300">
              {available} reproducibles
            </span>
            <span className="rounded-full border border-emerald-400/20 bg-emerald-400/10 px-2.5 py-1 text-emerald-300">
              {official} con fuente oficial
            </span>
            {status?.updatedAt && (
              <span className="rounded-full border border-white/[0.07] bg-white/[0.03] px-2.5 py-1 text-zinc-500">
                Verificado{' '}
                {new Date(status.updatedAt).toLocaleString('es-AR', {
                  dateStyle: 'short',
                  timeStyle: 'short',
                })}
              </span>
            )}
          </div>
        </section>

        <div className="mb-6 flex flex-col gap-3">
          <div className="flex gap-2 overflow-x-auto pb-1 no-scrollbar sm:flex-wrap sm:overflow-visible sm:pb-0">
            <Chip active={category === 'todas'} onClick={() => setCategory('todas')}>
              Todas
            </Chip>
            {categories.map(([id, count]) => (
              <Chip key={id} active={category === id} onClick={() => setCategory(id)}>
                {categoryLabel(id)} <span className="text-zinc-500">{count}</span>
              </Chip>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Chip active={onlyAvailable} onClick={() => setOnlyAvailable((value) => !value)}>
              Solo disponibles
            </Chip>
            <Chip active={onlyOfficial} onClick={() => setOnlyOfficial((value) => !value)}>
              Solo oficiales
            </Chip>
            <Chip active={onlyFavorites} onClick={() => setOnlyFavorites((value) => !value)}>
              Solo favoritos
            </Chip>
            {(query || category !== 'todas' || onlyAvailable || onlyOfficial || onlyFavorites) && (
              <button
                type="button"
                onClick={() => {
                  setQuery('')
                  setCategory('todas')
                  setOnlyAvailable(false)
                  setOnlyOfficial(false)
                  setOnlyFavorites(false)
                }}
                className="text-xs text-zinc-500 underline-offset-4 transition hover:text-zinc-300 hover:underline"
              >
                Limpiar filtros
              </button>
            )}
            <span className="ml-auto text-xs text-zinc-500">
              {filtered.length} {filtered.length === 1 ? 'canal' : 'canales'}
            </span>
          </div>
        </div>

        {loading ? (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
            {Array.from({ length: 10 }).map((_, index) => (
              <div
                key={index}
                className="aspect-[16/12] animate-pulse rounded-xl border border-white/5 bg-white/[0.03]"
              />
            ))}
          </div>
        ) : error ? (
          <div className="rounded-xl border border-red-400/20 bg-red-400/5 p-8 text-center">
            <p className="text-sm text-red-300">{error}</p>
            <p className="mt-1 text-xs text-zinc-500">
              Verificá que el servidor esté corriendo en el puerto 8787.
            </p>
            <button
              type="button"
              onClick={load}
              className="mt-4 rounded-lg bg-white/10 px-3 py-1.5 text-sm text-zinc-200 transition hover:bg-white/15"
            >
              Reintentar
            </button>
          </div>
        ) : filtered.length === 0 ? (
          <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-12 text-center">
            <p className="text-sm text-zinc-300">No hay canales con esos filtros.</p>
            <p className="mt-1 text-xs text-zinc-500">Probá con otra búsqueda o categoría.</p>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
            {filtered.map((channel) => (
              <ChannelCard
                key={channel.id}
                channel={channel}
                favorite={favorites.includes(channel.id)}
                status={status?.results[channel.id]}
                programs={guides[channel.id]}
                now={now}
                onPlay={openChannel}
                onToggleFavorite={toggleFavorite}
              />
            ))}
          </div>
        )}
      </main>

      <footer className="border-t border-white/5 px-4 py-8 text-center text-xs text-zinc-600 sm:px-6">
        <p>
          Catálogo de{' '}
          <a
            href="https://github.com/iptv-org/iptv"
            target="_blank"
            rel="noreferrer"
            className="text-zinc-400 underline-offset-4 hover:text-sky-400 hover:underline"
          >
            iptv-org
          </a>
          . Las señales oficiales tienen prioridad; las públicas se usan como respaldo y
          pueden fallar o estar geobloqueadas.
        </p>
        <p className="mt-2">
          Algunas señales solo funcionan desde una IP argentina o pueden estar fuera de línea.
        </p>
      </footer>

      {selected && (
        <Suspense
          fallback={
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#050507]/95">
              <span className="h-8 w-8 animate-spin rounded-full border-2 border-white/20 border-t-sky-400" />
            </div>
          }
        >
          <PlayerOverlay
            key={selected.id}
            channel={selected}
            status={status?.results[selected.id]}
            programs={guides[selected.id]}
            now={now}
            onClose={closePlayer}
            onPrev={prevChannel}
            onNext={nextChannel}
          />
        </Suspense>
      )}

      {showGuide && (
        <GuideOverlay
          channels={playable}
          guides={guides}
          now={now}
          generatedAt={epg?.generatedAt}
          timezone={epg?.timezone}
          onClose={closeGuide}
          onPlay={openChannel}
        />
      )}
    </div>
  )
}
