#!/bin/sh
stopping=
app=
crashes=0
trap 'stopping=1; [ -n "$app" ] && kill -TERM "$app" 2>/dev/null' TERM INT

while [ -z "$stopping" ]; do
  began=$(date +%s)
  node server/index.ts &
  app=$!
  while kill -0 "$app" 2>/dev/null; do
    wait "$app"
    code=$?
  done
  [ -n "$stopping" ] && exit "$code"
  [ $(($(date +%s) - began)) -ge 60 ] && crashes=0
  crashes=$((crashes + 1))
  [ "$crashes" -ge 5 ] && exit 1
  echo 'Die Oberfläche hat sich beendet und startet neu. Der Proxy läuft weiter.' >&2
  sleep 1
done
