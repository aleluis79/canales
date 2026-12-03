import type { CatalogEntry, PlaybackSource } from './types'

/**
 * Curated official sources.
 *
 * Only streams published by the broadcaster itself are listed here.
 * YouTube entries point to the broadcaster's official live channel and are
 * played through the official embed (`youtube.com/embed/live_stream`).
 *
 * Keys match the iptv-org channel id (`tvg-id` without the quality suffix).
 */
export const OFFICIAL_SOURCES: Record<string, PlaybackSource[]> = {
  'ElTrece.ar': [
    {
      kind: 'hls',
      label: 'Señal oficial · eltrecetv.com.ar',
      url: 'https://livetrx01.vodgc.net/eltrecetv/index.m3u8',
    },
  ],
  'Telefe.ar': [
    {
      kind: 'youtube',
      label: 'YouTube oficial · Telefe Noticias',
      channelId: 'UChxGASjdNEYHhVKpl667Huw',
    },
  ],
  'TelevisionPublica.ar': [
    {
      kind: 'youtube',
      label: 'YouTube oficial · TV Pública',
      channelId: 'UCs231K71Bnu5295_x0MB5Pg',
    },
  ],
  'ElNueve.ar': [
    {
      kind: 'youtube',
      label: 'YouTube oficial · El Nueve',
      channelId: 'UCUT4NmGqjrVpKf2JyiS_bbA',
    },
  ],
  'AmericaTV.ar': [
    {
      kind: 'youtube',
      label: 'YouTube oficial · América Noticias',
      channelId: 'UC6NVDkuzY2exMOVFw4i9oHw',
    },
  ],
  'TN.ar': [
    {
      kind: 'youtube',
      label: 'YouTube oficial · TN',
      channelId: 'UCj6PcyLvpnIRT_2W_mwa9Aw',
    },
  ],
  'C5N.ar': [
    {
      kind: 'youtube',
      label: 'YouTube oficial · C5N',
      channelId: 'UCFgk2Q2mVO1BklRQhSv6p0w',
    },
  ],
  'CronicaTV.ar': [
    {
      kind: 'youtube',
      label: 'YouTube oficial · Crónica TV',
      channelId: 'UCT7KFGv6s2a-rh2Jq8ZdM1g',
    },
  ],
  'A24.ar': [
    {
      kind: 'youtube',
      label: 'YouTube oficial · A24',
      channelId: 'UCR9120YBAqMfntqgRTKmkjQ',
    },
  ],
  'Canal26.ar': [
    {
      kind: 'youtube',
      label: 'YouTube oficial · Canal 26',
      channelId: 'UCrpMfcQNog595v5gAS-oUsQ',
    },
  ],
  'CanaldelaCiudad.ar': [
    {
      kind: 'youtube',
      label: 'YouTube oficial · Canal de la Ciudad',
      channelId: 'UCOV_Vx1baZJY9Tfvgm-UI3w',
    },
  ],
  // Not present in the iptv-org AR catalog, appended by the sync script.
  'LNPlus.ar': [
    {
      kind: 'youtube',
      label: 'YouTube oficial · LN+',
      channelId: 'UCba3hpU7EFBSk817y9qZkiA',
    },
  ],
  'CNNenEspanol.us': [
    {
      kind: 'youtube',
      label: 'YouTube oficial · CNN en Español',
      channelId: 'UC_lEiu6917IJz03TnntWUaQ',
    },
  ],
  'Infobae.ar': [
    {
      kind: 'youtube',
      label: 'YouTube oficial · Infobae',
      channelId: 'UCvsU0EGXN7Su7MfNqcTGNHg',
    },
  ],
  'DWEspanol.de': [
    {
      kind: 'youtube',
      label: 'YouTube oficial · DW Español',
      channelId: 'UCT4Jg8h03dD0iN3Pb5L0PMA',
    },
  ],
  'CanalRural.ar': [
    {
      kind: 'youtube',
      label: 'YouTube oficial · Canal Rural',
      channelId: 'UCPumJ2ayrr-JDsA9JDCUDDQ',
    },
  ],
  'QuieroMusicaenmiIdioma.ar': [
    {
      kind: 'youtube',
      label: 'YouTube oficial · Quiero Música TV',
      channelId: 'UC_-fqnv3Rp8k9VJ06_aDIHg',
    },
  ],
}

