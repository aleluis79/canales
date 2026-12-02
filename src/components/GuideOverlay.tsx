import { useEffect, useMemo, useRef, useState } from 'react'
import { categoryLabel } from '../../shared/official-sources'
import { EPG_TIMEZONE, formatDate, formatTime } from '../lib/epg'
import type { Channel, EpgProgram } from '../lib/types'
import {
  CalendarIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CloseIcon,
  ClockIcon,
} from './icons'

interface GuideOverlayProps {
  channels: Channel[]
  guides: Record<string, EpgProgram[]>
  now: number
  generatedAt?: string
  timezone?: string
  onClose: () => void
  onPlay: (channel: Channel) => void
}

const HOURS = 12
const PX_PER_MINUTE = 3
const ROW_HEIGHT = 66
const CHANNEL_WIDTH = 208
const TOTAL_WIDTH = HOURS * 60 * PX_PER_MINUTE
const WINDOW_MS = HOURS * 60 * 60 * 1000
const HOUR_MS = 60 * 60 * 1000

const PALETTE = [
  'border-sky-400/25 bg-sky-400/10 text-sky-100',
  'border-emerald-400/25 bg-emerald-400/10 text-emerald-100',
  'border-violet-400/25 bg-violet-400/10 text-violet-100',
  'border-amber-400/25 bg-amber-400/10 text-amber-100',
  'border-rose-400/25 bg-rose-400/10 text-rose-100',
  'border-cyan-400/25 bg-cyan-400/10 text-cyan-100',
]

function paletteFor(value: string): string {
  let hash = 0
  for (let index = 0; index < value.length; index += 1) {
    hash = (hash * 31 + value.charCodeAt(index)) | 0
  }
  return PALETTE[Math.abs(hash) % PALETTE.length]
}

function floorHour(ms: number): number {
  const date = new Date(ms)
  date.setMinutes(0, 0, 0)
  return date.getTime()
}

function initialAnchor(): number {
  return floorHour(Date.now()) - HOUR_MS
}

function initials(name: string): string {
  const words = name
    .replace(/[^\p{L}\p{N} ]/gu, ' ')
    .split(/\s+/)
    .filter(Boolean)
  if (words.length === 0) return 'TV'
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase()
  return `${words[0][0]}${words[1][0]}`.toUpperCase()
}

function ChannelMark({ channel }: { channel: Channel }) {
  const [failed, setFailed] = useState(false)

  return (
    <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-white/[0.04]">
      {channel.logo && !failed ? (
        <img
          src={channel.logo}
          alt=""
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className="max-h-8 max-w-8 object-contain"
        />
      ) : (
        <span className="text-[10px] font-semibold text-zinc-400">{initials(channel.name)}</span>
      )}
    </div>
  )
}

