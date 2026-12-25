<div align="center">
  <a href="https://lunoxia-studio.de/fairway/"><img src="docs/bilder/banner.webp" alt="Besucher kommen durch, Bots nicht." width="100%"></a>
  <h1>Fairway</h1>
  <p>Schneller Reverse Proxy mit Schutz vor Bots und einer Oberfläche für alles</p>

[![Prüfung](https://img.shields.io/github/actions/workflow/status/MaximilianGT500/fairway/ci.yml?branch=main&label=Pr%C3%BCfung&style=flat-square&labelColor=000000&color=404040)](https://github.com/MaximilianGT500/fairway/actions/workflows/ci.yml)
[![Version](https://img.shields.io/github/v/release/MaximilianGT500/fairway?label=Version&style=flat-square&labelColor=000000&color=404040)](CHANGELOG.md)
[![Docker-Image](https://img.shields.io/badge/Docker-ghcr.io-404040?style=flat-square&logo=docker&logoColor=white&labelColor=000000)](https://github.com/MaximilianGT500/fairway/pkgs/container/fairway)
[![Lizenz](https://img.shields.io/github/license/MaximilianGT500/fairway?label=Lizenz&style=flat-square&labelColor=000000&color=404040)](LICENSE)

<a href="https://lunoxia-studio.de/fairway/">Website</a> &emsp; <a href="https://lunoxia-studio.de/fairway/demo/">Demo</a> &emsp; <a href="#installation">Installation</a> &emsp; <a href="docs/umzug.md">Umzug&nbsp;vom&nbsp;NginxProxyManager</a> &emsp; <a href="CHANGELOG.md">Changelog</a> &emsp; <a href="README.en.md">English</a>

</div>

Fairway schickt Besucher deiner Domains an die richtigen Dienste in deinem Netz und holt die Zertifikate dafür. Bots, KI-Crawler und Angriffe bleiben draußen, bevor deine Dienste etwas davon merken. Läuft ein Dienst nicht, sehen Besucher eine Seite, die sagt, woran es liegt. Alles stellst du in einer Oberfläche ein, wie du es vom NginxProxyManager kennst, und den kannst du mit einem Befehl übernehmen.

<img src="docs/bilder/uebersicht.webp" alt="Übersicht mit Beispieldaten: Anfragen der letzten 24 Stunden und zwei Hosts, um die sich jemand kümmern muss" width="100%">

## Was Fairway kann

<table>
  <tr>
    <td width="50%"><img src="docs/bilder/schutz.webp" alt="Seite Schutz: abgewiesene Bots und Angriffe der letzten 24 Stunden, darunter gesperrte Adressen"></td>
    <td width="50%"><img src="docs/bilder/pruefung.webp" alt="Prüfseite: Dein Browser wird geprüft"></td>
  </tr>
  <tr>
    <td>Bots, KI-Crawler und Angriffe abweisen, je Host einstellbar</td>
    <td>Verdächtige prüfen, ohne Klicken und ohne fremde Dienste</td>
  </tr>
  <tr>
    <td><img src="docs/bilder/fehlerseiten.webp" alt="Seite Fehlerseiten mit Vorschau der Seite 502"></td>
    <td><img src="docs/bilder/umzug.webp" alt="Vorschau vor dem Umzug vom NginxProxyManager"></td>
  </tr>
  <tr>
    <td>Eigene Fehlerseiten mit Vorschau</td>
    <td>Umzug vom NginxProxyManager, erst ansehen, dann übernehmen</td>
  </tr>
  <tr>
    <td><img src="docs/bilder/anfragen.webp" alt="Seite Anfragen: jede Sekunde der letzten zwei Minuten im Diagramm, darunter die jüngsten Anfragen"></td>
    <td><img src="docs/bilder/server.webp" alt="Seite Server: Prozessor, Arbeitsspeicher, Festplatte und Netz live"></td>
  </tr>
  <tr>
    <td>Anfragen live, vollständig, zensiert oder gar nicht festgehalten</td>
    <td>Werte des Servers, mit Warnungen und für Prometheus</td>
  </tr>
</table>

- **Hosts:** Domains mit Diensten verbinden, umleiten oder sperren, mit Platzhaltern wie `*.example.com` und eigenen Zielen für Pfade. WebSockets, je Host abschaltbar, HTTP/2 und auf Wunsch HTTP/3 laufen von selbst.
- **Zertifikate:** Let’s Encrypt holt und erneuert sie. Eigene lädst du hoch.
- **Schutz:** 118 KI-Crawler und 44 Datensammler, bekannte Angriffe, eine Grenze für Anfragen und eine Prüfung im Browser. Wer es immer wieder versucht, wird gesperrt.
- **Cloudflare:** Je Host einschalten, dann zählt die echte IP-Adresse der Besucher. Auf Wunsch kommt an Cloudflare vorbei niemand hinein.
- **Suchmaschinen:** Google, Bing und vier weitere kommen immer durch. Wer sich nur so nennt, fliegt auf.
- **Fehlerseiten:** 502, 503, Wartung und mehr, auf Deutsch und Englisch, mit deinem Logo und deinen Texten oder ganz mit eigenem HTML.
- **Zugriffslisten:** Nur bestimmte Netze, Personen mit Passwort oder beides.
- **Streams:** Ganze TCP-Ports weiterleiten, zum Beispiel für Datenbanken oder Spiele.
- **Vorlagen:** Nextcloud, Home Assistant, Jellyfin und viele andere mit einem Klick eintragen, eigene speichern.
- **Überwachung:** Anfragen live, Sekunde für Sekunde. Dazu Prozessor, Speicher, Festplatte und Netz mit Warnungen und Messwerten für Prometheus.
- **Datenschutz:** Anfragen vollständig, zensiert oder gar nicht festhalten, für alle oder je Host, und immer nur im Arbeitsspeicher.
- **Leistung:** Auf Knopfdruck messen, was dein Server schafft.
- **Anmeldung:** Passkeys, zweiter Faktor und GitHub, Google, Discord oder dein eigener Dienst mit OpenID Connect.
- **Protokoll und Zugänge:** Sehen, wer was geändert hat, und trennen, wer verwalten und wer nur ansehen darf.

Noch nicht dabei sind Platzhalter-Zertifikate von Let’s Encrypt und Streams über UDP.

## Schnell

Den Verkehr leitet HAProxy weiter, Fairway verwaltet ihn nur. Über HTTPS schafft es je Kern doppelt so viele kleine Anfragen wie nginx mit den Einstellungen des NginxProxyManagers. Eine Änderung am Host gilt nach wenigen Millisekunden, ohne Neustart und ohne dass eine Verbindung abreißt.

| HTTPS, 1 KB, Rechenzeit je Anfrage              |       |
| ----------------------------------------------- | ----: |
| Fairway                                         | 44 µs |
| Fairway mit allem Schutz                        | 78 µs |
| nginx wie im NginxProxyManager, ohne den Schutz | 91 µs |

Gemessen auf einem Kern eines virtuellen Servers. Alle Werte, auch die, bei denen ein von Hand abgestimmtes nginx schneller ist, stehen unter [Leistung](docs/leistung.md).

## Installation

Du brauchst einen Linux-Server und eine Domain, die auf ihn zeigt. Ein Befehl erledigt den Rest:

```sh
curl -fsSL https://raw.githubusercontent.com/MaximilianGT500/fairway/main/install.sh | sudo bash
```

Das Skript prüft deinen Server, richtet Docker ein, falls es fehlt, und startet Fairway. Findet es einen NginxProxyManager, bietet es an, ihn zu übernehmen. Am Ende zeigt es dir die Adresse und einen Einrichtungscode.

### Mit Docker Compose

```sh
curl -fsSLO https://raw.githubusercontent.com/MaximilianGT500/fairway/main/compose.yaml
docker compose up -d
docker compose logs fairway
```

### Nur ansehen

Im Browser geht das ohne Installation, in der [Demo](https://lunoxia-studio.de/fairway/demo/). Dort kannst du auch schon deinen eigenen NginxProxyManager einlesen und ansehen, was daraus würde. Die Datei bleibt in deinem Browser. Auf deinem Rechner startest du Fairway mit erfundenen Hosts und echtem Verkehr:

```sh
docker run --rm -p 8098:8098 ghcr.io/maximiliangt500/fairway node server/index.ts --demo
```

Alle Wege, auch ohne Docker, stehen in der [Anleitung zur Installation](docs/installation.md).

## Anleitungen

| Anleitung                                    | Darin steht                                                                 |
| -------------------------------------------- | --------------------------------------------------------------------------- |
| [Installation](docs/installation.md)         | Skript, Docker Compose, ohne Docker, der erste Host, Cloudflare, IPv6       |
| [Die .env erklärt](docs/env.md)              | Fertige Beispiele, jede Variable, typische Fehler                           |
| [Schutz](docs/schutz.md)                     | Bots, KI-Crawler, die Prüfung im Browser, Sperren und wo der Schutz aufhört |
| [Fehlerseiten](docs/fehlerseiten.md)         | Welche es gibt, wie du sie anpasst, eigenes HTML, Wartung                   |
| [Umzug vom NginxProxyManager](docs/umzug.md) | Auf demselben Server, im Browser, von einem anderen Server und zurück       |
| [Anmeldung](docs/anmeldung.md)               | Passkeys, zweiter Faktor, GitHub, Google, Discord und OpenID Connect        |
| [Überwachung](docs/ueberwachung.md)          | Anfragen live, Datenschutzmodus, Werte des Servers, WebSockets, Prometheus  |
| [Betrieb](docs/betrieb.md)                   | Aktualisieren, sichern, umziehen, Passwort vergessen, ausgesperrt           |
| [Leistung](docs/leistung.md)                 | Alle Messwerte, wie sie entstanden sind und wie du selbst misst             |
| [Entwicklung](docs/entwicklung.md)           | Mitprogrammieren, Tests, Demo, neue Version                                 |

Auf Englisch gibt es sie unter [docs/en](docs/en/installation.md).

## Sicherheit und Daten

Alles bleibt in einer Datei auf deinem Server. Einzelne Besuche speichert Fairway nicht, die jüngsten liegen nur im Arbeitsspeicher. Die Prüfung im Browser und die Fehlerseiten kommen ohne fremde Dienste aus. Mehr dazu, auch wie du eine Lücke vertraulich meldest, steht in der [SECURITY.md](SECURITY.md).

## Mitmachen

Fehler und Ideen sind in den [Issues](https://github.com/MaximilianGT500/fairway/issues) willkommen, Pull Requests auch. Wie es geht, steht in der [CONTRIBUTING.md](CONTRIBUTING.md).

## Lizenz

[MIT](LICENSE). Fairway ist ein eigenständiges Projekt und gehört nicht zu HAProxy, nginx, dem NginxProxyManager, Let’s Encrypt oder Cloudflare.
