#!/bin/sh
# Only /tmp can be written to on Vercel, so the prepared data is copied there first.
set -eu
mkdir -p /tmp/gtm
[ -f /tmp/gtm/data/gittimemachine.db ] || cp -R /app/seed/. /tmp/gtm/
GTM_BIND="0.0.0.0:${PORT:-80}" exec gittimemachine
