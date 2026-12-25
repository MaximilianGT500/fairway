# Changelog

Alle wichtigen Änderungen an Fairway stehen in dieser Datei. Die Versionsnummern folgen [Semantic Versioning](https://semver.org/lang/de/).

## 1.3.0 (2026-12-25)

Anmelden mit Passkey, zweitem Faktor oder über GitHub und andere, Anfragen live im Diagramm, Werte des Servers, fertige Vorlagen, die echte IP-Adresse hinter Cloudflare und ein Datenschutzmodus.

### Neu

- **Passkeys**: Mit Fingerabdruck, Gesicht oder PIN anmelden. [So geht es](docs/anmeldung.md#passkeys)
- **Zweiter Faktor** mit einer App und acht Ersatzcodes. Ist beides weg, hilft `sudo fairway second <E-Mail>`
- **Anmelden über andere Dienste**: GitHub, Google, Discord und alles mit OpenID Connect, zum Beispiel Authentik oder Keycloak. Hinein kommt nur, wer schon einen Zugang hat
- **Seite „Konto“**: Passkeys, zweiter Faktor, verbundene Dienste und alle Geräte, auf denen du angemeldet bist, zum Abmelden
- **Anfragen live**: Ein Diagramm mit jeder Sekunde der letzten zwei Minuten, unter **Anfragen** und in der Übersicht
- **Seite „Server“**: Prozessor, Arbeitsspeicher, Festplatte, Netz und Temperatur, live und bis zu einer Woche zurück. Wird es eng, steht es in der Übersicht. [Mehr dazu](docs/ueberwachung.md)
- **Messwerte für Prometheus** unter `/metrics`, nur mit Schlüssel und erst, wenn du sie einschaltest
- **WebSockets je Host** erlauben oder sperren und festlegen, wann stille Verbindungen enden. Wie viele offen sind, siehst du beim Host
- **Vorlagen**: 27 fertige, von Nextcloud über Home Assistant bis Solva. Eigene Hosts speicherst du als Vorlage
- **Cloudflare je Host**: Fairway übernimmt die echte IP-Adresse der Besucher, für Anfragen, Sperren, Grenzen, Zugriffslisten und den Dienst dahinter. Auf Wunsch weist es alle ab, die an Cloudflare vorbei kommen. Die Netze von Cloudflare hält es selbst aktuell. [So geht es](docs/installation.md#hinter-cloudflare)
- **Datenschutzmodus**: Anfragen vollständig, zensiert oder gar nicht festhalten, für alle Hosts oder je Host. Zensiert wird schon im Proxy, bevor etwas im Arbeitsspeicher landet. [Mehr dazu](docs/ueberwachung.md#datenschutzmodus)

### Geändert

- Das Passwort änderst du jetzt unter **Konto**, ein Klick auf deinen Namen führt dorthin
- **Anfragen mitschreiben** steht in den Einstellungen jetzt unter **Datenschutz**. Deine Auswahl zieht mit um

### Behoben

- Lief eine Domain über Cloudflare, ohne dass Fairway davon wusste, konnte ein Angreifer eine Adresse von Cloudflare sperren lassen und damit viele andere Besucher aussperren. Solche Adressen sperrt Fairway nicht mehr von selbst
- Hinter Cloudflare oder einem anderen Proxy teilen sich viele Besucher eine Verbindung. Wurde einer davon gesperrt, trennte Fairway sie für alle. Jetzt bekommt nur der Gesperrte eine Absage
- Ein Zertifikat von Let’s Encrypt lässt sich auch erneuern, wenn ein Proxy davor alles auf HTTPS umleitet

### Update

`sudo fairway update` genügt, mit Docker Compose allein `docker compose pull` und `docker compose up -d`. Alle bleiben angemeldet, und deine Hosts verhalten sich wie bisher.

## 1.2.0 (2026-12-25)

Mit `0.0.0.0` als Ziel erreichst du jetzt Dienste, die direkt auf deinem Server laufen.

### Neu

- **`0.0.0.0` als Ziel** steht für den Server, auf dem Fairway läuft, mit und ohne Docker. Das gilt für Hosts, eigene Ziele für Pfade und Streams. Bisher landete die Anfrage bei Fairway selbst, und Besucher sahen eine Fehlerseite
- Antwortet dort niemand, steht der wahrscheinliche Grund beim Host: In Docker erreicht Fairway nur Dienste, die auf allen Adressen lauschen. [Mehr dazu](docs/installation.md#dienste-erreichen)

### Behoben

- Legst du einen Stream an oder änderst du etwas anderes, für das HAProxy neu lädt, geht keine Anfrage mehr verloren. Vorher brach unter Last selten eine ab, wenn sie über eine schon offene Verbindung kam
- Scheitert beim Update der Umzug aus dem alten Docker-Volume, kommt auch die bisherige `compose.yaml` zurück. Vorher konnte Fairway beim nächsten Start mit einem leeren Ordner beginnen

### Update

`sudo fairway update` genügt, mit Docker Compose allein `docker compose pull` und `docker compose up -d`. Hosts mit `0.0.0.0` gehen danach von selbst. Kommst du von 1.0.0, gelten die Schritte bei 1.1.0.

## 1.1.0 (2026-12-25)

Deine Daten liegen jetzt in einem normalen Ordner neben der `compose.yaml` statt in einem Docker-Volume.

### Geändert

- **Ordner statt Volume**: Alles liegt in `data`, mit dem Installationsskript also in `/opt/fairway/data`. Um die Rechte kümmert sich der Container beim Start selbst
- **`X-Powered-By`** nennt in jeder Antwort Fairway, auch auf Fehlerseiten. Was der Dienst dort hineinschreibt, erreicht Besucher nicht mehr

### Update

Mit dem Installationsskript genügt `sudo fairway update`, deine Daten ziehen dabei um. Das alte Volume bleibt liegen, bis du es löschst.

Mit Docker Compose allein nimmst du sie über eine Sicherung mit:

```sh
docker compose exec -T fairway fairway backup >fairway.tar.gz
docker compose down
curl -fsSLO https://raw.githubusercontent.com/MaximilianGT500/fairway/main/compose.yaml
docker compose pull
docker compose run --rm -T fairway fairway restore <fairway.tar.gz
docker compose up -d
```

## 1.0.0 (2026-12-25)

Die erste Version. Fairway schickt Besucher an deine Dienste, holt die Zertifikate und hält Bots und Angriffe draußen. Den Verkehr leitet HAProxy weiter.

### Hosts und Zertifikate

- **Hosts** verbinden Domains mit Diensten, leiten um oder sperren. Platzhalter und eigene Ziele für Pfade gehen auch
- **Zertifikate** von Let’s Encrypt kommen und erneuern sich von selbst, eigene lassen sich hochladen
- **Zugriffslisten** prüfen Netz, Passwort oder beides
- **Streams** leiten ganze TCP-Ports weiter
- Ein **Zwischenspeicher** hält Bilder, Skripte und Stile bereit
- Änderungen an einem Host gelten nach wenigen Millisekunden, ohne Neustart

### Schutz

- **KI-Crawler** lassen sich abweisen, nur die fürs Training oder alle. Dazu gibt es eine passende `robots.txt`
- Eine **Prüfung im Browser** hält Programme auf, für verdächtige Besucher oder für alle, ohne fremde Dienste und ohne Klicken
- **Datensammler** und **bekannte Angriffe** bleiben draußen
- **Suchmaschinen** kommen immer durch, falsche fallen auf
- Wer es immer wieder versucht, wird **gesperrt**. Adressen und Netze sperrst du auch von Hand
- Eine **Grenze** für Anfragen je Besucher, **Sicherheits-Header** und ein **Alarm** für alle Hosts auf einmal

### Fehlerseiten

- Eigene Seiten für Prüfung, Wartung, 403, 404, 429, 500, 502, 503, 504 und mehr, mit Animation, auf Deutsch und Englisch
- Bei 502 und 503 lädt die Seite von selbst neu, sobald der Dienst zurück ist
- Texte, Logo, Farbe und ganzes HTML lassen sich anpassen, mit Vorschau für Computer und Handy
- Die **Wartung** schaltest du je Host ein

### Umzug

- **Import aus dem NginxProxyManager** mit Hosts, Umleitungen, Streams, Zugriffslisten und Zertifikaten, aus einer Datei, über seine Adresse oder mit einem Befehl auf demselben Server
- Vorher zeigt Fairway, was daraus wird. Was es nicht versteht, kommt ausgeschaltet mit

### Betrieb

- **Leistung** zeigt den Verkehr live und misst, was der Server schafft
- **Anfragen** zeigt die jüngsten Besuche und warum jemand abgewiesen wurde, ohne sie auf die Festplatte zu schreiben
- **Zugänge** dürfen verwalten oder nur ansehen, das **Protokoll** hält jede Änderung fest
- Ein **Installationsskript** und der Befehl `fairway` zum Aktualisieren, Sichern, Umziehen und Entsperren
- Eine **Demo**, die ganz im Browser läuft
