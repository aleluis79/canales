export type SourceKind = 'hls' | 'youtube'

/** `official` = published by the broadcaster. `public` = public stream listed by iptv-org. */
export type SourceTier = 'official' | 'public'

export interface PublicStream {
  url: string
  quality?: string
  referrer?: string
  userAgent?: string
}

export interface PlaybackSource {
  kind: SourceKind
  label: string
  /** HLS playlist URL (kind === 'hls'). */
  url?: string
  /** YouTube channel id for a live-stream embed (kind === 'youtube'). */
  channelId?: string
  /** Force playback through the local proxy. */
  proxy?: boolean
  tier?: SourceTier
  referrer?: string
  userAgent?: string
}

/** Raw entry generated from the iptv-org catalog. */
export interface CatalogEntry {
  id: string
  name: string
  logo?: string
  categories: string[]
  country: string
  /** Public HLS streams verified during catalog sync. */
  streams?: PublicStream[]
}

/** Entry served to the client, merged with curated official sources. */
export interface Channel extends CatalogEntry {
  sources: PlaybackSource[]
  official: boolean
  available: boolean
}

export interface SourceStatus {
  ok: boolean
  checkedAt: string
  latencyMs?: number
  detail?: string
}

export interface StatusFile {
  updatedAt: string
  results: Record<string, SourceStatus>
}

export interface EpgProgram {
  title: string
  /** ISO timestamp with the start of the programme. */
  start: string
  /** ISO timestamp with the end of the programme. */
  stop: string
  description?: string
  category?: string
  icon?: string
}

export interface EpgFile {
  generatedAt: string
  timezone: string
  /** Programmes keyed by iptv-org channel id (e.g. `ElTrece.ar`). */
  channels: Record<string, EpgProgram[]>
  /** How many programmes each source contributed. */
  sources?: Record<string, number>
}
