import { useState } from 'react'
import { categoryLabel } from '../../shared/official-sources'
import { currentProgram, formatTime, programProgress } from '../lib/epg'
import type { Channel, EpgProgram, SourceStatus } from '../lib/types'
import { PlayIcon, StarIcon } from './icons'

interface ChannelCardProps {
  channel: Channel
  favorite: boolean
  status?: SourceStatus
  programs?: EpgProgram[]
  now: number
  onPlay: (channel: Channel) => void
  onToggleFavorite: (id: string) => void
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

export function ChannelCard({
  channel,
  favorite,
  status,
  programs,
  now,
  onPlay,
  onToggleFavorite,
}: ChannelCardProps) {
  const [logoFailed, setLogoFailed] = useState(false)
  const playable = channel.available
  const offline = playable && status ? !status.ok : false
  const current = currentProgram(programs, now)

  const badge = !playable
    ? { text: 'Sin fuente', className: 'bg-zinc-800/90 text-zinc-400' }
    : offline
      ? { text: 'No disponible ahora', className: 'bg-amber-500/15 text-amber-300' }
      : channel.official
        ? { text: 'Oficial', className: 'bg-emerald-500/15 text-emerald-300' }
        : { text: 'Pública', className: 'bg-sky-500/15 text-sky-300' }

  const categories = channel.categories.length
    ? channel.categories.slice(0, 2).map(categoryLabel).join(' · ')
    : 'Sin categoría'

  const activate = () => {
    if (playable) onPlay(channel)
  }

  return (
    <div
      role="button"
      tabIndex={playable ? 0 : -1}
      aria-disabled={!playable}
      aria-label={playable ? `Reproducir ${channel.name}` : `${channel.name} sin fuente disponible`}
      onClick={activate}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          activate()
        }
      }}
      className={[
        'group relative flex flex-col overflow-hidden rounded-xl border border-white/[0.06] bg-zinc-900/60 text-left transition duration-200',
        playable
          ? 'cursor-pointer hover:-translate-y-0.5 hover:border-sky-400/40 hover:bg-zinc-900 hover:shadow-lg hover:shadow-sky-500/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400'
          : 'opacity-60',
      ].join(' ')}
    >
      <div className="relative flex aspect-[16/10] w-full items-center justify-center overflow-hidden bg-gradient-to-br from-zinc-800/80 via-zinc-900 to-zinc-950 p-5">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_0%,rgba(56,189,248,0.10),transparent_65%)]" />

        {channel.logo && !logoFailed ? (
          <img
            src={channel.logo}
            alt={channel.name}
            loading="lazy"
            referrerPolicy="no-referrer"
            onError={() => setLogoFailed(true)}
            className={[
              'relative max-h-16 w-auto max-w-[80%] object-contain drop-shadow-lg transition duration-200',
              playable ? 'group-hover:scale-105' : 'grayscale',
            ].join(' ')}
          />
        ) : (
          <span className="relative text-2xl font-semibold tracking-tight text-zinc-300">
            {initials(channel.name)}
          </span>
        )}

        <button
          type="button"
          aria-label={favorite ? 'Quitar de favoritos' : 'Agregar a favoritos'}
          aria-pressed={favorite}
          onClick={(event) => {
            event.stopPropagation()
            onToggleFavorite(channel.id)
          }}
          onKeyDown={(event) => event.stopPropagation()}
          className={[
            'absolute left-2 top-2 z-20 rounded-full p-1.5 backdrop-blur transition',
            favorite
              ? 'bg-amber-400/15 text-amber-300'
              : 'bg-black/30 text-white/50 hover:bg-black/50 hover:text-white',
          ].join(' ')}
        >
          <StarIcon filled={favorite} className="h-4 w-4" />
        </button>

        <span
          className={`absolute right-2 top-2 z-20 rounded-full px-2 py-0.5 text-[10px] font-medium tracking-wide ${badge.className}`}
        >
          {badge.text}
        </span>

        {playable && (
          <span className="absolute inset-0 z-10 flex items-center justify-center bg-black/40 opacity-0 transition group-hover:opacity-100">
            <span className="flex h-12 w-12 items-center justify-center rounded-full bg-sky-500 text-black shadow-lg shadow-sky-500/30">
              <PlayIcon className="ml-0.5 h-5 w-5" />
            </span>
          </span>
        )}
      </div>

      <div className="flex flex-1 flex-col gap-1 p-3">
        <p className="truncate text-sm font-medium text-zinc-100">{channel.name}</p>
        <p className="truncate text-xs text-zinc-500">{categories}</p>

        {current ? (
          <div className="mt-auto pt-1.5">
            <p className="flex items-center gap-1 truncate text-[11px] text-zinc-400">
              <span className="shrink-0 rounded bg-sky-400/15 px-1 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-sky-300">
                Ahora
              </span>
              <span className="truncate">{current.title}</span>
            </p>
            <div className="mt-1 flex items-center gap-1.5">
              <div className="h-0.5 flex-1 overflow-hidden rounded-full bg-white/10">
                <div
                  className="h-full rounded-full bg-sky-400/80"
                  style={{ width: `${Math.round(programProgress(current, now) * 100)}%` }}
                />
              </div>
              <span className="shrink-0 text-[10px] tabular-nums text-zinc-600">
                {formatTime(current.stop)}
              </span>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  )
}
