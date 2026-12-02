/**
 * Canales extra que no pertenecen al catálogo AR de iptv-org.
 *
 * - Cine latino: FAST gratuitas en español (Pluto TV LatAm, Runtime, etc.).
 * - Deportes: FAST gratuitas en español (Pluto TV, Claro Sports, FIFA+, etc.).
 *
 * Todos se verifican durante el sync como cualquier señal pública.
 */
export const CINE_LATINO_IDS = [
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

export const SPORTS_IDS = [
  'PlutoTVDeportes.us',
  'ClaroSports.mx',
  'FIFAPlus.uk',
  'beINSPORTSXTRAenEspanol.us',
  'AztecaDeportesNetwork.mx',
  'RealMadridTV.es',
] as const

export const CINE_LATINO_CATEGORY = 'cine-latino'
export const SPORTS_CATEGORY = 'sports'

const cineIds = new Set<string>(CINE_LATINO_IDS)
const extraIds = new Set<string>([...CINE_LATINO_IDS, ...SPORTS_IDS])

export function isExtraChannel(id: string): boolean {
  return extraIds.has(id)
}

/** Category to add on top of the iptv-org ones, or null if none is needed. */
export function extraCategoryFor(id: string): string | null {
  return cineIds.has(id) ? CINE_LATINO_CATEGORY : null
}
