import type { EpgProgram } from './types'

export const EPG_TIMEZONE = 'America/Argentina/Buenos_Aires'

const timeFormatter = new Intl.DateTimeFormat('es-AR', {
  hour: '2-digit',
  minute: '2-digit',
  timeZone: EPG_TIMEZONE,
})

const dateFormatter = new Intl.DateTimeFormat('es-AR', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  timeZone: EPG_TIMEZONE,
})

export function formatTime(iso: string): string {
  return timeFormatter.format(new Date(iso))
}

export function formatDate(iso: string): string {
  return dateFormatter.format(new Date(iso))
}

export function currentProgram(
  programs: EpgProgram[] | undefined,
  at = Date.now(),
): EpgProgram | undefined {
  if (!programs) return undefined
  return programs.find((program) => {
    const start = Date.parse(program.start)
    const stop = Date.parse(program.stop)
    return start <= at && at < stop
  })
}

export function nextProgram(
  programs: EpgProgram[] | undefined,
  at = Date.now(),
): EpgProgram | undefined {
  if (!programs) return undefined
  return programs.find((program) => Date.parse(program.start) > at)
}

/** Progress of the current programme, clamped to 0..1. */
export function programProgress(program: EpgProgram, at = Date.now()): number {
  const start = Date.parse(program.start)
  const stop = Date.parse(program.stop)
  if (!Number.isFinite(start) || !Number.isFinite(stop) || stop <= start) return 0
  return Math.min(1, Math.max(0, (at - start) / (stop - start)))
}
