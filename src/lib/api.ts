import type { Channel, StatusFile } from './types'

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
