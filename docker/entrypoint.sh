#!/bin/sh
set -eu

# The data directory is usually a bind mount owned by the host user, while the
# container runs as root. Create files world-writable so a later host-side
# `pnpm sync:epg` / `pnpm check:sources` can overwrite them without sudo.
umask 000

exec "$@"
