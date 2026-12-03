#!/bin/sh
set -eu

# Keeps data/epg.json fresh while running with docker compose. The interval is
# configurable through EPG_SYNC_INTERVAL_SECONDS (default: 6 hours).
interval="${EPG_SYNC_INTERVAL_SECONDS:-21600}"

case "$interval" in
  '' | *[!0-9]* | 0) interval=21600 ;;
esac

echo "[epg] actualizando la guía cada ${interval}s"

while true; do
  echo "[epg] $(date -u +%FT%TZ) iniciando sync:epg"
  if pnpm sync:epg; then
    echo "[epg] $(date -u +%FT%TZ) guía actualizada"
  else
    echo "[epg] $(date -u +%FT%TZ) el sync falló; se reintenta en ${interval}s" >&2
  fi
  sleep "$interval"
done