/** Nice display names for channels whose iptv-org name lacks accents. */
export const DISPLAY_NAMES: Record<string, string> = {
  'AmericaTV.ar': 'América TV',
  'CanaldelaCiudad.ar': 'Canal de la Ciudad',
  'CronicaTV.ar': 'Crónica TV',
  'TelevisionPublica.ar': 'TV Pública',
  'QuieroMusicaenmiIdioma.ar': 'Quiero Música TV',
  // Cine latino
  'PlutoTVCineAccion.us': 'Pluto TV Cine Acción',
  'PlutoTVCineClasico.us': 'Pluto TV Cine Clásico',
  'PlutoTVCineComedia.us': 'Pluto TV Cine Comedia',
  'PlutoTVCineCrimen.us': 'Pluto TV Cine Crimen',
  'PlutoTVCineDrama.us': 'Pluto TV Cine Drama',
  'PlutoTVCineEstelar.us': 'Pluto TV Cine Estelar',
  'PlutoTVCineFamilia.us': 'Pluto TV Cine Familia',
  'PlutoTVCineInspirador.us': 'Pluto TV Cine Inspirador',
  'PlutoTVCineRomance.us': 'Pluto TV Cine Romance',
  'PlutoTVCineSuspenso.us': 'Pluto TV Cine Suspenso',
  'PlutoTVNuestroCine.us': 'Pluto TV Nuestro Cine',
  'PlutoTVEstrellasdeAccion.us': 'Pluto TV Estrellas de Acción',
  'PlutoTVALaMexicana.us': 'Pluto TV A la Mexicana',
  'CineTerror.us': 'Pluto TV Cine Terror',
  'CineAdrenalina.us': 'Pluto TV Cine Adrenalina',
  'CineAmor.us': 'Pluto TV Cine Amor',
  'CinePremiere.us': 'Pluto TV Cine Premiere',
  'RuntimeEspanol.us': 'Runtime Español',
  'MyTimeMovieNetwork.mx': 'MyTime Cine',
  'PopcornCentral.mx': 'Popcorn Central',
  'MegaCineTV.do': 'Mega Cine TV',
  'CineSony.us': 'Cine Sony',
  // Deportes
  'PlutoTVDeportes.us': 'Pluto TV Deportes',
  'ClaroSports.mx': 'Claro Sports',
  'FIFAPlus.uk': 'FIFA+',
  'beINSPORTSXTRAenEspanol.us': 'beIN SPORTS XTRA en Español',
  'AztecaDeportesNetwork.mx': 'Azteca Deportes',
  'RealMadridTV.es': 'Real Madrid TV',
  // Música
  'VevoLatino.us': 'Vevo Latino',
  'MTVFlowLatino.us': 'MTV Flow Latino',
  'Bandamax.mx': 'Bandamax',
  'HTV.us': 'HTV',
  'LaKalle.co': 'La Kalle',
  'MasMusicaFM.co': 'Más Música FM',
  'RadioRumbaTV.pe': 'Radio Rumba TV',
  'TurboMixRadioTV.pe': 'Turbo Mix Radio TV',
  'FarraPlay.py': 'Farra Play',
  'E40.py': 'E40',
  'VenusMedia.py': 'Venus Media',
  'SoloBailalo.cl': 'Solo Báilalo',
  'Vevo80s.us': "Vevo '80s",
  'Vevo90s.us': "Vevo '90s",
  'Vevo2K.us': 'Vevo 2K',
  'VevoPop.us': 'Vevo Pop',
  'VevoRetroRock.us': 'Vevo Retro Rock',
  'VevoHipHop.us': 'Vevo Hip Hop',
  'MTVClassic.us': 'MTV Classic',
  'MTVBiggestPop.us': 'MTV Biggest Pop',
  'YoMTV.us': 'Yo! MTV',
  'ClubbingTV.us': 'Clubbing TV',
  'SolMusica.es': 'Sol Música',
  'POPWorldTV.es': 'POP World TV',
  'TVOMIX.es': 'TVOMIX',
  'RetromusicaTelevision.cl': 'Retromúsica TV',
  // Series
  'PlutoTVSeriesdeAccion.us': 'Pluto TV Series de Acción',
  'PlutoTVNovelasdeMexico.us': 'Pluto TV Novelas de México',
  'Numeros.us': 'Números',
}

