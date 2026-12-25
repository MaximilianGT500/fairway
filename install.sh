#!/usr/bin/env bash
set -Eeuo pipefail

REPO="MaximilianGT500/fairway"
IMAGE="ghcr.io/maximiliangt500/fairway"
REF="${FAIRWAY_REF:-main}"
RAW="${FAIRWAY_RAW:-https://raw.githubusercontent.com/$REPO/$REF}"
BIN="${FAIRWAY_BIN:-/usr/local/bin/fairway}"
LOG="${FAIRWAY_LOG:-/var/log/fairway-install.log}"
DIR="${FAIRWAY_DIR:-}"
SOURCE=""
DOMAIN=""
PORT=""
BIND=""
HTTP=""
HTTPS=""
NPM=""
TIMEZONE=""
LANGUAGE="de"
LANGUAGE_GIVEN=0
YES=0
MODE="install"
WARNINGS=0

bold=""
dim=""
green=""
yellow=""
red=""
reset=""
if [ -t 1 ]; then
  bold=$'\033[1m'
  dim=$'\033[2m'
  green=$'\033[32m'
  yellow=$'\033[33m'
  red=$'\033[31m'
  reset=$'\033[0m'
fi

guess_language() {
  local locale="${LC_ALL:-${LC_MESSAGES:-${LANG:-}}}"
  case "${locale%%[_.@]*}" in
    "" | C | POSIX | de) LANGUAGE="de" ;;
    *) LANGUAGE="en" ;;
  esac
}

pick() {
  if [ "$LANGUAGE" = "en" ] && [ $# -gt 1 ]; then printf '%s' "$2"; else printf '%s' "$1"; fi
}

log() {
  if [ -w "$LOG" ]; then printf '%s\n' "$@" | sed 's/\x1b\[[0-9;]*m//g' >>"$LOG"; fi
}
say() {
  local text
  text="$(pick "$@")"
  printf '%s\n' "$text"
  log "$text"
}
step() {
  local text
  text="$(pick "$@")"
  printf '\n%s%s%s\n' "$bold" "$text" "$reset"
  log "" "== $text"
}
ok() {
  local text
  text="$(pick "$@")"
  printf '%s✓%s %s\n' "$green" "$reset" "$text"
  log "✓ $text"
}
warn() {
  local text
  text="$(pick "$@")"
  WARNINGS=$((WARNINGS + 1))
  printf '%s!%s %s\n' "$yellow" "$reset" "$text"
  log "! $text"
}
fail() {
  local text
  text="$(pick "$@")"
  printf '%s%s%s %s\n' "$red" "$(pick "Fehler:" "Error:")" "$reset" "$text" >&2
  log "$(pick "Fehler:" "Error:") $text"
  exit 1
}

on_error() {
  local code="$1" line="$2"
  trap - ERR
  printf '\n%s%s%s\n' "$red" "$(pick "Das hat nicht geklappt" "That did not work")" "$reset ($(pick "Zeile" "line") $line, Code $code)." >&2
  if [ -s "$LOG" ]; then
    printf '%s\n' "$(pick "Die letzten Zeilen aus $LOG:" "The last lines of $LOG:")" >&2
    tail -n 15 "$LOG" | sed 's/^/  /' >&2
  fi
  printf '%s https://github.com/%s/issues\n' "$(pick "Kommst du nicht weiter, melde dich unter" "If you get stuck, open an issue at")" "$REPO" >&2
  exit "$code"
}
trap 'on_error $? $LINENO' ERR

usage() {
  if [ "$LANGUAGE" = "en" ]; then
    cat <<TEXT
Install or update Fairway

  curl -fsSL ${RAW}/install.sh | sudo bash
  curl -fsSL ${RAW}/install.sh | sudo bash -s -- [options]

Options:
  --lang <code>      Language of this script and the command fairway: de or en
  --domain <name>    Domain for the interface, for example fairway.example.com
                     Fairway fetches the certificate for it itself
  --http <port>      Port for visitors without HTTPS (default 80)
  --https <port>     Port for visitors with HTTPS (default 443)
  --port <port>      Port of the interface (default 8098)
  --bind <address>   Address the interface listens on (default 127.0.0.1)
  --dir <folder>     Installation folder (default /opt/fairway)
  --update           Update an existing installation
  --check            Only check whether the server is suitable, change nothing
  --yes              Ask nothing, use the defaults
  --help             This help

If the script sits in the source code of Fairway, it builds the image there.
The log is in ${LOG}.
TEXT
  else
    cat <<TEXT
Fairway installieren oder aktualisieren

  curl -fsSL ${RAW}/install.sh | sudo bash
  curl -fsSL ${RAW}/install.sh | sudo bash -s -- [Optionen]

Optionen:
  --lang <kürzel>    Sprache für dieses Skript und den Befehl fairway: de oder en
  --domain <name>    Domain für die Oberfläche, zum Beispiel fairway.example.com
                     Das Zertifikat dafür holt Fairway selbst
  --http <port>      Port für Besucher ohne HTTPS (Standard 80)
  --https <port>     Port für Besucher mit HTTPS (Standard 443)
  --port <port>      Port der Oberfläche (Standard 8098)
  --bind <adresse>   Adresse, an der die Oberfläche lauscht (Standard 127.0.0.1)
  --dir <ordner>     Installationsordner (Standard /opt/fairway)
  --update           Eine bestehende Installation aktualisieren
  --check            Nur prüfen, ob der Server passt, nichts verändern
  --yes              Keine Rückfragen, Standardwerte nehmen
  --help             Diese Hilfe

Liegt das Skript im Quellcode von Fairway, baut es das Image dort selbst.
Das Protokoll steht in ${LOG}.
TEXT
  fi
}

value_of() {
  [ "$2" -ge 2 ] || fail "Nach $1 fehlt ein Wert." "A value is missing after $1."
}

guess_language
while [ $# -gt 0 ]; do
  case "$1" in
    --lang)
      value_of "$1" $#
      case "$2" in
        de | en) LANGUAGE="$2" ;;
        *) fail "Es gibt de und en, aber nicht $2." "There are de and en, but not $2." ;;
      esac
      LANGUAGE_GIVEN=1
      shift
      ;;
    --domain)
      value_of "$1" $#
      DOMAIN="$2"
      shift
      ;;
    --http)
      value_of "$1" $#
      HTTP="$2"
      shift
      ;;
    --https)
      value_of "$1" $#
      HTTPS="$2"
      shift
      ;;
    --port)
      value_of "$1" $#
      PORT="$2"
      shift
      ;;
    --bind)
      value_of "$1" $#
      BIND="$2"
      shift
      ;;
    --dir)
      value_of "$1" $#
      DIR="${2%/}"
      shift
      ;;
    --update) MODE="update" ;;
    --check) MODE="check" ;;
    --yes | -y) YES=1 ;;
    --help | -h)
      usage
      exit 0
      ;;
    *) fail "Die Option $1 gibt es nicht. Alle Optionen zeigt --help." "There is no option $1. All options are listed by --help." ;;
  esac
  shift
