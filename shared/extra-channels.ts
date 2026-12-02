/**
 * Canales de cine en español latinoamericano que no pertenecen al catálogo AR
 * de iptv-org. Son señales FAST gratuitas (Pluto TV LatAm, Samsung TV Plus,
 * Runtime, etc.) verificadas durante el sync.
 */
export const EXTRA_CHANNEL_IDS = [
  // Pluto TV LatAm
  'PlutoTVCineAccion.us',
  'PlutoTVCineClasico.us',
  'PlutoTVCineComedia.us',
  'PlutoTVCineCrimen.us',
  'PlutoTVCineDrama.us',
  'PlutoTVCineEstelar.us',
  'PlutoTVCineFamilia.us',
  'PlutoTVCineInspirador.us',
  'PlutoTVCineRomance.us',
  'PlutoTVCineSuspenso.us',
  'PlutoTVNuestroCine.us',
  'PlutoTVEstrellasdeAccion.us',
  'PlutoTVALaMexicana.us',
  'CineTerror.us',
  'CineAdrenalina.us',
  'CineAmor.us',
  'CinePremiere.us',
  // FAST latinoamericanas
  'RuntimeEspanol.us',
  'MyTimeMovieNetwork.mx',
  'PopcornCentral.mx',
  'MegaCineTV.do',
  'CineSony.us',
] as const

export const EXTRA_CATEGORY = 'cine-latino'

const extraIds = new Set<string>(EXTRA_CHANNEL_IDS)

export function isExtraChannel(id: string): boolean {
  return extraIds.has(id)
}
