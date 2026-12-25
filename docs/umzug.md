# Umzug vom NginxProxyManager

Fairway liest deinen NginxProxyManager ein und übernimmt Hosts, Umleitungen, gesperrte Hosts, Streams, Zugriffslisten und Zertifikate. Du siehst vorher, was daraus wird. Am NginxProxyManager selbst ändert Fairway nichts.

- [Auf demselben Server](#auf-demselben-server)
- [Im Browser](#im-browser)
- [Von einem anderen Server](#von-einem-anderen-server)
- [Was mitkommt](#was-mitkommt)
- [Was du prüfen solltest](#was-du-prüfen-solltest)
- [Zurück](#zurück)

## Auf demselben Server

1. Installiere Fairway mit dem [Skript](installation.md#mit-dem-installationsskript). Es merkt, dass der NginxProxyManager Port 80 und 443 belegt, und startet Fairway daneben.
2. Sag Ja, wenn das Skript fragt, ob es alles übernehmen soll. Später geht es mit:

   ```sh
   sudo fairway import
   ```

3. Lies die Liste. Hinter jedem Host steht, was sich ändert.
4. Bestätige. Fairway übernimmt alles und kommt in dieselben Docker-Netze wie der NginxProxyManager, damit es deine Dienste unter ihrem Namen erreicht.
5. Bestätige den Wechsel. Fairway hält den NginxProxyManager an und nimmt selbst Port 80 und 443. Das dauert ein paar Sekunden.

Kommt Fairway dabei nicht hoch, startet der NginxProxyManager sofort wieder und alles läuft wie vorher.

## Im Browser

Öffne **Hosts › Importieren**.

- **Mit einer Datei:** Nimm die Datei `database.sqlite` aus dem Ordner `data`. Sollen die Zertifikate mitkommen, pack beide Ordner zusammen und lade das Archiv hoch:

  ```sh
  sudo tar -czf npm.tar.gz data letsencrypt
  ```

- **Über die Adresse:** Trag Adresse, E-Mail und Passwort deines NginxProxyManagers ein, zum Beispiel `http://192.0.2.10:81`. Das geht auch, wenn er in MySQL oder PostgreSQL speichert. Die Zugangsdaten nutzt Fairway nur für diesen einen Abruf.

Danach wählst du aus, was mitkommt. Gibst du einem Stream einen Port, den Docker noch nicht freigibt, sagt Fairway dir das dazu.

## Von einem anderen Server

Pack auf dem alten Server die beiden Ordner zusammen, kopier das Archiv und lies es ein:

```sh
sudo fairway import npm.tar.gz
```

Stell danach die DNS-Einträge um. Die übernommenen Zertifikate gelten sofort, deine Besucher merken vom Wechsel also nichts.

## Was mitkommt

| NginxProxyManager          | Fairway                                                            |
| -------------------------- | ------------------------------------------------------------------ |
| Proxy Host                 | Host, Art **An ein Ziel**                                          |
| Redirection Host           | Host, Art **Umleiten**                                             |
| 404 Host                   | Host, Art **Sperren**                                              |
| Stream                     | Stream, nur der Teil über TCP                                      |
| Access List                | Zugriffsliste mit denselben Netzen, Namen und Passwörtern          |
| Custom Location            | Eigene Ziele für Pfade                                             |
| Block Common Exploits      | Bekannte Angriffe abweisen                                         |
| Cache Assets               | Bilder, Skripte und Stile zwischenspeichern                        |
| Websockets Support, HTTP/2 | Immer an                                                           |
| Force SSL, HSTS            | Immer HTTPS, HSTS                                                  |
| SSL Certificate            | Kommt mit und gilt weiter. Vor dem Ablauf holt Fairway ein eigenes |
| Default Site               | Antwort für unbekannte Domains                                     |
| Audit Log, Benutzer        | Bleiben zurück                                                     |

Den Host für die Oberfläche des NginxProxyManagers biegt Fairway auf seine eigene um. Unter der alten Adresse liegt danach Fairway.

## Was du prüfen solltest

- **Eigene nginx-Zeilen aus „Advanced“** versteht Fairway nur zum Teil. Was nichts ausmacht oder ohnehin passiert, fällt weg. Kennt Fairway eine Zeile nicht, übernimmt es den Host ausgeschaltet und zeigt dir die Zeile. So steht nichts offen, was vorher geschützt war.
- **Zertifikate über DNS** erneuert Fairway über Port 80. Die Domain muss also aus dem Internet erreichbar sein. Platzhalter wie `*.example.com` kann Let’s Encrypt so nicht prüfen, ein solches Zertifikat gilt bis zum Ablauf und muss dann ersetzt werden.
- **Pfade, die umgeschrieben wurden**, gehen unverändert an das Ziel. Fairway ändert keine Pfade.
- **Streams über UDP** gehen nicht, HAProxy kann sie nicht weiterleiten.
- **Dienste unter `127.0.0.1`** liegen in Docker in einem anderen Container als vorher. Nimm dafür `host.docker.internal`.

Liest du denselben NginxProxyManager noch einmal ein, erkennt Fairway, was schon da ist, und bietet nur den Rest an.

## Zurück

Der NginxProxyManager bleibt angehalten auf dem Server, mit allen Daten. So nimmt er wieder die Besucher an:

```sh
sudo fairway stop
sudo docker start nginx-proxy-manager
```

Den genauen Namen seines Containers hat dir `fairway import` gezeigt. Beim Wechsel hat Fairway ausgeschaltet, dass er nach einem Neustart von selbst losläuft. Soll er das wieder tun, führ `sudo docker update --restart=unless-stopped` mit seinem Namen aus.
