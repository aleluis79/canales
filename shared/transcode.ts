/**
 * Canales cuyo HLS trae audio que muchos Android TV / ExoPlayer no pueden
 * decodificar (por ejemplo MPEG-1 Layer II). El servidor lo transcodifica a
 * AAC cuando el canal se pide por `/live/:id/stream.m3u8`.
 *
 * Se puede sobrescribir con `AUDIO_TRANSCODE_IDS` (lista separada por comas,
 * `*` para todos, `off` para desactivar).
 */
export const DEFAULT_AUDIO_TRANSCODE_IDS = ['ElGourmet.ar'] as const