done

can_ask() { [ "$YES" -eq 0 ] && { : </dev/tty; } 2>/dev/null; }

ask() {
  local prompt="$1" default="$2" answer=""
  if can_ask; then
    printf '%s%s%s ' "$bold" "$prompt" "$reset" >/dev/tty
    if [ -n "$default" ]; then printf '%s[%s]%s ' "$dim" "$default" "$reset" >/dev/tty; fi
    IFS= read -r answer </dev/tty || answer=""
  fi
  printf '%s' "${answer:-$default}"
}

confirm() {
  case "$(ask "$(pick "$1 (j/n)" "$2 (y/n)")" "$(pick j y)")" in
    j | J | ja | Ja | y | Y | yes | Yes) return 0 ;;
    *) return 1 ;;
  esac
}

progress() {
  if [ -t 1 ]; then printf '\r\033[K%s … %s s' "$1" "$2"; fi
}
progress_end() {
  if [ -t 1 ]; then printf '\r\033[K'; fi
}

task() {
  local label pid seconds=0
  label="$(pick "$1" "$2")"
  shift 2
  log "" "\$ $*"
  "$@" >>"$LOG" 2>&1 &
  pid=$!
  while kill -0 "$pid" 2>/dev/null; do
    progress "$label" "$seconds"
    sleep 1
    seconds=$((seconds + 1))
  done
  progress_end
  if wait "$pid"; then
    ok "$label"
  else
    printf '%s✗%s %s\n' "$red" "$reset" "$label"
    log "✗ $label"
    return 1
  fi
}

compose() { (cd "$DIR" && docker compose "$@"); }

env_get() {
  if [ -f "$DIR/.env" ]; then sed -n "s/^$1=//p" "$DIR/.env" | tail -n 1; fi
}

env_set() {
  local key="$1" value="$2" file="$DIR/.env"
  if grep -q "^${key}=" "$file"; then
    sed -i "s|^${key}=.*|${key}=${value}|" "$file"
  elif grep -q "^# ${key}=" "$file"; then
    sed -i "0,/^# ${key}=.*/s|^# ${key}=.*|${key}=${value}|" "$file"
  else
    printf '%s=%s\n' "$key" "$value" >>"$file"
  fi
}

older() { [ "$1" != "$2" ] && [ "$(printf '%s\n%s\n' "$1" "$2" | sort -V | sed -n 1p)" = "$1" ]; }

existing_dir() {
  local path="$1"
  while [ ! -d "$path" ]; do path="$(dirname "$path")"; done
  printf '%s' "$path"
}

port_busy() {
  if command -v ss >/dev/null 2>&1; then
    ss -ltnH 2>/dev/null | awk -v port="$1" '{ n = split($4, part, ":"); if (part[n] == port) found = 1 } END { exit !found }'
  else
    (exec 3<>"/dev/tcp/127.0.0.1/$1") 2>/dev/null
  fi
}