export function GuideOverlay({
  channels,
  guides,
  now,
  generatedAt,
  timezone = EPG_TIMEZONE,
  onClose,
  onPlay,
}: GuideOverlayProps) {
  const [anchor, setAnchor] = useState(initialAnchor)
  const [onlyWithGuide, setOnlyWithGuide] = useState(true)
  const scrollerRef = useRef<HTMLDivElement>(null)

  const windowEnd = anchor + WINDOW_MS
  const nowOffset =
    now >= anchor && now <= windowEnd ? ((now - anchor) / 60_000) * PX_PER_MINUTE : null

  const hours = useMemo(
    () => Array.from({ length: HOURS + 1 }, (_value, index) => anchor + index * HOUR_MS),
    [anchor],
  )

  const visibleChannels = useMemo(
    () => (onlyWithGuide ? channels.filter((channel) => guides[channel.id]?.length) : channels),
    [channels, guides, onlyWithGuide],
  )

  useEffect(() => {
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'

    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)

    return () => {
      document.body.style.overflow = previousOverflow
      window.removeEventListener('keydown', onKey)
    }
  }, [onClose])

  const goToNow = () => {
    setAnchor(initialAnchor())
    window.requestAnimationFrame(() => {
      scrollerRef.current?.scrollTo({
        left: Math.max(0, 60 * PX_PER_MINUTE - 80),
        behavior: 'smooth',
      })
    })
  }

  useEffect(() => {
    // On open, leave "now" comfortably inside the visible area.
    scrollerRef.current?.scrollTo({ left: Math.max(0, 60 * PX_PER_MINUTE - 80) })
  }, [])

  const withGuide = channels.filter((channel) => guides[channel.id]?.length).length

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Guía de programación"
      className="fixed inset-0 z-50 flex flex-col bg-[#050507]/97 backdrop-blur-md"
    >
      <header className="flex flex-wrap items-center gap-3 border-b border-white/5 px-4 py-3 sm:px-6">
        <div className="flex items-center gap-3">
          <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-sky-500/15 text-sky-300">
            <CalendarIcon className="h-5 w-5" />
          </span>
          <div>
            <h2 className="text-base font-semibold text-zinc-100">Guía de programación</h2>
            <p className="text-xs text-zinc-500">
              {formatDate(new Date(anchor).toISOString())} · {formatTime(new Date(anchor).toISOString())}{' '}
              a {formatTime(new Date(windowEnd).toISOString())} ({timezone})
            </p>
          </div>
        </div>

        <div className="ml-auto flex flex-wrap items-center gap-1.5">
          <span className="mr-1 hidden text-xs text-zinc-600 sm:inline">
            {withGuide} canales con datos
            {generatedAt
              ? ` · actualizada ${new Date(generatedAt).toLocaleString('es-AR', {
                  dateStyle: 'short',
                  timeStyle: 'short',
                  timeZone: timezone,
                })}`
              : ''}
          </span>

          <button
            type="button"
            onClick={() => setAnchor((value) => value - 6 * HOUR_MS)}
            aria-label="Ver 6 horas antes"
            className="rounded-lg border border-white/10 bg-white/[0.04] p-2 text-zinc-400 transition hover:bg-white/10 hover:text-white"
          >
            <ChevronLeftIcon className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={goToNow}
            className="flex items-center gap-1.5 rounded-lg border border-sky-400/30 bg-sky-400/10 px-2.5 py-2 text-xs font-medium text-sky-300 transition hover:bg-sky-400/20"
          >
            <ClockIcon className="h-4 w-4" />
            Ahora
          </button>
          <button
            type="button"
            onClick={() => setAnchor((value) => value + 6 * HOUR_MS)}
            aria-label="Ver 6 horas después"
            className="rounded-lg border border-white/10 bg-white/[0.04] p-2 text-zinc-400 transition hover:bg-white/10 hover:text-white"
          >
            <ChevronRightIcon className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar guía"
            className="ml-1 rounded-lg bg-white/5 p-2 text-zinc-300 transition hover:bg-white/10 hover:text-white"
          >
            <CloseIcon className="h-5 w-5" />
          </button>
        </div>
      </header>

      <div className="flex flex-wrap items-center gap-2 border-b border-white/5 px-4 py-2 text-xs sm:px-6">
        <button
          type="button"
          aria-pressed={onlyWithGuide}
          onClick={() => setOnlyWithGuide((value) => !value)}
          className={[
            'rounded-full border px-3 py-1 font-medium transition',
            onlyWithGuide
              ? 'border-sky-400/50 bg-sky-400/15 text-sky-300'
              : 'border-white/10 bg-white/[0.03] text-zinc-400 hover:text-zinc-200',
          ].join(' ')}
        >
          Solo canales con guía
        </button>
        <span className="text-zinc-600">
          {visibleChannels.length} {visibleChannels.length === 1 ? 'canal' : 'canales'} en pantalla
        </span>
        <span className="ml-auto hidden text-zinc-600 md:inline">
          Clic en un programa para reproducir el canal
        </span>
      </div>

      {visibleChannels.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 text-center">
          <CalendarIcon className="h-10 w-10 text-zinc-700" />
          <p className="text-sm text-zinc-300">No hay datos de programación para estos canales.</p>
          <p className="max-w-md text-xs text-zinc-500">
            Generá la guía con <code className="text-zinc-400">pnpm sync:epg</code> o desactivá el
            filtro para ver todos los canales.
          </p>
        </div>
      ) : (
        <div ref={scrollerRef} className="flex-1 overflow-auto">
          <div className="relative" style={{ width: CHANNEL_WIDTH + TOTAL_WIDTH }}>
            <div className="sticky top-0 z-30 flex h-11 border-b border-white/10 bg-[#0a0a0e]">
              <div className="sticky left-0 z-40 flex w-52 shrink-0 items-center border-r border-white/10 bg-[#0a0a0e] px-3 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                Canal
              </div>
              <div className="relative shrink-0" style={{ width: TOTAL_WIDTH }}>
                {hours.map((hour, index) => (
                  <div
                    key={hour}
                    className="absolute inset-y-0 border-l border-white/10"
                    style={{ left: index * 60 * PX_PER_MINUTE }}
                  >
                    <span className="ml-1.5 text-[10px] tabular-nums text-zinc-500">
                      {formatTime(new Date(hour).toISOString())}
                    </span>
                  </div>
                ))}
                {nowOffset !== null && (
                  <div
                    className="absolute inset-y-0 z-10 border-l-2 border-sky-400"
                    style={{ left: nowOffset }}
                  >
                    <span className="absolute -top-px left-1 rounded-b bg-sky-500 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-black">
                      Ahora
                    </span>
                  </div>
                )}
              </div>
            </div>

            <div className="relative">
              {visibleChannels.map((channel) => {
                const programs = guides[channel.id] ?? []
                return (
                  <div
                    key={channel.id}
                    className="flex border-b border-white/[0.04]"
                    style={{ height: ROW_HEIGHT }}
                  >
                    <div className="sticky left-0 z-20 flex w-52 shrink-0 items-center gap-2 border-r border-white/[0.06] bg-[#0a0a0e] px-3">
                      <ChannelMark channel={channel} />
                      <div className="min-w-0">
                        <p className="truncate text-xs font-medium text-zinc-200">{channel.name}</p>
                        <p className="truncate text-[10px] text-zinc-600">
                          {channel.official ? 'Oficial' : 'Pública'}
                        </p>
                      </div>
                    </div>

                    <div className="relative shrink-0" style={{ width: TOTAL_WIDTH }}>
                      {hours.map((hour, index) => (
                        <div
                          key={hour}
                          className="absolute inset-y-0 border-l border-white/[0.04]"
                          style={{ left: index * 60 * PX_PER_MINUTE }}
                        />
                      ))}

                      {programs.length === 0 ? (
                        <span className="absolute left-3 top-1/2 -translate-y-1/2 text-[11px] text-zinc-700">
                          Sin datos de programación
                        </span>
                      ) : (
                        programs.map((program, index) => {
                          const start = Date.parse(program.start)
                          const stop = Date.parse(program.stop)
                          const from = Math.max(start, anchor)
                          const to = Math.min(stop, windowEnd)
                          if (to <= from) return null

                          const left = ((from - anchor) / 60_000) * PX_PER_MINUTE
                          const width = Math.max(4, ((to - from) / 60_000) * PX_PER_MINUTE - 2)
                          const current = start <= now && now < stop

                          return (
                            <button
                              key={`${program.start}-${index}`}
                              type="button"
                              onClick={() => onPlay(channel)}
                              title={`${program.title} · ${formatTime(program.start)}–${formatTime(
                                program.stop,
                              )}${program.description ? `\n${program.description}` : ''}`}
                              className={[
                                'absolute top-1.5 bottom-1.5 overflow-hidden rounded-lg border px-2 py-1 text-left transition hover:z-10 hover:brightness-125 focus-visible:z-10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400',
                                paletteFor(program.title),
                                current ? 'ring-1 ring-sky-400/70' : '',
                              ].join(' ')}
                              style={{ left, width }}
                            >
                              <p className="truncate text-[11px] font-medium leading-tight">
                                {program.title}
                              </p>
                              {width > 76 && (
                                <p className="mt-0.5 truncate text-[10px] leading-tight opacity-70">
                                  {formatTime(program.start)}
                                  {program.category ? ` · ${categoryLabel(program.category)}` : ''}
                                </p>
                              )}
                            </button>
                          )
                        })
                      )}
                    </div>
                  </div>
                )
              })}

              {nowOffset !== null && (
                <div
                  className="pointer-events-none absolute bottom-0 top-0 z-30 border-l-2 border-sky-400/80"
                  style={{ left: CHANNEL_WIDTH + nowOffset }}
                />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
