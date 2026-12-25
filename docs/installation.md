# Installation

Fairway läuft als ein Container auf deinem Server. Danach nimmt es Besucher auf Port 80 und 443 an, schickt sie an deine Dienste und kümmert sich um die Zertifikate.

- [Das brauchst du](#das-brauchst-du)
- [Mit dem Installationsskript](#mit-dem-installationsskript)
- [Mit Docker Compose](#mit-docker-compose)
- [Aus dem Quellcode](#aus-dem-quellcode)
- [Ohne Docker](#ohne-docker)
- [Nur ansehen](#nur-ansehen)
- [Der erste Start](#der-erste-start)
- [Dienste erreichen](#dienste-erreichen)
- [Oberfläche über eine eigene Domain](#oberfläche-über-eine-eigene-domain)
- [Streams](#streams)
- [HTTP/3](#http3)
- [IPv6](#ipv6)
- [Hinter Cloudflare](#hinter-cloudflare)
- [Hinter einem anderen Proxy](#hinter-einem-anderen-proxy)
- [Wenn etwas nicht klappt](#wenn-etwas-nicht-klappt)

## Das brauchst du

| Was             | Wie viel                                                                                                          |
| --------------- | ----------------------------------------------------------------------------------------------------------------- |
| Server          | Linux auf `amd64` oder `arm64`                                                                                    |
| Arbeitsspeicher | Etwa 250 MB                                                                                                       |
| Docker          | Compose 2.24 oder neuer. Fehlt Docker, richtet das Skript es ein.                                                 |
| Ports           | 80 und 443, frei und aus dem Internet erreichbar. Läuft dort noch ein NginxProxyManager, [zieht er um](umzug.md). |
| Domain          | Mindestens eine, deren DNS-Eintrag auf den Server zeigt                                                           |

## Mit dem Installationsskript

```sh
curl -fsSL https://raw.githubusercontent.com/MaximilianGT500/fairway/main/install.sh | sudo bash
```

Das macht das Skript:

1. Es prüft Architektur, Arbeitsspeicher, Speicherplatz und Docker. Fehlt Docker, fragt es, ob es das offizielle Skript von get.docker.com ausführen soll.
2. Es fragt nach einer Domain für die Oberfläche. Ohne Domain erreichst du sie nur auf dem Server selbst.
3. Es schaut, ob Port 80 und 443 frei sind. Belegt sie ein NginxProxyManager, startet Fairway erst daneben auf anderen Ports.
4. Es legt die Dateien nach `/opt/fairway`, lädt das Image, startet Fairway und wartet, bis es antwortet.
5. Hat es einen NginxProxyManager gefunden, bietet es an, dessen Hosts, Zugriffslisten, Streams und Zertifikate zu übernehmen.
6. Es zeigt dir die Adresse und den Einrichtungscode.

Alles, was es tut, steht danach in `/var/log/fairway-install.log`. Willst du das Skript vorher lesen, lade es zuerst und starte es dann:

```sh
curl -fsSLO https://raw.githubusercontent.com/MaximilianGT500/fairway/main/install.sh
less install.sh
sudo bash install.sh
```

### Optionen

Mit Optionen fragt das Skript nichts:

```sh
curl -fsSL https://raw.githubusercontent.com/MaximilianGT500/fairway/main/install.sh | sudo bash -s -- --domain fairway.example.com --yes
```

| Option           | Bedeutung                                                       |
| ---------------- | --------------------------------------------------------------- |
| `--lang KÜRZEL`  | Sprache für das Skript und den Befehl `fairway`: `de` oder `en` |
| `--domain NAME`  | Domain für die Oberfläche. Das Zertifikat holt Fairway selbst.  |
| `--http PORT`    | Port für Besucher ohne HTTPS, sonst 80                          |
| `--https PORT`   | Port für Besucher mit HTTPS, sonst 443                          |
| `--port PORT`    | Port der Oberfläche, sonst 8098                                 |
| `--bind ADRESSE` | Adresse, an der die Oberfläche lauscht, sonst `127.0.0.1`       |
| `--dir ORDNER`   | Installationsordner, sonst `/opt/fairway`                       |
| `--update`       | Eine bestehende Installation aktualisieren                      |
| `--check`        | Nur prüfen, ob der Server passt                                 |
| `--yes`          | Keine Rückfragen                                                |

Startest du das Skript ein zweites Mal, aktualisiert es Fairway. Deine Daten und deine `.env` bleiben.

## Mit Docker Compose

```sh
mkdir fairway && cd fairway
curl -fsSLO https://raw.githubusercontent.com/MaximilianGT500/fairway/main/compose.yaml
docker compose up -d
docker compose logs fairway
```

Im Protokoll steht der Einrichtungscode. Deine Daten landen im Ordner `data` daneben. Ports und Adressen änderst du in einer `.env` neben der `compose.yaml`, [Die .env erklärt](env.md) hat fertige Beispiele.

## Aus dem Quellcode

Das Skript baut das Image selbst, wenn es im Quellcode liegt:

```sh
git clone https://github.com/MaximilianGT500/fairway.git /opt/fairway
sudo bash /opt/fairway/install.sh
```

Von Hand geht es mit `docker compose up -d --build`.

## Ohne Docker

Du brauchst Node.js ab 24.24 und HAProxy ab 3.4. Für die Messungen in der Oberfläche kommt `wrk` dazu. Was viele Distributionen mitliefern, ist zu alt. Aktuelle Pakete verlinkt [haproxy.org](https://www.haproxy.org/).

```sh
npm ci
npm run build
npm start
```

Fairway lauscht dann auf den Ports 8000 und 8443, die Oberfläche liegt auf 8098. Für 80 und 443 setzt du `HTTP_PORT` und `HTTPS_PORT` in der `.env` und erlaubst sie normalen Benutzern:

```sh
sudo sysctl -w net.ipv4.ip_unprivileged_port_start=80
```

## Nur ansehen

Im Browser geht das ohne Installation, in der [Demo](https://lunoxia-studio.de/fairway/demo/). Auf deinem Rechner startest du Fairway mit erfundenen Hosts und echtem Verkehr:

```sh
docker run --rm -p 8098:8098 ghcr.io/maximiliangt500/fairway node server/index.ts --demo
```

Danach öffnest du `http://localhost:8098` und meldest dich mit `emi@example.com` und `demo-passwort` an. Beim Beenden ist alles wieder weg.

## Der erste Start

1. Öffne die Adresse, die dir das Skript gezeigt hat, sonst `http://localhost:8098`.
2. Gib den Einrichtungscode ein und leg deinen Zugang an. Den Code zeigt auch `sudo fairway code`.
3. Öffne **Hosts › Host anlegen**.
4. Trag die Domain ein, zum Beispiel `app.example.com`, und als Ziel Name oder IP-Adresse und Port deines Dienstes.
5. Klick auf **Host anlegen**.

Für bekannte Apps wie Nextcloud, Home Assistant oder Jellyfin wählst du vorher eine **Vorlage**. Sie trägt Port und passende Einstellungen ein und sagt dir, was du in der App noch ändern musst. Einen fertigen Host speicherst du mit **Als Vorlage speichern** für das nächste Mal.

Der Host ist sofort erreichbar. Das Zertifikat kommt kurz danach von selbst, ab dann führt `http://` auf `https://`. Fairway erneuert es, sobald ein Drittel der Laufzeit übrig ist.

Ohne Domain ist die Oberfläche absichtlich nur auf dem Server selbst offen. Von deinem Rechner aus kommst du mit einem SSH-Tunnel hin, danach stimmt die Adresse aus Schritt 1 auch dort:

```sh
ssh -L 8098:127.0.0.1:8098 emi@server.example.com
```

## Dienste erreichen

**Andere Container** erreicht Fairway über ihren Namen, wenn sie im selben Docker-Netz sind. Häng den Dienst dafür an das Netz `fairway`. Seinen Port musst du dann nicht mehr nach außen freigeben.

```yaml
services:
  webapp:
    image: ghcr.io/example/webapp
    networks:
      - fairway

networks:
  fairway:
    external: true
```

Als Ziel trägst du `webapp` und den Port im Container ein.

**Dienste auf dem Server selbst** erreichst du mit `0.0.0.0` als Ziel, auch wenn Fairway in Docker läuft. Dann müssen sie auf allen Adressen lauschen, denn aus einem Container ist `127.0.0.1` auf dem Server nicht erreichbar. Sperrt eine Firewall den Weg, gib ihn frei, zum Beispiel für Port 3000 mit `sudo ufw allow from 172.16.0.0/12 to any port 3000 proto tcp`.

**Andere Geräte im Netz** trägst du mit ihrer IP-Adresse ein.

**Dienste, die selbst nur HTTPS sprechen**, bekommen beim Ziel `https`. Ein selbst ausgestelltes Zertifikat ist in Ordnung, solange du es nicht prüfen lässt.

## Oberfläche über eine eigene Domain

Fairway liefert seine eigene Oberfläche aus, mit Zertifikat und ohne Tunnel:

```sh
sudo fairway domain fairway.example.com
```

Dasselbe erreichst du von Hand mit einem Host, der als Ziel `127.0.0.1` und Port `8098` hat. Wähl dort unter **Wer darf hinein** am besten eine Zugriffsliste, die nur dein eigenes Netz erlaubt.

Unter der eigenen Domain gehen auch [Passkeys](anmeldung.md#passkeys).

## Streams

Ein Stream leitet einen ganzen Port weiter, für Dienste, die kein HTTP sprechen. In Docker gibst du den Port zusätzlich frei. Leg dafür eine `compose.override.yaml` neben die `compose.yaml`:

```yaml
services:
  fairway:
    ports:
      - 25565:25565
```

Führ danach `docker compose up -d` aus und leg den Stream unter **Streams** an. Streams gehen nur über TCP, UDP kann HAProxy nicht weiterleiten.

## HTTP/3

1. Erlaub in der Firewall UDP auf Port 443. Die `compose.yaml` gibt ihn schon frei.
2. Schalte **Einstellungen › Verbindungen › HTTP/3** ein.

Browser wechseln beim nächsten Besuch von selbst. HTTP/3 hilft bei schlechtem Mobilfunk, kostet auf dem Server aber mehr Rechenzeit als HTTP/2.

## IPv6

Hat eine Domain einen AAAA-Eintrag, das Docker-Netz aber kein IPv6, dann sieht Fairway bei diesen Besuchern nur die Adresse von Docker. Eine Zugriffsliste, die private Netze wie `172.16.0.0/12` erlaubt, ließe sie alle hinein, und gesperrte Adressen erkennt Fairway auch nicht wieder. Schalte IPv6 deshalb auch für das Netz ein, in der `compose.override.yaml`:

```yaml
networks:
  default:
    enable_ipv6: true
```

Das braucht Docker 27 oder neuer. Das Netz muss dafür einmal neu entstehen, also stopp zuerst die anderen Container daran und führ dann aus:

```sh
docker compose down
docker compose up -d
```

## Hinter Cloudflare

Steht der DNS-Eintrag einer Domain bei Cloudflare auf **Proxied**, kommt jede Anfrage von Cloudflare und nicht mehr vom Besucher. Wähl dann beim Host unter **Cloudflare davor**:

- **Ja**: Fairway übernimmt die echte IP-Adresse des Besuchers und ob er über HTTPS kam. Das gilt für Anfragen, Sperren, Grenzen, Zugriffslisten und den Dienst dahinter.
- **Ja, nur darüber**: Dasselbe, und wer an Cloudflare vorbei direkt zu deinem Server kommt, wird abgewiesen. Nur die Netze unter **Schutz › Ausnahmen** dürfen das weiter.

Solche Angaben glaubt Fairway nur Anfragen aus den [Netzen von Cloudflare](https://www.cloudflare.com/ips/). Bei allen anderen entfernt es sie, damit auch dein Dienst nicht auf gefälschte hereinfällt. Die Liste der Netze ist eingebaut. Solange ein Host den Schalter nutzt, holt Fairway einmal am Tag die aktuelle von `www.cloudflare.com`. Vergisst du den Schalter, steht es nach ein paar Anfragen in der **Übersicht**.

**Zertifikat**: Am einfachsten legst du bei Cloudflare ein Ursprungszertifikat an, lädst es unter **Zertifikate** hoch, wählst beim Host **Eigenes Zertifikat** und stellst bei Cloudflare unter **SSL/TLS** auf **Full (strict)**. Let’s Encrypt geht auch. Ist bei Cloudflare **Always Use HTTPS** an, schalte es aus, bis das erste Zertifikat da ist. Das Erneuern klappt danach auch damit.

**Tunnel**: Mit `cloudflared` kommen die Anfragen aus deinem eigenen Netz. Trag das Netz des Tunnels unter **Einstellungen › Vorgeschaltete Proxys** ein, den Schalter beim Host brauchst du dann nicht.

**IPv6**: Hat der DNS-Eintrag auch eine IPv6-Adresse, braucht das Docker-Netz ebenfalls [IPv6](#ipv6). Sonst sieht Fairway nur die Adresse von Docker und erkennt Cloudflare nicht.

## Hinter einem anderen Proxy

Steht noch ein eigener Proxy vor Fairway, kommen alle Besucher scheinbar von dort. Trag sein Netz unter **Einstellungen › Vorgeschaltete Proxys** ein. Nur von diesen Adressen übernimmt Fairway die echte IP-Adresse aus `X-Forwarded-For`, alle anderen Angaben verwirft es. Ohne den Eintrag würde der [Schutz](schutz.md) den ganzen Proxy sperren statt eines einzelnen Angreifers.

## Wenn etwas nicht klappt

- **„Let’s Encrypt erreicht app.example.com nicht auf Port 80“**: Zeigt die Domain wirklich auf diesen Server, und ist Port 80 in Firewall und Router offen? Danach unter **Zertifikate** auf **Jetzt versuchen** klicken.
- **„port is already allocated“ beim Start**: Ein anderes Programm belegt Port 80 oder 443, oft ein Webserver oder der alte Proxy. `sudo ss -ltnp 'sport = :80'` zeigt, welches.
- **Besucher sehen „Der Dienst ist gerade nicht erreichbar“**: Fairway kommt nicht an das Ziel. Der Grund steht unter **Hosts** beim Host. In Docker fehlt meistens das gemeinsame Netz.
- **Eine App kommt nicht mehr durch**: Vielleicht hält die Prüfung sie auf. Unter **Anfragen** steht der Grund, [Pfade ohne Prüfung](schutz.md#apps-und-schnittstellen) lassen sie wieder durch.
- **Alle sehen eine Fehlerseite mit dem Grund „Nur über Cloudflare“**: Der DNS-Eintrag steht bei Cloudflare nicht auf **Proxied**, oder dem Docker-Netz fehlt [IPv6](#ipv6).
- **Du bist selbst gesperrt**: `sudo fairway unban` zeigt alle gesperrten Adressen, mit einer Adresse dahinter gibt der Befehl sie frei.
- **Passwort vergessen**: `sudo fairway password emi@example.com` setzt ein neues und zeigt es an.
- **Etwas anderes**: `sudo fairway logs` zeigt, was Fairway zuletzt gemeldet hat. Damit kannst du ein [Issue](https://github.com/MaximilianGT500/fairway/issues) eröffnen.

Ohne das Installationsskript heißen die Befehle zum Beispiel `docker compose exec fairway fairway users`.
