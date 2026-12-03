import type { Channel, EpgFile, StatusFile } from './types'

export interface ChannelsResponse {
  generatedAt: string
  source: string
  total: number
  available: number
  official: number
  channels: Channel[]
}

export async function fetchChannels(): Promise<ChannelsResponse> {
  const res = await fetch('/api/channels')
  if (!res.ok) throw new Error(`No se pudo cargar el catálogo (HTTP ${res.status})`)
  return (await res.json()) as ChannelsResponse
}

export async function fetchStatus(): Promise<StatusFile | null> {
  try {
    const res = await fetch('/api/status')
    if (!res.ok) return null
    return (await res.json()) as StatusFile
  } catch {
    return null
  }
}

export async function fetchEpg(): Promise<EpgFile | null> {
  try {
    const res = await fetch('/api/epg')
    if (!res.ok) return null
    return (await res.json()) as EpgFile
  } catch {
    return null
  }
}

export interface YouTubeLiveResponse {
  channelId: string
  videoId: string
  embedUrl: string
  playableInEmbed: boolean
}

export async function fetchYouTubeLive(
  channelId: string,
): Promise<YouTubeLiveResponse | null> {
  try {
    const res = await fetch(`/api/youtube/${encodeURIComponent(channelId)}`)
    if (!res.ok) return null
    return (await res.json()) as YouTubeLiveResponse
  } catch {
    return null
  }
}
