import Hls, { ErrorTypes, Events } from 'hls.js'
import { useCallback, useEffect, useRef, useState } from 'react'
import { fetchYouTubeLive } from '../lib/api'
import { currentProgram, formatTime, nextProgram } from '../lib/epg'
import type { Channel, EpgProgram, PlaybackSource, SourceStatus } from '../lib/types'
import {
  AlertIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CloseIcon,
  ExternalIcon,
  MaximizeIcon,
  PlayIcon,
} from './icons'

interface PlayerOverlayProps {
  channel: Channel
  status?: SourceStatus
  programs?: EpgProgram[]
  now: number
  onClose: () => void
  onPrev: () => void
  onNext: () => void
}

function youtubeEmbed(videoId: string): string {
  const params = new URLSearchParams({
    autoplay: '1',
    rel: '0',
    playsinline: '1',
  })
  return `https://www.youtube.com/embed/${videoId}?${params.toString()}`
}

function proxyUrlFor(source: PlaybackSource): string {
  const params = new URLSearchParams({ url: source.url ?? '' })
  if (source.referrer) params.set('ref', source.referrer)
  if (source.userAgent) params.set('ua', source.userAgent)
  return `/proxy?${params.toString()}`
}

function externalUrl(source: PlaybackSource | undefined): string | undefined {
  if (!source) return undefined
  if (source.kind === 'youtube' && source.channelId) {
    return `https://www.youtube.com/channel/${source.channelId}/live`
  }
  return source.url
}