/** Channels that only exist because they have a curated official source. */
export const CUSTOM_CHANNELS: CatalogEntry[] = [
  {
    id: 'LNPlus.ar',
    name: 'LN+',
    logo: 'https://yt3.googleusercontent.com/k9aRM8272xuCmMRcrXKVpoa1lmDIIFFx2OUc6X7l_SoAnfdChpW6v5ypj6xQsp_GaKK5tiWlbw=s900-c-k-c0x00ffffff-no-rj',
    categories: ['news'],
    country: 'AR',
  },
  {
    id: 'CNNenEspanol.us',
    name: 'CNN en Español',
    logo: 'https://yt3.googleusercontent.com/qJilPlEd7fVYRubTX0mCPq1zIi9ackBZX3klGEXycg4juHDFAsV7Xc2D_pY43Jii-vUM-d7Ycw=s900-c-k-c0x00ffffff-no-rj',
    categories: ['news'],
    country: 'US',
  },
  {
    id: 'Infobae.ar',
    name: 'Infobae',
    logo: 'https://yt3.googleusercontent.com/jrtueI09bFVBJSpts6FF3W3OzpcX8jfj9yijiKOB0NUmy2AMOdmxQp8oxr7_EEXANq-MzRxue_sjmsg=s900-c-k-c0x00ffffff-no-rj',
    categories: ['news'],
    country: 'AR',
  },
  {
    id: 'DWEspanol.de',
    name: 'DW Español',
    logo: 'https://yt3.googleusercontent.com/TOHGshxAMW2Meq-N9EWB3T71en-ziaWoiFYWcjrhxQpOW4Wog3HwrAjDZIeCvj1q9VLPt_YsCA=s900-c-k-c0x00ffffff-no-rj',
    categories: ['news'],
    country: 'DE',
  },
]

/** Community category names used by iptv-org (lowercase id -> display name). */
export const CATEGORY_LABELS: Record<string, string> = {
  animation: 'Animación',
  auto: 'Autos',
  business: 'Negocios',
  'cine-latino': 'Cine latino',
  classic: 'Clásicos',
  comedy: 'Comedia',
  cooking: 'Cocina',
  culture: 'Cultura',
  documentary: 'Documentales',
  education: 'Educación',
  entertainment: 'Entretenimiento',
  family: 'Familia',
  general: 'General',
  kids: 'Infantil',
  legislative: 'Legislativo',
  lifestyle: 'Estilo de vida',
  movies: 'Películas',
  music: 'Música',
  news: 'Noticias',
  outdoor: 'Aire libre',
  religious: 'Religioso',
  science: 'Ciencia',
  series: 'Series',
  shop: 'Compras',
  sports: 'Deportes',
  travel: 'Viajes',
  weather: 'Clima',
}

export function categoryLabel(raw: string): string {
  const key = raw.toLowerCase()
  return CATEGORY_LABELS[key] ?? raw.charAt(0).toUpperCase() + raw.slice(1)
}
