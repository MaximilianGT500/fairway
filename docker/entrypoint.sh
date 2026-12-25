#!/bin/sh
if [ "$(id -u)" -eq 0 ]; then
  find "${DATA_DIR:-/data}" ! -user node -exec chown -h node:node {} + 2>/dev/null
  export HOME=/home/node
  exec setpriv --reuid=node --regid=node --init-groups --inh-caps=-all --no-new-privs "$@"
fi
exec "$@"