export function PlayerOverlay({
  channel,
  status,
  programs,
  now,
  onClose,
  onPrev,
  onNext,
}: PlayerOverlayProps) {
  const [activeIndex, setActiveIndex] = useState(0)
  const source = channel.sources[activeIndex]
  const videoRef = useRef<HTMLVideoElement>(null)
  const playerRef = useRef<HTMLDivElement>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(source?.kind === 'hls')
  const [attempt, setAttempt] = useState(0)
  const [controlsVisible, setControlsVisible] = useState(true)
  const [youtubeVideoId, setYoutubeVideoId] = useState<string | null>(null)
  const [youtubeError, setYoutubeError] = useState<string | null>(null)
  // The broadcaster can disable the official embed; in that case we play the
  // proxied HLS manifest through hls.js instead of the iframe.
  const [youtubeFallback, setYoutubeFallback] = useState(false)
  const hideTimer = useRef<number | null>(null)

  const clearHideTimer = useCallback(() => {
    if (hideTimer.current !== null) {
      window.clearTimeout(hideTimer.current)
      hideTimer.current = null
    }
  }, [])

  const scheduleHide = useCallback(() => {
    clearHideTimer()
    const video = videoRef.current
    if (!document.fullscreenElement || !video || video.paused) return
    hideTimer.current = window.setTimeout(() => {
      const current = videoRef.current
      if (!document.fullscreenElement || !current || current.paused) return
      setControlsVisible(false)
    }, 2500)
  }, [clearHideTimer])

  const revealControls = useCallback(() => {
    setControlsVisible(true)
    scheduleHide()
  }, [scheduleHide])

  useEffect(() => {
    setError(null)
    setLoading(channel.sources[activeIndex]?.kind === 'hls')
    setControlsVisible(true)
    setYoutubeFallback(false)
  }, [activeIndex, channel.id, channel.sources])

  useEffect(() => {
    if (source?.kind !== 'youtube' || !source.channelId) return

    const channelId = source.channelId
    let alive = true

    setYoutubeVideoId(null)
    setYoutubeError(null)
    setYoutubeFallback(false)

    fetchYouTubeLive(channelId)
      .then((live) => {
        if (!alive) return
        if (!live?.videoId) {
          setYoutubeError('La transmisión en vivo no está disponible en este momento.')
        } else if (live.playableInEmbed === false) {
          setYoutubeFallback(true)
        } else {
          setYoutubeVideoId(live.videoId)
        }
      })

    return () => {
      alive = false
    }
  }, [source?.kind, source?.channelId, attempt])

  useEffect(() => {
    const onFullscreenChange = () => {
      setControlsVisible(true)
      scheduleHide()
    }
    document.addEventListener('fullscreenchange', onFullscreenChange)
    return () => {
      document.removeEventListener('fullscreenchange', onFullscreenChange)
      clearHideTimer()
    }
  }, [scheduleHide, clearHideTimer])

  useEffect(() => {
    const video = videoRef.current
    if (!video) return

    const onPlay = () => scheduleHide()
    const onPause = () => {
      clearHideTimer()
      setControlsVisible(true)
    }

    video.addEventListener('play', onPlay)
    video.addEventListener('pause', onPause)
    return () => {
      video.removeEventListener('play', onPlay)
      video.removeEventListener('pause', onPause)
    }
  }, [scheduleHide, clearHideTimer])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
      if (event.key === 'ArrowLeft') onPrev()
      if (event.key === 'ArrowRight') onNext()
    }
    window.addEventListener('keydown', onKey)
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      window.removeEventListener('keydown', onKey)
      document.body.style.overflow = previousOverflow
    }
  }, [onClose, onPrev, onNext])

  useEffect(() => {
    const video = videoRef.current
    if (!video) return

    const hlsFallback = source?.kind === 'youtube' && youtubeFallback
    if (source?.kind !== 'hls' && !hlsFallback) return

    setError(null)
    setLoading(true)

    // For a YouTube source that cannot be embedded, our own `/live` endpoint
    // resolves the current manifest and rewrites its segments through `/proxy`.
    const direct = hlsFallback
      ? `/live/${encodeURIComponent(channel.id)}/stream.m3u8`
      : source?.url
    if (!direct) return

    const proxied = source?.kind === 'hls' ? proxyUrlFor(source) : direct
    // Default to the proxy: some CDNs only send CORS headers on the master
    // playlist and block segments requested from the browser. `proxy: false`
    // opts a source into direct playback.
    const candidates =
      source?.kind === 'hls' && source.proxy !== false
        ? [proxied, direct]
        : [direct]

    let index = 0
    let hls: Hls | null = null
    let cancelled = false
    let mediaRecoveries = 0
    let detachNative: (() => void) | null = null

    const play = () => {
      video.play().catch(() => {
        /* Autoplay bloqueado: el usuario puede usar los controles. */
      })
    }

    const giveUp = () => {
      if (cancelled) return
      if (activeIndex < channel.sources.length - 1) {
        setActiveIndex(activeIndex + 1)
        return
      }
      setLoading(false)
      setError('No se pudo reproducir ninguna fuente de este canal.')
    }

    const start = () => {
      if (cancelled) return
      const url = candidates[index]

      // Prefer hls.js: some Chromium builds report native HLS support but
      // cannot actually decode the stream. Native is the Safari/iOS path.
      if (!Hls.isSupported()) {
        if (!video.canPlayType('application/vnd.apple.mpegurl')) {
          giveUp()
          return
        }

        detachNative?.()
        const onReady = () => {
          setLoading(false)
          play()
        }
        const onError = () => {
          if (index < candidates.length - 1) {
            index += 1
            start()
            return
          }
          giveUp()
        }
        video.src = url
        video.addEventListener('loadeddata', onReady)
        video.addEventListener('error', onError)
        detachNative = () => {
          video.removeEventListener('loadeddata', onReady)
          video.removeEventListener('error', onError)
        }
        return
      }

      hls?.destroy()
      hls = new Hls({ enableWorker: true, backBufferLength: 30 })
      hls.loadSource(url)
      hls.attachMedia(video)

      hls.on(Events.MANIFEST_PARSED, () => {
        setLoading(false)
        play()
      })

      hls.on(Events.ERROR, (_event, data) => {
        if (!data.fatal) return

        if (data.type === ErrorTypes.NETWORK_ERROR) {
          if (index < candidates.length - 1) {
            index += 1
            start()
            return
          }
          giveUp()
          return
        }

        if (data.type === ErrorTypes.MEDIA_ERROR && mediaRecoveries < 2) {
          mediaRecoveries += 1
          hls?.recoverMediaError()
          return
        }

        giveUp()
      })
    }

    start()

    return () => {
      cancelled = true
      detachNative?.()
      hls?.destroy()
      video.removeAttribute('src')
      video.load()
    }
  }, [source, activeIndex, channel.id, channel.sources, attempt, youtubeFallback])

  const toggleFullscreen = () => {
    const element = playerRef.current
    if (!element) return
    if (document.fullscreenElement) {
      void document.exitFullscreen()
    } else {
      void element.requestFullscreen?.()
    }
  }

  const external = externalUrl(source)
  const isPublic = (source?.tier ?? 'official') === 'public'
  const current = currentProgram(programs, now)
  const next = nextProgram(programs, now)

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Reproductor: ${channel.name}`}
      className="fixed inset-0 z-50 flex flex-col bg-[#050507]/97 backdrop-blur-md"
    >
      <header className="flex items-center gap-3 border-b border-white/5 px-4 py-3 sm:px-6">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <h2 className="truncate text-base font-semibold text-zinc-100">{channel.name}</h2>
            <span
              className={[
                'shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium',
                isPublic
                  ? 'bg-sky-500/15 text-sky-300'
                  : 'bg-emerald-500/15 text-emerald-300',
              ].join(' ')}
            >
              {isPublic ? 'Pública' : 'Oficial'}
            </span>
          </div>
          <p className="truncate text-xs text-zinc-500">
            {source?.label ?? 'Sin fuente'}
            {channel.sources.length > 1 && (
              <span className="text-zinc-600">
                {' '}
                · fuente {activeIndex + 1} de {channel.sources.length}
              </span>
            )}
          </p>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onPrev}
            aria-label="Canal anterior"
            className="rounded-lg p-2 text-zinc-400 transition hover:bg-white/5 hover:text-white"
          >
            <ChevronLeftIcon className="h-5 w-5" />
          </button>
          <button
            type="button"
            onClick={onNext}
            aria-label="Canal siguiente"
            className="rounded-lg p-2 text-zinc-400 transition hover:bg-white/5 hover:text-white"
          >
            <ChevronRightIcon className="h-5 w-5" />
          </button>
          <button
            type="button"
            onClick={toggleFullscreen}
            aria-label="Pantalla completa"
            className="hidden rounded-lg p-2 text-zinc-400 transition hover:bg-white/5 hover:text-white sm:block"
          >
            <MaximizeIcon className="h-5 w-5" />
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar reproductor"
            className="ml-1 rounded-lg bg-white/5 p-2 text-zinc-300 transition hover:bg-white/10 hover:text-white"
          >
            <CloseIcon className="h-5 w-5" />
          </button>
        </div>
      </header>

      <div className="flex flex-1 items-center justify-center p-3 sm:p-6">
        <div
          ref={playerRef}
          onPointerMove={revealControls}
          onPointerDown={revealControls}
          className={[
            'relative aspect-video w-full max-w-6xl overflow-hidden rounded-xl bg-black ring-1 ring-white/10',
            controlsVisible ? '' : 'cursor-none',
          ].join(' ')}
        >
          {source?.kind === 'youtube' && source.channelId && !youtubeFallback ? (
            youtubeVideoId ? (
              <iframe
                key={youtubeVideoId}
                src={youtubeEmbed(youtubeVideoId)}
                title={`${channel.name} en vivo`}
                allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
                allowFullScreen
                className="h-full w-full border-0"
              />
            ) : youtubeError ? (
              <div className="flex h-full flex-col items-center justify-center gap-4 bg-black/80 px-6 text-center">
                <AlertIcon className="h-8 w-8 text-amber-400" />
                <div>
                  <p className="text-sm font-medium text-zinc-100">{youtubeError}</p>
                  <p className="mt-1 text-xs text-zinc-500">
                    Podés verlo directamente en el canal oficial de YouTube.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setAttempt((value) => value + 1)}
                    className="rounded-lg bg-sky-500 px-3 py-1.5 text-sm font-medium text-black transition hover:bg-sky-400"
                  >
                    Reintentar
                  </button>
                  {external && (
                    <a
                      href={external}
                      target="_blank"
                      rel="noreferrer"
                      className="rounded-lg bg-white/10 px-3 py-1.5 text-sm text-zinc-200 transition hover:bg-white/15"
                    >
                      Abrir en YouTube
                    </a>
                  )}
                </div>
              </div>
            ) : (
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/40">
                <span className="h-8 w-8 animate-spin rounded-full border-2 border-white/20 border-t-sky-400" />
                <span className="text-xs text-zinc-400">Buscando la señal en vivo…</span>
              </div>
            )
          ) : source?.kind === 'hls' ||
            (source?.kind === 'youtube' && youtubeFallback) ? (
            <>
              <video
                ref={videoRef}
                controls={controlsVisible}
                autoPlay
                playsInline
                className="h-full w-full bg-black"
              />

              {loading && !error && (
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/40">
                  <span className="h-8 w-8 animate-spin rounded-full border-2 border-white/20 border-t-sky-400" />
                  <span className="text-xs text-zinc-400">Conectando con la señal…</span>
                </div>
              )}

              {error && (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-black/80 px-6 text-center">
                  <AlertIcon className="h-8 w-8 text-amber-400" />
                  <div>
                    <p className="text-sm font-medium text-zinc-100">{error}</p>
                    <p className="mt-1 text-xs text-zinc-500">
                      Puede estar geobloqueada, fuera de línea o ser una fuente caída.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setAttempt((value) => value + 1)}
                      className="rounded-lg bg-sky-500 px-3 py-1.5 text-sm font-medium text-black transition hover:bg-sky-400"
                    >
                      Reintentar
                    </button>
                    {external && (
                      <a
                        href={external}
                        target="_blank"
                        rel="noreferrer"
                        className="rounded-lg bg-white/10 px-3 py-1.5 text-sm text-zinc-200 transition hover:bg-white/15"
                      >
                        Abrir señal
                      </a>
                    )}
                  </div>
                </div>
              )}
            </>
          ) : (
            <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
              <PlayIcon className="h-8 w-8 text-zinc-600" />
              <p className="text-sm text-zinc-400">Este canal no tiene una fuente disponible.</p>
            </div>
          )}
        </div>
      </div>

      <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-white/5 px-4 py-3 text-xs text-zinc-500 sm:px-6">
        <div className="min-w-0 flex-1">
          {current ? (
            <p className="truncate text-zinc-400">
              <span className="font-medium text-sky-400">Ahora</span>{' '}
              <span className="text-zinc-200">{current.title}</span>
              <span className="text-zinc-600"> · hasta {formatTime(current.stop)}</span>
            </p>
          ) : (
            <span>
              {status
                ? status.ok
                  ? 'Fuente oficial verificada en línea'
                  : `Estado: ${status.detail ?? 'sin verificar'}`
                : isPublic
                  ? 'Señal pública de iptv-org'
                  : 'Estado sin verificar'}
            </span>
          )}
          {next && (
            <p className="truncate text-[11px] text-zinc-600">
              Después: {next.title} · {formatTime(next.start)}
            </p>
          )}
        </div>
        <div className="flex items-center gap-4">
          <span className="hidden sm:inline">
            {isPublic
              ? 'Fuente pública: puede fallar o estar geobloqueada'
              : source?.kind === 'youtube'
                ? youtubeFallback
                  ? 'Reproducido vía proxy HLS: el canal no permite el embed'
                  : 'Reproducido con el reproductor oficial de YouTube'
                : 'Señal HLS oficial del canal'}
          </span>
          {external && (
            <a
              href={external}
              target="_blank"
              rel="noreferrer"
              className="flex items-center gap-1.5 text-zinc-400 transition hover:text-sky-400"
            >
              Abrir en el sitio oficial
              <ExternalIcon className="h-3.5 w-3.5" />
            </a>
          )}
        </div>
      </footer>
    </div>
  )
}
