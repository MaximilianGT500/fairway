# Die `.env` erklärt

Die `.env` ist eine kleine Textdatei, die neben der `compose.yaml` liegt. Darin steht nur, was Fairway schon beim Start wissen muss, vor allem die Ports. Hosts, Zertifikate, Schutz und alles andere stellst du im Browser ein.

- [Brauche ich die überhaupt?](#brauche-ich-die-überhaupt)
- [So änderst du sie](#so-änderst-du-sie)
- [Fertige Beispiele](#fertige-beispiele)
- [Alle Variablen](#alle-variablen)
- [Typische Fehler](#typische-fehler)
- [Ohne Docker](#ohne-docker)

## Brauche ich die überhaupt?

- **Du hast das Installationsskript benutzt:** Dann gibt es sie schon, fertig ausgefüllt unter `/opt/fairway/.env`. Du musst nichts tun.
- **Port 80, 443 und 8098 sind frei:** Dann läuft Fairway auch ohne diese Datei.
- **Du willst andere Ports, eine feste Version oder eine andere Zeitzone:** Dann brauchst du ein paar Zeilen.

## So änderst du sie

Mit dem Installationsskript ist es ein Befehl. Er öffnet die Datei, prüft sie nach dem Speichern und startet Fairway mit den neuen Werten:

```sh
sudo fairway env
```

Von Hand sind es drei Schritte:

```sh
cp .env.example .env
nano .env
docker compose up -d
```

`docker compose restart` reicht nicht. Der Befehl startet Fairway neu, liest die `.env` aber nicht noch einmal ein.

Die Vorlage [`.env.example`](../.env.example) erklärt jede Zeile direkt an Ort und Stelle, auf Englisch gibt es sie als [`.env.en.example`](../.env.en.example).

## Fertige Beispiele

### Neben einem anderen Proxy ausprobieren

Fairway läuft auf eigenen Ports, der bisherige Proxy bleibt, wie er ist. Zertifikate von Let’s Encrypt kommen so noch keine, dafür muss Port 80 erreichbar sein.

```ini
HTTP_PORT=8000
HTTPS_PORT=8443
```

### Oberfläche im Heimnetz öffnen

Danach erreichst du sie von jedem Gerät im Netz unter `http://IP-des-Servers:8098`. Mach das nicht auf einem Server im Internet, denn ohne HTTPS geht dein Passwort lesbar durchs Netz.

```ini
FAIRWAY_BIND=0.0.0.0
```

### Bei einer Version bleiben

`1` nimmt alle Fehlerkorrekturen und neuen Funktionen der Version 1 mit, `1.0.0` ändert sich nie.

```ini
FAIRWAY_TAG=1
```

### Eigene Zertifizierungsstelle im Firmennetz

Jede Stelle, die ACME mit der Prüfung über HTTP spricht, geht, zum Beispiel step-ca.

```ini
ACME_DIRECTORY=https://ca.example.com/acme/acme/directory
```

## Alle Variablen

| Variable           | Standard        | Bedeutung                                                                        |
| ------------------ | --------------- | -------------------------------------------------------------------------------- |
| `HTTP_PORT`        | `80`            | Port für Besucher ohne HTTPS, darüber prüft auch Let’s Encrypt                   |
| `HTTPS_PORT`       | `443`           | Port für Besucher mit HTTPS und HTTP/3                                           |
| `FAIRWAY_PORT`     | `8098`          | Port der Oberfläche auf deinem Server                                            |
| `FAIRWAY_BIND`     | `127.0.0.1`     | Wer die Oberfläche erreicht: nur der Server selbst oder mit `0.0.0.0` alle       |
| `FAIRWAY_LANGUAGE` | `de`            | Sprache der Befehle auf dem Server, `de` oder `en`. Die Oberfläche ist deutsch   |
| `FAIRWAY_TAG`      | `latest`        | Welche Version des Images läuft                                                  |
| `TZ`               | `Europe/Berlin` | Zeitzone für das Protokoll                                                       |
| `ACME_DIRECTORY`   | Let’s Encrypt   | Eine andere Zertifizierungsstelle                                                |
| `COMPOSE_FILE`     | `compose.yaml`  | Welche Compose-Dateien gelten. Der [Umzug](umzug.md) trägt hier seine eigene ein |

## Typische Fehler

- **Leerzeichen um das Gleichheitszeichen:** `HTTP_PORT = 80` geht nicht, richtig ist `HTTP_PORT=80`.
- **Nur `restart` ausgeführt:** Die neuen Werte gelten erst nach `docker compose up -d`.
- **Port 443 geändert und Links gehen ins Leere:** Browser öffnen `https://` immer auf Port 443. Ein anderer Port hilft nur, solange dein Router oder ein anderer Proxy ihn umleitet.

## Ohne Docker

Startest du Fairway mit `npm start`, liest es die `.env` im selben Ordner. Dann gelten statt `FAIRWAY_PORT` und `FAIRWAY_BIND` diese Werte:

| Variable      | Standard    | Bedeutung                                                                          |
| ------------- | ----------- | ---------------------------------------------------------------------------------- |
| `HOST`        | `127.0.0.1` | Adresse, an der die Oberfläche lauscht                                             |
| `PORT`        | `8098`      | Port der Oberfläche                                                                |
| `HTTP_PORT`   | `8000`      | Port für Besucher ohne HTTPS                                                       |
| `HTTPS_PORT`  | `8443`      | Port für Besucher mit HTTPS                                                        |
| `DATA_DIR`    | `data`      | Ordner für Datenbank, Zertifikate und die Einstellungen von HAProxy                |
| `HAPROXY_BIN` | `haproxy`   | Pfad zum Programm, wenn es nicht einfach `haproxy` heißt                           |
| `KEEP_PROXY`  |             | Mit `1` läuft HAProxy weiter, wenn du Fairway beendest, und wird danach übernommen |