free_port() {
  local port="$1"
  while port_busy "$port"; do
    port=$((port + 1))
    [ "$port" -lt "$(($1 + 100))" ] || return 1
  done
  printf '%s' "$port"
}

check_port() {
  case "$1" in "" | *[!0-9]*) fail "Der Port muss eine Zahl sein." "The port has to be a number." ;; esac
  if [ "$1" -lt 1 ] || [ "$1" -gt 65535 ]; then fail "Der Port muss zwischen 1 und 65535 liegen." "The port has to be between 1 and 65535."; fi
}

normalize_domain() {
  DOMAIN="${DOMAIN#https://}"
  DOMAIN="${DOMAIN#http://}"
  DOMAIN="${DOMAIN%%/*}"
  DOMAIN="$(printf '%s' "$DOMAIN" | tr '[:upper:]' '[:lower:]')"
  if [ -n "$DOMAIN" ] && ! [[ $DOMAIN =~ ^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$ ]]; then
    fail "Die Domain $DOMAIN ist ungültig. Umlaute trägst du in der Schreibweise xn-- ein." \
      "The domain $DOMAIN is not valid. Enter special characters in the xn-- notation."
  fi
}

find_source() {
  local script="${BASH_SOURCE[0]:-}" dir
  [ -n "$script" ] && [ -f "$script" ] || return 0
  dir="$(cd "$(dirname "$script")" && pwd)"
  if [ -f "$dir/Dockerfile" ] && [ -f "$dir/compose.yaml" ] && [ -d "$dir/server" ]; then SOURCE="$dir"; fi
}

find_npm() {
  local list
  command -v docker >/dev/null 2>&1 || return 0
  mapfile -t list < <(docker ps -q 2>/dev/null || true)
  [ "${#list[@]}" -gt 0 ] || return 0
  NPM="$(docker inspect -f '{{.Name}} {{.Config.Image}}' "${list[@]}" 2>/dev/null | awk 'tolower($2) ~ /nginx-?proxy-?manager/ { sub("^/", "", $1); print $1; exit }' || true)"
}

init_log() {
  mkdir -p "$(dirname "$LOG")"
  touch "$LOG"
  chmod 600 "$LOG"
  log "" "==== $(date '+%Y-%m-%d %H:%M:%S') install.sh ${MODE} ===="
}

choose_language() {
  local answer
  if [ "$LANGUAGE_GIVEN" -eq 1 ] || ! can_ask; then return 0; fi
  answer="$(ask "Sprache / Language (de, en):" "$LANGUAGE")"
  case "$answer" in de | en) LANGUAGE="$answer" ;; esac
}

check_system() {
  step "Server prüfen" "Checking the server"
  [ "$(uname -s)" = "Linux" ] || fail \
    "Dieses Skript läuft nur unter Linux. Für Windows und macOS steht in der Anleitung, wie es mit Docker Desktop geht." \
    "This script only runs on Linux. The guide explains how to use Docker Desktop on Windows and macOS."
  local arch os memory target free
  arch="$(uname -m)"
  case "$arch" in
    x86_64 | amd64 | aarch64 | arm64) ok "Architektur $arch" "Architecture $arch" ;;
    *) fail "Für $arch gibt es kein Image, nur für amd64 und arm64." "There is no image for $arch, only for amd64 and arm64." ;;
  esac
  os="$(sed -n 's/^PRETTY_NAME=//p' /etc/os-release 2>/dev/null | tr -d '"' || true)"
  if [ -n "$os" ]; then ok "System $os"; fi
  memory="$(awk '/MemAvailable/ { printf "%d", $2 / 1024 }' /proc/meminfo 2>/dev/null || echo 0)"
  if [ "${memory:-0}" -lt 300 ]; then
    warn "Nur ${memory:-0} MB Arbeitsspeicher sind frei. Das wird knapp." "Only ${memory:-0} MB of memory are free. That will be tight."
  else
    ok "$memory MB Arbeitsspeicher frei" "$memory MB of memory free"
  fi
  target="$(existing_dir "$DIR")"
  free="$(df -Pm "$target" 2>/dev/null | awk 'NR == 2 { print $4 }' || echo 0)"
  if [ "${free:-0}" -lt 1024 ]; then
    warn "Unter $target sind nur ${free:-0} MB frei. Das reicht vielleicht nicht für das Image." \
      "Only ${free:-0} MB are free under $target. That may not be enough for the image."
  else
    ok "$((free / 1024)) GB Speicherplatz frei" "$((free / 1024)) GB of disk space free"
  fi
}

