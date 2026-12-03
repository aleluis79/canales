/**
 * Canales extra que no pertenecen al catálogo AR de iptv-org.
 *
 * - Cine latino: FAST gratuitas en español (Pluto TV LatAm, Runtime, etc.).
 * - Deportes: FAST gratuitas en español (Pluto TV, Claro Sports, FIFA+, etc.).
 * - Música: señales latinas e internacionales de música (Vevo, MTV, HTV, etc.).
 * - Series: series y telenovelas dobladas al español latino (Pluto TV LatAm, etc.).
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

export const MUSIC_IDS = [
  // Latino / español
  'VevoLatino.us',
  'MTVFlowLatino.us',
  'Bandamax.mx',
  'HTV.us',
  'LaKalle.co',
  'MasMusicaFM.co',
  'RadioRumbaTV.pe',
  'TurboMixRadioTV.pe',
  'FarraPlay.py',
  'E40.py',
  'VenusMedia.py',
  'SoloBailalo.cl',
  // Pop, retro e internacional
  'Vevo80s.us',
  'Vevo90s.us',
  'Vevo2K.us',
  'VevoPop.us',
  'VevoRetroRock.us',
  'VevoHipHop.us',
  'MTVClassic.us',
  'MTVBiggestPop.us',
  'YoMTV.us',
  'ClubbingTV.us',
  'SolMusica.es',
  'POPWorldTV.es',
  'TVOMIX.es',
  'RetromusicaTelevision.cl',
] as const

export const SERIES_IDS = [
  // Pluto TV LatAm
  'PlutoTVSeries.us',
  'PlutoTVSeriesLatinas.us',
  'PlutoTVNovelas.us',
  'PlutoTVNovelasdeMexico.us',
  'PlutoTVNovelasdeVenezuela.us',
  'PlutoTVNovelasdeOtrosContinentes.us',
  'PlutoTVSeriesdeAccion.us',
  'PlutoTVSeriesdeComedia.us',
  'PlutoTVSeriesdeCrimen.us',
  'PlutoTVSeriesdeDrama.us',
  'PlutoTVSeriesdeSciFi.us',
  'PlutoTVSeriesdeOtrosContinentes.us',
  'PlutoTVDramasCoreanos.us',
  'PlutoTVDramasCoreanosTeen.us',
  'PlutoTVAventura.us',
  'PlutoTVSciFi.us',
  // Series y realities doblados al español latino
  'AcapulcoShore.us',
  'CSIMiami.us',
  'iCarly.us',
  'KenanKel.us',
  'NCIS.us',
  'StarTrek.us',
  'Investiga.us',
  'TheNewDetectives.us',
  'Numeros.us',
  'MTVTeenMom.us',
] as const

export const CINE_LATINO_CATEGORY = 'cine-latino'
export const SPORTS_CATEGORY = 'sports'
export const MUSIC_CATEGORY = 'music'
export const SERIES_CATEGORY = 'series'

const cineIds = new Set<string>(CINE_LATINO_IDS)
const musicIds = new Set<string>(MUSIC_IDS)
const seriesIds = new Set<string>(SERIES_IDS)
const extraIds = new Set<string>([
  ...CINE_LATINO_IDS,
  ...SPORTS_IDS,
  ...MUSIC_IDS,
  ...SERIES_IDS,
])

export function isExtraChannel(id: string): boolean {
  return extraIds.has(id)
}

/** Category to add on top of the iptv-org ones, or null if none is needed. */
export function extraCategoryFor(id: string): string | null {
  if (seriesIds.has(id)) return SERIES_CATEGORY
  if (musicIds.has(id)) return MUSIC_CATEGORY
  return cineIds.has(id) ? CINE_LATINO_CATEGORY : null
}

/**
 * iptv-org feed to prefer when a channel publishes several language feeds.
 * The series pack is curated for Latin American Spanish, so we avoid the
 * Brazilian, US or Canadian feeds that share the same channel id.
 */
export function preferredFeedFor(id: string): string | undefined {
  return seriesIds.has(id) ? 'LatAm' : undefined
}
