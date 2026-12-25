# Entwicklung

- [Loslegen](#loslegen)
- [Befehle](#befehle)
- [Aufbau](#aufbau)
- [So kommt eine Änderung in den Proxy](#so-kommt-eine-änderung-in-den-proxy)
- [Tests](#tests)
- [Demo für den Browser](#demo-für-den-browser)
- [Neue Version veröffentlichen](#neue-version-veröffentlichen)
- [Das Repository einrichten](#das-repository-einrichten)

## Loslegen

Du brauchst Node.js ab 24.24 und HAProxy ab 3.4.

```sh
git clone https://github.com/MaximilianGT500/fairway.git
cd fairway
npm ci
npm run dev -- --demo
```

Danach läuft die Oberfläche unter `http://localhost:5173` mit erfundenen Hosts und echtem Verkehr und lädt bei jeder Änderung neu. Anmelden kannst du dich mit `emi@example.com` und `demo-passwort`. Ohne `--demo` startet eine leere Installation im Ordner `data`.

Liegt HAProxy nicht im Suchpfad, setzt du `HAPROXY_BIN`.

## Befehle

| Befehl                  | Wirkung                                                      |
| ----------------------- | ------------------------------------------------------------ |
| `npm run dev`           | Server und Oberfläche mit Neuladen, Oberfläche auf Port 5173 |
| `npm run dev -- --demo` | Dasselbe mit Demo-Daten                                      |
| `npm run build`         | Oberfläche nach `dist` bauen                                 |
| `npm start`             | Server starten, liefert die gebaute Oberfläche aus           |
| `npm run demo`          | Server mit Demo-Daten starten                                |
| `npm run demo:build`    | [Demo für den Browser](#demo-für-den-browser) bauen          |
| `npm run cli -- help`   | Kommandozeile für Zugänge, Sicherung und Sperren             |
| `npm test`              | Tests                                                        |
| `npm run check`         | Typen prüfen                                                 |
| `npm run format`        | Code formatieren                                             |
| `npm run leistung`      | [Vergleich mit nginx](leistung.md#selbst-messen) messen      |

## Aufbau

```
server/     Node-Server: Schnittstelle, Datenbank, Zertifikate
  proxy/      Einstellungen für HAProxy, Regeln für den Schutz, Fehlerseiten
  shield/     Listen der Bots, Sperren, echte und falsche Suchmaschinen
  import/     Umzug vom NginxProxyManager
  login/      Passkeys, zweiter Faktor und Anmelden über andere Dienste
shared/     Typen für Server und Oberfläche
web/        Oberfläche mit React und Tailwind CSS
demo/       Demo, die ganz im Browser läuft
docker/     Start im Container und der Befehl „fairway“
leistung/   Vergleich mit nginx und HAProxy ohne Fairway
docs/       Anleitungen
test/       Tests mit einem echten HAProxy
```

Der Server läuft direkt aus den TypeScript-Dateien, Node.js entfernt die Typen beim Laden. Einen Build braucht nur die Oberfläche. Daten liegen in SQLite über das eingebaute `node:sqlite`.

## So kommt eine Änderung in den Proxy

1. Eine Anfrage an die Schnittstelle ändert die Datenbank, und zwar immer über `control.change`. Klappt der Rest nicht, macht es die Änderung rückgängig.
2. `planFor` in `server/proxy/plan.ts` baut aus der Datenbank die Einstellungen für HAProxy und die Karten für Hosts, Zugriff und Schutz.
3. `Engine.apply` vergleicht sie mit dem, was läuft. Fast alles geht über den Socket von HAProxy in den laufenden Betrieb. Nur wenn sich die Grundeinstellungen ändern, zum Beispiel bei einem neuen Stream, lädt HAProxy neu. Offene Verbindungen laufen dabei weiter.

Welche Regeln ein Host nutzt, steht in kurzen Zeichen neben ihm in der Karte. Regeln, die kein Host braucht, landen gar nicht erst in den Einstellungen.

## Tests

`npm test` läuft ohne Netz. Die meisten Tests starten einen echten HAProxy und schicken echte Anfragen. Fehlt HAProxy 3.4, werden sie übersprungen, auf GitHub laufen sie immer mit. Let’s Encrypt und der NginxProxyManager sind für die Tests nachgebaut.

Änderst du `install.sh` oder etwas in `docker/`, prüf es mit `shellcheck install.sh docker/*`.

## Demo für den Browser

```sh
npm run demo:build
```

In der Demo läuft der echte Server von Fairway im Browser, mit SQLite als WebAssembly. Nur HAProxy fehlt dort. An seiner Stelle erfindet `demo/src/shims/engine.ts` Verkehr, der auf deine Einstellungen reagiert. Alles, was jemand ändert oder einliest, bleibt in seinem Browser und ist nach dem Neuladen weg.

Das Ergebnis liegt in `demo/dist`. Es besteht nur aus Dateien und läuft auf jedem Webserver. Im Repository der Website gehört der Inhalt nach `public/fairway/demo`. Kopier ihn nach einer neuen Version dorthin, dazu die Anleitungen aus `docs` nach `projekte/fairway/doku` und die `CHANGELOG.md` nach `projekte/fairway`.

## Neue Version veröffentlichen

1. Setz die Version mit `npm version 1.1.0 --no-git-tag-version`.
2. Schreib den Eintrag oben in den [Changelog](../CHANGELOG.md), mit der Überschrift `## 1.1.0 (JJJJ-MM-TT)`.
3. Bring beides auf `main`.

Den Rest erledigt GitHub. Der Workflow **Docker-Image** lässt die Tests im Container laufen, baut das Image für `amd64` und `arm64`, startet es zur Probe und legt es als `latest`, `1.1.0`, `1.1` und `1` in die Registry. Danach entsteht das Release mit dem Text aus dem Changelog. Ohne neue Versionsnummer bekommt nur `latest` den neuen Stand.

## Das Repository einrichten

Diese Schritte sind nur einmal nötig. Den ersten brauchst du nur, wenn dein Repository anders heißt.

1. Ersetz `MaximilianGT500/fairway` und `ghcr.io/maximiliangt500/fairway` im ganzen Projekt durch deinen Namen. Docker erlaubt im Namen des Images nur Kleinbuchstaben.
2. Lad das Projekt auf GitHub hoch. Der erste Lauf von **Docker-Image** legt das Paket und das erste Release an.
3. Öffne auf der Seite des Pakets die Einstellungen und prüf, ob es öffentlich ist. Sonst kann es niemand ohne Anmeldung laden.
4. Schalte unter **Settings › Security** die Meldung von Sicherheitslücken ein.
5. Lad unter **Settings › General** bei **Social preview** das Bild `docs/bilder/social-preview.png` hoch. Es erscheint, wenn jemand den Link teilt.
6. Trag auf der Startseite des Repositorys unter **About** Beschreibung, Website und Themen ein, zum Beispiel `reverse-proxy`, `haproxy`, `letsencrypt`, `bot-protection`, `nginx-proxy-manager` und `self-hosted`.
