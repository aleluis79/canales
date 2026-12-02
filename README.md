# Canales AR

Reproductor web de canales de TV argentina y cine en español latino. Muestra el
catálogo de [iptv-org](https://github.com/iptv-org/iptv) con dos niveles de fuentes:

1. **Oficiales (11):** señales publicadas por el propio canal (HLS o YouTube).
2. **Públicas (152):** streams de iptv-org alojados en dominios/CDN (no en IPs de
   restream), verificados durante la generación del catálogo.

Incluye un pack de **22 canales de cine latino** (Pluto TV LatAm, Runtime Español,
MyTime México, Popcorn Central, Mega Cine TV y Cine Sony) bajo la categoría
"Cine latino".

Las oficiales siempre tienen prioridad; las públicas se usan como respaldo. Los
canales sin ninguna fuente quedan visibles pero deshabilitados. En total, **159 de
215** canales son reproducibles.

## Stack

- **Frontend:** React + TypeScript + Vite + Tailwind CSS
- **Reproductor:** `hls.js` para HLS y el embed oficial de YouTube para señales que
  solo emiten ahí
- **Backend:** Hono sobre Node
  - `/api/channels` — catálogo + fuentes oficiales y públicas
  - `/api/status` — resultado del último health-check
  - `/proxy` — proxy de playlists y segmentos HLS (CORS, `Referer`, reescritura de URIs)
- **Datos:** `data/catalog.json` generado desde la API de iptv-org

## Uso

```bash
pnpm install
pnpm sync:catalog     # descarga el catálogo y verifica las señales públicas
pnpm sync:catalog --no-check   # solo descarga, sin verificar (más rápido)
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

Variables de entorno: `PORT` (default `8787`).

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

### Cine latino

Los canales extra se declaran en `shared/extra-channels.ts` y se agregan al
catálogo aunque su país de origen no sea Argentina. Son señales FAST gratuitas en
español latinoamericano; el sync las verifica igual que al resto y las marca con la
categoría `cine-latino`. Para sumar otro canal de cine, agregá su id de iptv-org a
`EXTRA_CHANNEL_IDS` y re-corré el sync.

## Health-check

`pnpm check:sources` valida las playlists HLS y comprueba que cada canal de YouTube
tenga un vivo activo. Escribe `data/status.json`, que la UI usa para mostrar el
estado. Se puede programar con cron:

```cron
*/30 * * * * cd /ruta/a/canales && pnpm check:sources
```

## Limitaciones conocidas

- **Geobloqueo:** muchas señales solo funcionan desde una IP argentina.
- **Señales públicas:** pueden caerse con el tiempo; re-corré `pnpm sync:catalog`
  para refrescar la lista. Telefe y los canales de cable/plataformas solo tienen
  restreams por IP o DRM, así que quedan deshabilitados.
- **Cine latino:** los canales FAST pueden cambiar de catálogo o geobloquearse;
  si alguno deja de responder, se descarta en el próximo sync.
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