ensure_docker() {
  if ! command -v docker >/dev/null 2>&1; then
    if [ "$MODE" = "check" ]; then
      warn "Docker fehlt, das Skript würde es über get.docker.com einrichten" "Docker is missing, the script would set it up through get.docker.com"
      return 0
    fi
    say "Docker fehlt auf diesem Server. Das offizielle Skript von get.docker.com richtet es ein." \
      "Docker is missing on this server. The official script from get.docker.com sets it up."
    if [ "$YES" -eq 1 ] || confirm "Docker jetzt installieren?" "Install Docker now?"; then
      task "Docker installieren" "Installing Docker" sh -c 'curl -fsSL https://get.docker.com | sh' ||
        fail "Docker ließ sich nicht installieren. Mehr steht in $LOG." "Docker could not be installed. See $LOG for details."
    else
      fail "Ohne Docker geht es hier nicht weiter. Wie Fairway direkt mit Node.js läuft, steht in der Anleitung." \
        "There is no way on without Docker here. The guide explains how to run Fairway directly with Node.js."
    fi
  fi
  if ! docker info >/dev/null 2>&1; then
    if [ "$MODE" = "check" ]; then
      warn "Docker ist installiert, läuft aber gerade nicht" "Docker is installed but not running right now"
      return 0
    fi
    systemctl enable --now docker >/dev/null 2>&1 || service docker start >/dev/null 2>&1 || true
    sleep 2
    docker info >/dev/null 2>&1 || fail "Docker ist installiert, läuft aber nicht. Prüf es mit: systemctl status docker" \
      "Docker is installed but not running. Check it with: systemctl status docker"
  fi
  local version
  version="$(docker compose version --short 2>/dev/null | sed 's/^v//; s/[-+].*//' || true)"
  [ -n "$version" ] || fail \
    "Docker Compose fehlt. Installiere das Paket docker-compose-plugin, unter Ubuntu heißt es auch docker-compose-v2." \
    "Docker Compose is missing. Install the package docker-compose-plugin, on Ubuntu also called docker-compose-v2."
  if older "$version" "2.24.0"; then
    fail "Docker Compose $version ist zu alt, Fairway braucht mindestens 2.24. Aktualisiere das Paket docker-compose-plugin." \
      "Docker Compose $version is too old, Fairway needs at least 2.24. Update the package docker-compose-plugin."
  fi
  version="$(docker version --format '{{.Server.Version}}' 2>/dev/null || echo '?') $(pick mit with) Compose $version"
  ok "Docker $version"
}

check_registry() {
  [ -z "$SOURCE" ] || return 0
  case "$(curl -sS -o /dev/null -w '%{http_code}' --max-time 15 https://ghcr.io/v2/ 2>/dev/null || true)" in
    200 | 401) ok "Die GitHub Container Registry ist erreichbar" "The GitHub Container Registry is reachable" ;;
    *) warn "ghcr.io ist gerade nicht erreichbar. Ohne Verbindung dorthin lässt sich das Image nicht laden." \
      "ghcr.io is not reachable right now. Without that connection the image cannot be downloaded." ;;
  esac
}

check_dns() {
  [ -n "$DOMAIN" ] && command -v getent >/dev/null 2>&1 || return 0
  local resolved addresses ip
  resolved="$(getent ahosts "$DOMAIN" 2>/dev/null | awk '{ print $1 }' | sort -u | tr '\n' ' ' || true)"
  if [ -z "$resolved" ]; then
    warn "$DOMAIN zeigt noch auf keinen Server. Leg einen A- oder AAAA-Eintrag an, sonst gibt es kein Zertifikat." \
      "$DOMAIN does not point to any server yet. Create an A or AAAA record, otherwise there is no certificate."
    return 0
  fi
  addresses=" $(hostname -I 2>/dev/null || true) "
  for ip in $resolved; do
    case "$addresses" in
      *" $ip "*)
        ok "$DOMAIN zeigt auf diesen Server ($ip)" "$DOMAIN points to this server ($ip)"
        return 0
        ;;
    esac
  done
  warn "$DOMAIN zeigt auf ${resolved% }. Steht der Server hinter NAT oder einer Cloud-Firewall, ist das normal, sonst prüf den DNS-Eintrag." \
    "$DOMAIN points to ${resolved% }. That is normal behind NAT or a cloud firewall, otherwise check the DNS record."
}

