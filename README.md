# Canales AR

Reproductor web de canales de TV argentina y cine en español latino. Muestra el
catálogo de [iptv-org](https://github.com/iptv-org/iptv) con dos niveles de fuentes:

1. **Oficiales (11):** señales publicadas por el propio canal (HLS o YouTube).
2. **Públicas (159):** streams de iptv-org alojados en dominios/CDN (no en IPs de
   restream), verificados durante la generación del catálogo.

Incluye dos packs extra:

- **Cine latino (22):** Pluto TV LatAm, Runtime Español, MyTime México, Popcorn
  Central, Mega Cine TV y Cine Sony.
- **Deportes gratis (6):** Pluto TV Deportes, Claro Sports, FIFA+, beIN SPORTS XTRA
  en Español, Azteca Deportes y Real Madrid TV.

Las oficiales siempre tienen prioridad; las públicas se usan como respaldo. Los
canales sin ninguna fuente quedan visibles pero deshabilitados. En total, **166 de
221** canales son reproducibles.

También incluye una **guía de programación (EPG)** con lo que se está emitiendo y
lo que viene, en la grilla de canales y en una vista de guía por franjas horarias.

## Stack

- **Frontend:** React + TypeScript + Vite + Tailwind CSS
- **Reproductor:** `hls.js` para HLS y el embed oficial de YouTube para señales que
  solo emiten ahí
- **Backend:** Hono sobre Node
  - `/api/channels` — catálogo + fuentes oficiales y públicas
  - `/api/status` — resultado del último health-check
  - `/api/epg` — guía completa (`data/epg.json`)
  - `/api/epg/:channelId` — programación de un canal
  - `/proxy` — proxy de playlists y segmentos HLS (CORS, `Referer`, reescritura de URIs)
- **Datos:** `data/catalog.json` y `data/epg.json`, generados por los scripts de sync

## Uso

```bash
pnpm install
pnpm sync:catalog     # descarga el catálogo y verifica las señales públicas
pnpm sync:catalog --no-check   # solo descarga, sin verificar (más rápido)
pnpm sync:epg         # descarga la guía de programación (mi.tv + XMLTV)
pnpm check:sources    # verifica las 11 fuentes oficiales (opcional)
pnpm dev              # web en http://localhost:5173 + API en :8787
```

La verificación de señales públicas usa la IP desde donde corrés el script. Si
estás fuera de Argentina, algunos canales geobloqueados se van a descartar.

Producción:

```bash
pnpm build
pnpm start            # sirve dist/ y la API en http://localhost:8787
```

Variables de entorno: `PORT` (default `8787`), `EPG_URLS` (URLs XMLTV extra
separadas por coma) y `EPG_DISABLE_MITV=1` para no usar mi.tv.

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

La guía se muestra en cada tarjeta de canal ("Ahora" + progreso), en el
reproductor (programa actual y siguiente) y en el botón **Guía** del encabezado,
que abre una grilla de 12 horas con filtros y navegación por franjas.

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
hechos en un contenedor se ven al instante en el otro:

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

Si desplegás en un servidor, programá el sync de la EPG con cron del host (igual
que arriba) o con un servicio one-shot a demanda; la web no necesita reiniciarse
porque relee `data/epg.json` cuando cambia.

## Fuentes oficiales

Están curadas a mano en `shared/official-sources.ts`, indexadas por `tvg-id`:

| Canal | Fuente |
|---|---|
| El Trece | HLS (`livetrx01.vodgc.net`) |
| TV Pública | YouTube oficial |
| El Nueve | YouTube oficial |
| América TV | YouTube oficial (señal de América Noticias) |
| TN, C5N, Crónica TV, A24, Canal 26 | YouTube oficial |
| Canal de la Ciudad | YouTube oficial |
| LN+ | YouTube oficial |

Para agregar un canal, sumá su entrada en `OFFICIAL_SOURCES` y volvé a correr
`pnpm sync:catalog` si hace falta que aparezca en el catálogo.

### Señales públicas

`pnpm sync:catalog` toma los streams de iptv-org, descarta los que apuntan a una IP
pelada (restreams de terceros), prueba hasta 3 por canal y guarda los que responden
una playlist HLS válida. Esos streams se reproducen a través del proxy. Podés
re-verificarlos en cualquier momento volviendo a correr el script.

### Packs extra: cine y deportes

Los canales extra se declaran en `shared/extra-channels.ts` y se agregan al
catálogo aunque su país de origen no sea Argentina. Son señales FAST gratuitas en
español; el sync las verifica igual que al resto.

- `CINE_LATINO_IDS` agrega la categoría `cine-latino`.
- `SPORTS_IDS` usa la categoría `sports` existente ("Deportes").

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
  para refrescar la lista. Telefe y los canales de cable/plataformas solo tienen
  restreams por IP o DRM, así que quedan deshabilitados.
- **Packs extra:** los canales FAST pueden cambiar de catálogo o geobloquearse; si
  alguno deja de responder, se descarta en el próximo sync.
- **Fútbol premium:** la Liga Profesional y las copas internacionales se ven por
  DSports, TNT Sports y ESPN Premium, que requieren suscripción.
- **DRM:** no se intenta evadir DRM.
- **YouTube:** si un canal deshabilita el embed, queda el enlace "Abrir en el sitio
  oficial".
- **Proxy:** pensado para uso personal/local. Si lo exponés a internet, agregá
  autenticación y rate limiting.

## Legal

El código es solo un reproductor. No aloja ni redistribuye contenido: enlaza
señales oficiales y streams públicos listados por iptv-org. Las fuentes públicas
pueden ser de terceros; verificá los términos de uso de cada canal antes de hacer
un despliegue público.
