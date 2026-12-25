#!/bin/sh
# Prepares the writable folders, then drops root for good. /repos is never changed.
set -eu
uid="${GTM_UID:-1000}"
gid="${GTM_GID:-1000}"
if [ "$(id -u)" = "0" ]; then
  for d in /data /recovered; do
    # Only touch folders that this user does not own yet. Docker Desktop mounts may refuse chown; that is fine.
    if [ "$(stat -c %u "$d")" != "$uid" ]; then chown -R "$uid:$gid" "$d" 2>/dev/null || true; fi
  done
  exec setpriv --reuid="$uid" --regid="$gid" --clear-groups --no-new-privs "$@"
fi
exec "$@"