choose_door() {
  local busy="" port
  for port in "$HTTP" "$HTTPS"; do
    [ -z "$port" ] || check_port "$port"
  done
  if [ -n "$HTTP$HTTPS" ]; then
    HTTP="${HTTP:-80}"
    HTTPS="${HTTPS:-443}"
    for port in "$HTTP" "$HTTPS"; do
      if port_busy "$port"; then fail "Port $port ist schon belegt." "Port $port is already in use."; fi
    done
    return 0
  fi
  HTTP=80
  HTTPS=443
  for port in 80 443; do
    if port_busy "$port"; then busy="${busy:+$busy $(pick und and) }$port"; fi
  done
  if [ -z "$busy" ]; then
    ok "Port 80 und 443 sind frei" "Ports 80 and 443 are free"
    return 0
  fi
  if ! HTTP="$(free_port 8000)" || ! HTTPS="$(free_port 8443)"; then
    fail "Es ist kein Port frei, auf dem Fairway starten kann." "There is no free port for Fairway to start on."
  fi
  if [ -n "$NPM" ]; then
    ok "$NPM belegt Port $busy. Fairway startet erst daneben auf $HTTP und $HTTPS, danach übernimmst du alles." \
      "$NPM uses port $busy. Fairway starts next to it on $HTTP and $HTTPS first, then you take everything over."
  else
    warn "Port $busy ist schon belegt. Fairway startet auf $HTTP und $HTTPS. Halt den anderen Webserver an und stell dann mit sudo fairway env auf 80 und 443 um." \
      "Port $busy is already in use. Fairway starts on $HTTP and $HTTPS. Stop the other web server and then switch to 80 and 443 with sudo fairway env."
  fi
}

choose_port() {
  local wanted="${PORT:-8098}"
  check_port "$wanted"
  if [ -n "$PORT" ]; then
    if port_busy "$PORT"; then fail "Port $PORT ist schon belegt. Nimm einen anderen mit --port." "Port $PORT is already in use. Choose another one with --port."; fi
    return 0
  fi
  PORT="$(free_port "$wanted")" || fail "Zwischen $wanted und $((wanted + 99)) ist kein Port frei." "There is no free port between $wanted and $((wanted + 99))."
  [ "$PORT" = "$wanted" ] || ok "Die Oberfläche nimmt Port $PORT, weil $wanted belegt ist" "The interface uses port $PORT because $wanted is in use"
}

check_bind() {
  [[ $BIND =~ ^[0-9a-fA-F.:]+$ ]] || fail "Mit --bind gibst du eine IP-Adresse an, zum Beispiel 0.0.0.0." "--bind takes an IP address, for example 0.0.0.0."
}

choose_timezone() {
  TIMEZONE="$(cat /etc/timezone 2>/dev/null || timedatectl show -p Timezone --value 2>/dev/null || true)"
  [[ $TIMEZONE =~ ^[A-Za-z]+(/[A-Za-z0-9_+-]+)*$ ]] || TIMEZONE="Europe/Berlin"
}

settings() {
  step "Einstellungen" "Settings"
  if [ -z "$DOMAIN" ] && can_ask; then
    say "Mit einer Domain erreichst du die Oberfläche von überall über HTTPS. Ohne ist sie nur auf dem Server selbst offen." \
      "With a domain you reach the interface from anywhere over HTTPS. Without one it is only open on the server itself."
    DOMAIN="$(ask "$(pick "Domain, oder leer lassen:" "Domain, or leave empty:")" "")"
  fi
  normalize_domain
  choose_door
  choose_port
  BIND="${BIND:-127.0.0.1}"
  check_bind
  choose_timezone
}

download() {
  curl -fsSL --retry 3 --max-time 60 "$RAW/$1" -o "$2.neu" || fail "$1 ließ sich nicht von GitHub laden." "$1 could not be downloaded from GitHub."
  mv "$2.neu" "$2"
}

keep_own_compose() {
  local file="$DIR/compose.yaml" seen="$DIR/.compose.sha256"
  [ -f "$file" ] && [ -f "$seen" ] || return 0
  if ! (cd "$DIR" && sha256sum --status -c .compose.sha256); then
    cp "$file" "$DIR/compose.yaml.eigene"
    warn "Du hast die compose.yaml geändert. Deine Fassung liegt jetzt in compose.yaml.eigene. Eigene Anpassungen gehören in die compose.override.yaml, die fasst das Skript nicht an." \
      "You changed compose.yaml. Your version is now in compose.yaml.eigene. Your own changes belong in compose.override.yaml, the script does not touch that file."
  fi
}

fetch_files() {
  if [ -n "$SOURCE" ]; then
    install -m 755 "$SOURCE/docker/fairway-host" "$BIN"
  else
    mkdir -p "$DIR"
    keep_own_compose
    download compose.yaml "$DIR/compose.yaml"
    sed -i '/^    build: \.$/d' "$DIR/compose.yaml"
    (cd "$DIR" && sha256sum compose.yaml >.compose.sha256)
    download .env.example "$DIR/.env.example"
    download .env.en.example "$DIR/.env.en.example"
    download install.sh "$DIR/install.sh"
    chmod 755 "$DIR/install.sh"
    download docker/fairway-host "$BIN"
  fi
  sed -i "s|^DIR=.*|DIR=\"\${FAIRWAY_DIR:-$DIR}\"|" "$BIN"
  chmod 755 "$BIN"
}

write_env() {
  if [ ! -f "$DIR/.env" ]; then cp "$DIR/$(pick .env.example .env.en.example)" "$DIR/.env"; fi
  chmod 600 "$DIR/.env"
  env_set TZ "$TIMEZONE"
  env_set HTTP_PORT "$HTTP"
  env_set HTTPS_PORT "$HTTPS"
  env_set FAIRWAY_PORT "$PORT"
  env_set FAIRWAY_BIND "$BIND"
  ok "Einstellungen in $DIR/.env" "Settings in $DIR/.env"
}

