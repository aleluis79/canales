# Canales AR

Reproductor web de canales de TV argentina, cine en español latino y música.
Muestra el catálogo de [iptv-org](https://github.com/iptv-org/iptv) con dos niveles
de fuentes:

1. **Oficiales (12):** señales publicadas por el propio canal (HLS o YouTube).
2. **Públicas (205):** streams de iptv-org alojados en dominios/CDN (no en IPs de
   restream), verificados durante la generación del catálogo.

Incluye cuatro packs extra:

- **Cine latino (22):** Pluto TV LatAm, Runtime Español, MyTime México, Popcorn
  Central, Mega Cine TV y Cine Sony.
- **Deportes gratis (6):** Pluto TV Deportes, Claro Sports, FIFA+, beIN SPORTS XTRA
  en Español, Azteca Deportes y Real Madrid TV.
- **Música (26):** Vevo Latino, MTV Flow Latino, Bandamax, HTV, La Kalle, Más
  Música FM, Vevo '80s/'90s/2K/Pop, MTV Classic, Yo! MTV, Clubbing TV y más.
- **Series latino (26):** Pluto TV Series y Novelas (México, Venezuela y otros
  continentes), Series de Acción/Comedia/Crimen/Drama/Sci-Fi, CSI: Miami, NCIS,
  iCarly y más, con audio en español latino.

Las oficiales siempre tienen prioridad; las públicas se usan como respaldo. Los
canales sin ninguna fuente quedan visibles pero deshabilitados. En total, **214 de
273** canales son reproducibles.

También incluye una **guía de programación (EPG)** con lo que se está emitiendo y
lo que viene, en la grilla de canales y en una vista de guía por franjas horarias.
La guía y los canales se exportan en **M3U + XMLTV** para integrarlos con
Jellyfin, Kodi o TiviMate.

## Stack

- **Frontend:** React + TypeScript + Vite + Tailwind CSS
- **Reproductor:** `hls.js` para HLS y el embed oficial de YouTube para señales que
  solo emiten ahí. Si el canal deshabilita el embed, la web usa el HLS proxeado
- **Backend:** Hono sobre Node
  - `/api/channels` — catálogo + fuentes oficiales y públicas
  - `/api/status` — resultado del último health-check
  - `/api/epg` — guía completa (`data/epg.json`)
  - `/api/epg/:channelId` — programación de un canal
  - `/playlist.m3u` — lista IPTV para Jellyfin, TiviMate, Kodi, etc.; incluye
    los vivos oficiales de YouTube
  - `/epg.xml` — guía en formato XMLTV
  - `/live/:channelId/stream.m3u8` — stream HLS estable por canal; también
    resuelve los vivos oficiales de YouTube y los reenvía como HLS
  - `/live/:channelId/stream.m3u8?audio=aac` — variante transcodificada con
    ffmpeg (video copiado, audio AAC) para clientes que no decodifican MP2
  - `/proxy` — proxy de playlists y segmentos HLS (CORS, `Referer`, reescritura de URIs)
- **Datos:** `data/catalog.json` y `data/epg.json`, generados por los scripts de sync

## Uso

```bash
pnpm install
pnpm sync:catalog     # descarga el catálogo y verifica las señales públicas
pnpm sync:catalog --no-check   # solo descarga, sin verificar (más rápido)
pnpm sync:epg         # descarga la guía de programación (mi.tv + XMLTV)
pnpm check:sources    # verifica las 12 fuentes oficiales (opcional)
pnpm dev              # web en http://localhost:5173 + API en :8787
```

La verificación de señales públicas usa la IP desde donde corrés el script. Si
estás fuera de Argentina, algunos canales geobloqueados se van a descartar.

Producción:

```bash
pnpm build
pnpm start            # sirve dist/ y la API en http://localhost:8787
```

Variables de entorno: `PORT` (default `8787`), `PUBLIC_BASE_URL` (URL pública
usada en la M3U/XMLTV), `EPG_URLS` (URLs XMLTV extra separadas por coma),
`EPG_DISABLE_MITV=1` para no usar mi.tv y `YOUTUBE_HLS=0` para no extraer los
vivos de YouTube (en ese caso los canales que sólo tienen YouTube quedan fuera
de la M3U).

Para la transcodificación de audio: `AUDIO_TRANSCODE_IDS` (ids separados por
coma, `*` para todos o `off` para desactivar; default `ElGourmet.ar`),
`TRANSCODE_IDLE_TIMEOUT_SECONDS` (default `60`) y `FFMPEG_PATH` (default
`ffmpeg`). Hace falta tener `ffmpeg` instalado si corrés la app sin Docker; la
imagen de Docker ya lo incluye.

## Guía de programación (EPG)

`pnpm sync:epg` genera `data/epg.json` combinando dos fuentes:

1. **mi.tv** — guía de los canales argentinos de TV abierta y cable (se baja por
   canal y por día desde `https://mi.tv/ar`).
2. **XMLTV** — todas las fuentes que [iptv-org](https://github.com/iptv-org/epg)
   publica para los canales del catálogo (por ejemplo Pluto TV y otras FAST). Se
   descubren desde la API de iptv-org y se pueden sumar fuentes propias:

   ```bash
   EPG_URLS="https://ejemplo.com/guia.xml,https://ejemplo.com/otra.xml.gz" pnpm sync:epg
   ```

El script normaliza los IDs de canal (descarta sufijos como `@SD`), recorta la
guía a una ventana útil (desde 12 h atrás hasta 60 h adelante) y escribe el
archivo con los programas ordenados. Si un canal no tiene datos, la UI muestra
"Sin datos de programación"; el canal se sigue pudiendo reproducir.

Para actualizarla periódicamente:

```cron
0 */6 * * * cd /ruta/a/canales && pnpm sync:epg
```

> Con Docker Compose no hace falta este cron: el servicio `epg` la actualiza
> automáticamente (ver [Docker](#docker)).

La guía se muestra en cada tarjeta de canal ("Ahora" + progreso), en el
reproductor (programa actual y siguiente) y en el botón **Guía** del encabezado,
que abre una grilla de 12 horas con filtros y navegación por franjas.

La misma guía se exporta como XMLTV en `/epg.xml`, y la lista de canales como
M3U en `/playlist.m3u`, para usarla desde Jellyfin, Kodi o TiviMate.

## Transcodificación de audio

Algunos canales usan audio MPEG-1 Layer II (MP2). Los navegadores y Jellyfin en
PC/celular lo decodifican por software, pero muchos Android TV/ExoPlayer no: el
canal se ve pero queda sin sonido. El caso típico es **El Gourmet**
(`iptv.bitred.cl`), que publica H.264 + MP2.

Para esos canales, Canales copia el video y reencodea sólo el audio a AAC con
ffmpeg. La lista por defecto es `ElGourmet.ar` y se cambia con
`AUDIO_TRANSCODE_IDS`:

```bash
AUDIO_TRANSCODE_IDS=ElGourmet.ar,OtroCanal.ar   # lista explícita
AUDIO_TRANSCODE_IDS='*'                         # todos (consume CPU)
AUDIO_TRANSCODE_IDS=off                         # desactivar
```

La M3U agrega `?audio=aac` a los canales de la lista, así Jellyfin/Kodi/TiviMate
piden la variante transcodificada sin configuración extra. También se puede
forzar o desactivar por URL:

```
/live/ElGourmet.ar/stream.m3u8?audio=aac   # transcode
/live/ElGourmet.ar/stream.m3u8?audio=copy  # original
```

La web sigue reproduciendo la fuente original (MP2); la transcodificación se
aplica a la M3U y a cualquier cliente que pida `?audio=aac`.

Para comprobar el resultado:

```bash
ffprobe -v error -select_streams a:0 \
  -show_entries stream=codec_name,channels,sample_rate -of default=nw=1 \
  'http://localhost:8787/live/ElGourmet.ar/stream.m3u8?audio=aac'
# codec_name=aac
# sample_rate=48000
# channels=2
```

El proceso copia el video (`-c:v copy`), pasa el audio a AAC 128 kbps estéreo,
genera segmentos HLS de 4 s y se detiene solo después de
`TRANSCODE_IDLE_TIMEOUT_SECONDS` sin pedidos. Necesita `ffmpeg` en el `PATH`
(la imagen Docker lo instala); con `FFMPEG_PATH` se puede indicar otra ruta.

## Docker

La imagen es multi-stage: compila el frontend con Vite y deja una imagen de
producción con el servidor Hono y los scripts de sync. `dist/` no hace falta
tenerlo en el host.

```bash
docker compose up -d --build          # web + API en http://localhost:8787
docker compose logs -f canales
docker compose down
```

El catálogo, la EPG y el estado se montan desde `./data`, así que los syncs
hechos en un contenedor se ven al instante en el otro.

`docker compose up -d` también levanta el servicio **`epg`**, que genera la guía
al arrancar y la vuelve a sincronizar cada 6 horas. Ese intervalo se cambia con
`EPG_SYNC_INTERVAL_SECONDS` (por defecto `21600`):

```bash
EPG_SYNC_INTERVAL_SECONDS=3600 docker compose up -d
```

Para forzar una actualización puntual (útil al depurar):

```bash
# generar/actualizar la guía
docker compose --profile tools run --rm tools sync:epg

# refrescar catálogo o health-check
docker compose --profile tools run --rm tools sync:catalog --no-check
docker compose --profile tools run --rm tools check:sources
```

Para cambiar el puerto, `PORT=9000 docker compose up -d`. La imagen incluye un
`HEALTHCHECK` contra `/api/health` y el servicio usa `restart: unless-stopped`.

Podés copiar `.env.example` a `.env` para fijar `PORT` y `EPG_URLS` sin exportar
variables en la shell. Compose lee ese archivo automáticamente.

Si desplegás en un servidor, el servicio `epg` de Compose mantiene la guía al
día automáticamente; la web no necesita reiniciarse porque relee
`data/epg.json` cuando cambia. Si corrés la app sin Docker, programá
`pnpm sync:epg` con cron como se explica más arriba.

## Jellyfin / Android TV

Canales exporta una lista M3U y una guía XMLTV que Jellyfin consume con su Live TV
nativo. No hace falta un navegador ni una app extra en la TV: alcanza con la app
de Jellyfin.

1. Dejá Canales corriendo y averiguá la IP LAN del servidor:
   ```bash
   hostname -I
   ```
2. En Jellyfin, entrá como administrador a **Dashboard → Live TV**.
3. En **Tuner Devices**, agregá un **M3U Tuner**:
   ```
   http://192.168.1.50:8787/playlist.m3u
   ```
4. En **TV Guide Data Providers**, agregá un proveedor **XMLTV**:
   ```
   http://192.168.1.50:8787/epg.xml
   ```
5. Guardá, esperá el escaneo y abrí **Map Channels** si algún canal no se mapeó
   solo. Los IDs de la M3U (`tvg-id`) coinciden con los del XMLTV, así que el
   mapeo automático debería cubrir la mayoría.
6. En la Android TV abrí Jellyfin → **Live TV**.

Si agregaste canales, cambiaste la configuración de YouTube o la lista de
`AUDIO_TRANSCODE_IDS`, refrescá el tuner M3U en Jellyfin (o volvé a guardar la
configuración) para que vuelva a leer la lista.

Si un canal se ve pero no tiene sonido en la Android TV, casi siempre es audio
MP2. Los canales de `AUDIO_TRANSCODE_IDS` (por defecto El Gourmet) ya salen en
la M3U con `?audio=aac`, así que Jellyfin recibe AAC. Si usás una M3U propia,
agregá ese parámetro a mano. Como alternativa, en la app de Jellyfin de la TV
podés desmarcar **Transmisión directa de televisión en vivo** y activar
**Preferir FFmpeg para reproducir audio** (Reproducción → Preferencias
avanzadas).

Notas para Docker:

- Usá la IP LAN del host, no `localhost`: dentro del contenedor de Jellyfin,
  `localhost` apunta a Jellyfin mismo.
- Si Jellyfin no puede alcanzar esa IP, agregá en su compose:
  ```yaml
  extra_hosts:
    - "host.docker.internal:host-gateway"
  ```
  y usá `http://host.docker.internal:8787/playlist.m3u` para que Jellyfin
  descargue la lista. En ese caso fijá `PUBLIC_BASE_URL` con la IP LAN para que
  los streams también sean alcanzables por la Android TV en Direct Play:
  ```
  PUBLIC_BASE_URL=http://192.168.1.50:8787
  ```
- Si Canales está detrás de un proxy inverso o usás otro hostname, fijá
  `PUBLIC_BASE_URL` en `.env`:
  ```
  PUBLIC_BASE_URL=https://canales.midominio.com
  ```

Limitaciones:

- La M3U incluye los canales con HLS propio y también los que sólo tienen un
  vivo oficial de YouTube. Para estos últimos, Canales extrae el HLS del vivo y
  lo proxea; Jellyfin no necesita el embed. Sólo funcionan mientras el canal esté
  transmitiendo en vivo.
- La extracción de YouTube depende de la API interna de YouTube. Si cambia, los
  canales de YouTube pueden dejar de verse hasta actualizar el resolver. Con
  `YOUTUBE_HLS=0` se desactiva y esos canales quedan fuera de la M3U.
- La guía cubre los canales con datos en `data/epg.json`. En Jellyfin los demás
  se ven igual, pero sin programación.
- Jellyfin puede transcodificar los HLS. Si el equipo es modesto, probá Direct
  Play y revisá el consumo de CPU.
- Programá `pnpm sync:epg` cada 6 horas y, en Jellyfin, la tarea **Refresh Guide**
  con una frecuencia similar.

## Fuentes oficiales

Están curadas a mano en `shared/official-sources.ts`, indexadas por `tvg-id`:

| Canal | Fuente |
|---|---|
| El Trece | HLS (`livetrx01.vodgc.net`) |
| Telefe | YouTube oficial (señal de Telefe Noticias) |
| TV Pública | YouTube oficial |
| El Nueve | YouTube oficial |
| América TV | YouTube oficial (señal de América Noticias) |
| TN, C5N, Crónica TV, A24, Canal 26 | YouTube oficial |
| Canal de la Ciudad | YouTube oficial |
| LN+ | YouTube oficial |
| CNN en Español | YouTube oficial |
| Infobae | YouTube oficial |
| DW Español | YouTube oficial |
| Canal Rural | YouTube oficial |
| Quiero Música TV | YouTube oficial |

Para agregar un canal, sumá su entrada en `OFFICIAL_SOURCES` y volvé a correr
`pnpm sync:catalog` si hace falta que aparezca en el catálogo.

### Señales públicas

`pnpm sync:catalog` toma los streams de iptv-org, descarta los que apuntan a una IP
pelada (restreams de terceros), prueba hasta 3 por canal y guarda los que responden
una playlist HLS válida. Esos streams se reproducen a través del proxy. Podés
re-verificarlos en cualquier momento volviendo a correr el script.

### Packs extra: cine, deportes, música y series

Los canales extra se declaran en `shared/extra-channels.ts` y se agregan al
catálogo aunque su país de origen no sea Argentina. Son señales FAST gratuitas o
públicas; el sync las verifica igual que al resto.

- `CINE_LATINO_IDS` agrega la categoría `cine-latino`.
- `SPORTS_IDS` usa la categoría `sports` existente ("Deportes").
- `MUSIC_IDS` usa la categoría `music` existente ("Música").
- `SERIES_IDS` usa la categoría `series` existente ("Series"). Como varios canales
  publican una señal por región, el sync prefiere el feed `LatAm` para que el
  audio sea español latino y no portugués o inglés.

Para sumar otro canal, agregá su id de iptv-org al array correspondiente y re-corré
el sync.

**Deportes:** el pack no incluye DSports, TNT Sports ni ESPN Premium, porque son
señales pagas y solo existen restreams no autorizados. Tampoco se agregan esos
restreams.

## Health-check

`pnpm check:sources` valida las playlists HLS y comprueba que cada canal de YouTube
tenga un vivo activo. Escribe `data/status.json`, que la UI usa para mostrar el
estado. Se puede programar con cron:

```cron
*/30 * * * * cd /ruta/a/canales && pnpm check:sources
```

## Limitaciones conocidas

- **Geobloqueo:** muchas señales solo funcionan desde una IP argentina.
- **EPG:** la cobertura depende de las guías públicas; puede haber canales sin
  datos, programas sin descripción o cambios de última hora. Re-corré
  `pnpm sync:epg` para refrescarla.
- **Señales públicas:** pueden caerse con el tiempo; re-corré `pnpm sync:catalog`
  para refrescar la lista. Los canales de cable/plataformas solo tienen restreams
  por IP o DRM, así que quedan deshabilitados.
- **Packs extra:** los canales FAST pueden cambiar de catálogo o geobloquearse; si
  alguno deja de responder, se descarta en el próximo sync.
- **Fútbol premium:** la Liga Profesional y las copas internacionales se ven por
  DSports, TNT Sports y ESPN Premium, que requieren suscripción.
- **DRM:** no se intenta evadir DRM.
- **YouTube:** en la web se usa el embed oficial; si el canal lo deshabilita
  (como Telefe Noticias), se reproduce el HLS extraído y proxeado. En Jellyfin
  también se usa ese HLS, que puede fallar si YouTube cambia su API o si el canal
  no está transmitiendo.
- **Transcodificación de audio:** usa CPU y ffmpeg. Copia el video; si un canal
  usa un codec de video que no entra en MPEG-TS, la variante transcodificada
  falla. ffmpeg se detiene tras `TRANSCODE_IDLE_TIMEOUT_SECONDS` sin pedidos.
- **Proxy:** pensado para uso personal/local. Si lo exponés a internet, agregá
  autenticación y rate limiting.

## Legal

El código es solo un reproductor. No aloja ni redistribuye contenido: enlaza
señales oficiales y streams públicos listados por iptv-org. Las fuentes públicas
pueden ser de terceros; verificá los términos de uso de cada canal antes de hacer
un despliegue público.

La extracción del HLS de YouTube evita su reproductor oficial y puede contravenir
los Términos de Servicio de YouTube. Está pensada para uso personal/local; si vas
a hacer un despliegue público, revisá primero las condiciones de cada plataforma.