get_image() {
  local tag
  if [ -n "$SOURCE" ]; then
    task "Image bauen" "Building the image" compose build fairway ||
      fail "Das Image ließ sich nicht bauen. Mehr steht in $LOG." "The image could not be built. See $LOG for details."
    return 0
  fi
  if ! task "Image von ghcr.io laden" "Downloading the image from ghcr.io" compose pull fairway; then
    tail -n 5 "$LOG" 2>/dev/null | sed 's/^/  /' >&2 || true
    tag="$(env_get FAIRWAY_TAG)"
    if [ -n "$tag" ] && [ "$tag" != "latest" ]; then
      fail "Das Image mit dem Tag $tag ließ sich nicht laden. Prüf FAIRWAY_TAG in $DIR/.env." \
        "The image with the tag $tag could not be downloaded. Check FAIRWAY_TAG in $DIR/.env."
    fi
    fail "Das Image $IMAGE ließ sich nicht laden. Prüf die Verbindung zu ghcr.io und versuch es noch einmal." \
      "The image $IMAGE could not be downloaded. Check the connection to ghcr.io and try again."
  fi
}

container_state() {
  docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$(compose ps -q fairway 2>/dev/null | head -n 1)" 2>/dev/null || pick gestoppt stopped
}

wait_healthy() {
  local state="" seconds
  for seconds in $(seq 0 90); do
    state="$(container_state)"
    case "$state" in
      healthy)
        progress_end
        ok "Fairway antwortet" "Fairway answers"
        return 0
        ;;
      unhealthy | exited | dead) break ;;
    esac
    progress "$(pick "Fairway startet" "Fairway is starting")" "$seconds"
    sleep 1
  done
  progress_end
  compose logs --tail=20 fairway 2>&1 | sed 's/^/  /' || true
  fail "Fairway ist nicht hochgekommen (Zustand: $state). Mehr zeigt: sudo fairway logs" "Fairway did not come up (state: $state). See: sudo fairway logs"
}

open_door() {
  [ -n "$DOMAIN" ] || return 0
  if compose exec -T fairway fairway domain "$DOMAIN" >>"$LOG" 2>&1 </dev/null; then
    ok "Die Oberfläche bekommt die Adresse https://$DOMAIN" "The interface gets the address https://$DOMAIN"
  else
    warn "Die Domain $DOMAIN ließ sich nicht einrichten. Der Grund steht in $LOG, später geht es mit: sudo fairway domain $DOMAIN" \
      "The domain $DOMAIN could not be set up. The reason is in $LOG, try again later with: sudo fairway domain $DOMAIN"
    DOMAIN=""
  fi
}

take_over() {
  [ -n "$NPM" ] || return 0
  step "NginxProxyManager übernehmen" "Taking over the NginxProxyManager"
  if can_ask && confirm "Hosts, Zugriffslisten, Streams und Zertifikate aus $NPM ansehen und übernehmen?" "Look at the hosts, access lists, streams and certificates of $NPM and take them over?"; then
    "$BIN" import </dev/tty || warn "Das hat nicht ganz geklappt. Versuch es noch einmal mit: sudo fairway import" "That did not quite work. Try again with: sudo fairway import"
  else
    say "Das geht jederzeit mit: sudo fairway import" "You can do that at any time with: sudo fairway import"
  fi
}

setup_code() { compose exec -T fairway fairway code 2>/dev/null </dev/null | tr -d '\r' || true; }

running_version() { compose exec -T fairway fairway version 2>/dev/null </dev/null | tr -d '\r' || true; }

report() {
  local code address tunnel="" ip
  code="$(setup_code)"
  ip="$(hostname -I 2>/dev/null | awk '{ print $1 }' || true)"
  if [ "$BIND" = "127.0.0.1" ] || [ "$BIND" = "::1" ]; then
    address="http://127.0.0.1:$PORT"
    tunnel="ssh -L $PORT:127.0.0.1:$PORT ${SUDO_USER:-root}@${ip:-$(pick dein-server your-server)}"
  else
    address="http://${ip:-localhost}:$PORT"
  fi
  step "Fertig" "Done"
  if [ -n "$DOMAIN" ]; then
    say "Sobald das Zertifikat da ist, liegt die Oberfläche unter ${bold}https://$DOMAIN${reset}." \
      "As soon as the certificate is there, the interface is at ${bold}https://$DOMAIN${reset}."
    say ""
  fi
  if [ -n "$tunnel" ]; then
    say "Ohne Domain ist sie nur auf diesem Server selbst offen. Von deinem Rechner aus öffnest du zuerst einen Tunnel:" \
      "Without a domain it is only open on this server itself. From your computer, open a tunnel first:"
    say ""
    say "  $tunnel"
    say ""
  fi
  if [ -n "$code" ]; then
    say "Öffne Fairway im Browser, gib den Code ein und leg deinen Zugang an:" "Open Fairway in the browser, enter the code and create your account:"
    say ""
    say "  Adresse  ${bold}${address}${reset}" "  Address  ${bold}${address}${reset}"
    say "  Code     ${bold}${code}${reset}"
  else
    say "Fairway hat schon einen Zugang. Melde dich an unter ${bold}${address}${reset}" "Fairway already has an account. Sign in at ${bold}${address}${reset}"
  fi
  say ""
  say "Nützliche Befehle:" "Useful commands:"
  say "  sudo fairway status    Zustand, Version und Adresse" "  sudo fairway status    State, version and address"
  say "  sudo fairway import    Einen NginxProxyManager übernehmen" "  sudo fairway import    Take over an NginxProxyManager"
  say "  sudo fairway update    Auf die neueste Version aktualisieren" "  sudo fairway update    Update to the newest version"
  say "  sudo fairway backup    Daten sichern" "  sudo fairway backup    Back up the data"
  say "  sudo fairway help      Alle Befehle" "  sudo fairway help      All commands"
}

prepare_data() {
  local data="$DIR/data" project volume source
  if [ ! -d "$data" ]; then install -d -m 700 -o 1000 -g 1000 "$data"; fi
  if [ -f "$data/fairway.db" ]; then return 0; fi
  project="$(basename "$DIR" | tr '[:upper:]' '[:lower:]' | tr -cd 'a-z0-9_-')"
  volume="$(docker volume ls -q --filter "label=com.docker.compose.project=$project" --filter "label=com.docker.compose.volume=data" | head -n 1)"
  if [ -z "$volume" ]; then return 0; fi
  source="$(docker volume inspect -f '{{.Mountpoint}}' "$volume")"
  if [ ! -f "$source/fairway.db" ]; then return 0; fi
  docker stop fairway >>"$LOG" 2>&1 || true
  if ! cp -p "$source"/fairway.db* "$data/"; then
    rm -f "$data"/fairway.db*
    if [ -f "$DIR/.compose.vorher" ]; then
      mv "$DIR/.compose.vorher" "$DIR/compose.yaml"
      (cd "$DIR" && sha256sum compose.yaml >.compose.sha256)
    fi
    docker start fairway >>"$LOG" 2>&1 || true
    fail "Die Daten ließen sich nicht nach $data kopieren. Im Volume $volume sind sie unverändert." \
      "The data could not be copied to $data. In the volume $volume it is unchanged."
  fi
  chown -R 1000:1000 "$data"
  ok "Deine Daten liegen jetzt in $data" "Your data is now in $data"
  say "Das alte Volume bleibt als Reserve. Läuft alles, löschst du es mit: sudo docker volume rm $volume" \
    "The old volume stays as a reserve. Once everything works, delete it with: sudo docker volume rm $volume"
}

start_containers() {
  compose up -d "$@"
}

install_fairway() {
  check_system
  ensure_docker
  check_registry
  find_npm
  settings
  check_dns
  step "Fairway einrichten" "Setting up Fairway"
  mkdir -p "$DIR"
  fetch_files
  write_env
  env_set FAIRWAY_LANGUAGE "$LANGUAGE"
  get_image
  prepare_data
  task "Container starten" "Starting the container" start_containers ||
    fail "Der Container ließ sich nicht starten. Mehr steht in $LOG." "The container could not be started. See $LOG for details."
  wait_healthy
  open_door
  take_over
  report
}

save_before_update() {
  local dir="$DIR/backups" file
  [ "$(container_state)" = "healthy" ] || return 0
  mkdir -p "$dir"
  chmod 700 "$dir"
  file="$dir/vor-update-$(date +%Y-%m-%d-%H%M%S).tar.gz"
  if (umask 077 && compose exec -T fairway fairway backup >"$file" 2>>"$LOG" </dev/null) && gzip -t "$file" 2>/dev/null; then
    ok "Daten gesichert in $file" "Data backed up to $file"
    find "$dir" -maxdepth 1 -name 'vor-update-*.tar.gz' | sort | head -n -3 | xargs -r rm -f
  else
    rm -f "$file"
    log "Keine Sicherung vor dem Update"
  fi
}

reconfigure() {
  local port
  step "Einstellungen" "Settings"
  normalize_domain
  check_dns
  port="$(env_get FAIRWAY_PORT)"
  if [ -n "$PORT" ] && [ "$PORT" != "${port:-8098}" ]; then choose_port; fi
  PORT="${PORT:-${port:-8098}}"
  BIND="${BIND:-$(env_get FAIRWAY_BIND)}"
  BIND="${BIND:-127.0.0.1}"
  check_bind
  HTTP="${HTTP:-$(env_get HTTP_PORT)}"
  HTTP="${HTTP:-80}"
  HTTPS="${HTTPS:-$(env_get HTTPS_PORT)}"
  HTTPS="${HTTPS:-443}"
  check_port "$HTTP"
  check_port "$HTTPS"
  TIMEZONE="$(env_get TZ)"
  TIMEZONE="${TIMEZONE:-Europe/Berlin}"
  write_env
}

update_fairway() {
  local before after changed=""
  [ -f "$DIR/compose.yaml" ] || fail "In $DIR liegt keine Installation. Ohne --update richtest du Fairway neu ein." \
    "There is no installation in $DIR. Leave out --update to set up Fairway."
  if [ -n "$DOMAIN$PORT$BIND$HTTP$HTTPS" ]; then changed=1; fi
  step "Fairway aktualisieren" "Updating Fairway"
  ensure_docker
  before="$(running_version)"
  save_before_update
  if [ -z "$SOURCE" ]; then cp -p "$DIR/compose.yaml" "$DIR/.compose.vorher"; fi
  fetch_files
  if [ ! -f "$DIR/.env" ]; then
    cp "$DIR/$(pick .env.example .env.en.example)" "$DIR/.env"
    chmod 600 "$DIR/.env"
  fi
  if [ "$LANGUAGE_GIVEN" -eq 1 ]; then env_set FAIRWAY_LANGUAGE "$LANGUAGE"; fi
  if [ -n "$changed" ]; then reconfigure; fi
  get_image
  prepare_data
  rm -f "$DIR/.compose.vorher"
  task "Container neu starten" "Restarting the container" start_containers --remove-orphans ||
    fail "Der Container ließ sich nicht starten. Mehr steht in $LOG." "The container could not be started. See $LOG for details."
  wait_healthy
  docker image prune -f --filter "label=org.opencontainers.image.title=Fairway" >>"$LOG" 2>&1 || true
  after="$(running_version)"
  if [ -n "$before" ] && [ "$before" != "$after" ]; then
    ok "Fairway ist jetzt auf $after, vorher $before" "Fairway is now on $after, before that $before"
  else
    ok "Fairway $after ist aktuell" "Fairway $after is up to date"
  fi
  open_door
  if [ -n "$changed" ]; then report; fi
}

check_only() {
  normalize_domain
  check_system
  ensure_docker
  check_registry
  find_npm
  if installed; then
    ok "In $DIR liegt schon eine Installation, ein erneuter Aufruf aktualisiert sie" "There is already an installation in $DIR, running the script again updates it"
  else
    choose_door
    choose_port
    ok "Port $PORT ist frei" "Port $PORT is free"
  fi
  check_dns
  step "Ergebnis" "Result"
  if [ "$WARNINGS" -eq 0 ]; then
    ok "Der Server passt." "The server is suitable."
  else
    say "Schau dir die Hinweise mit einem ! oben an." "Have a look at the notes marked with ! above."
  fi
}

installed() { [ -f "$DIR/compose.yaml" ] && [ -f "$DIR/.env" ]; }

find_source
DIR="${DIR:-${SOURCE:-/opt/fairway}}"
if [ -f "$DIR/.env" ] && [ "$LANGUAGE_GIVEN" -eq 0 ] && [ "$(env_get FAIRWAY_LANGUAGE)" != "" ]; then LANGUAGE="$(env_get FAIRWAY_LANGUAGE)"; fi
[[ $DIR =~ ^/[A-Za-z0-9._/-]+$ ]] || fail \
  "Der Installationsordner muss ein absoluter Pfad ohne Leerzeichen und Sonderzeichen sein, zum Beispiel /opt/fairway." \
  "The installation folder has to be an absolute path without spaces or special characters, for example /opt/fairway."
if [ -n "$SOURCE" ] && [ "$DIR" != "$SOURCE" ]; then SOURCE=""; fi

[ "$(id -u)" -eq 0 ] || fail "Starte das Skript mit sudo, es richtet Docker, den Ordner $DIR und den Befehl fairway ein." \
  "Run the script with sudo, it sets up Docker, the folder $DIR and the command fairway."
command -v curl >/dev/null 2>&1 || fail "curl fehlt. Installiere es zuerst, zum Beispiel mit: apt install curl" \
  "curl is missing. Install it first, for example with: apt install curl"
init_log
if [ "$MODE" = "install" ] && ! installed; then choose_language; fi

say "${bold}Fairway${reset}, Reverse Proxy mit Schutz und Oberfläche" "${bold}Fairway${reset}, reverse proxy with protection and an interface"
say "${dim}Ordner $DIR, Protokoll $LOG${reset}" "${dim}Folder $DIR, log $LOG${reset}"

case "$MODE" in
  check) check_only ;;
  update) update_fairway ;;
  *)
    if installed; then
      say "In $DIR gibt es schon eine Installation. Sie wird aktualisiert, deine Daten bleiben." \
        "There is already an installation in $DIR. It will be updated, your data stays."
      update_fairway
    else
      install_fairway
    fi
    ;;
esac
