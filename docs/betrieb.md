# Betrieb

- [Der Befehl `fairway`](#der-befehl-fairway)
- [Aktualisieren](#aktualisieren)
- [Sichern und wiederherstellen](#sichern-und-wiederherstellen)
- [Auf einen anderen Server umziehen](#auf-einen-anderen-server-umziehen)
- [Passwort vergessen](#passwort-vergessen)
- [Selbst ausgesperrt](#selbst-ausgesperrt)
- [Was Fairway speichert und wie lange](#was-fairway-speichert-und-wie-lange)
- [Protokoll](#protokoll)
- [Entfernen](#entfernen)

## Der Befehl `fairway`

Das [Installationsskript](installation.md#mit-dem-installationsskript) richtet ihn ein. Alle Befehle brauchen `sudo`.

| Befehl                      | Was er tut                                                                  |
| --------------------------- | --------------------------------------------------------------------------- |
| `fairway status`            | Zustand, Version und Adresse zeigen, auch ob ein Update da ist              |
| `fairway logs`              | Protokoll mitlesen, beenden mit Strg+C                                      |
| `fairway start`             | Fairway starten                                                             |
| `fairway stop`              | Fairway anhalten                                                            |
| `fairway restart`           | Fairway neu starten                                                         |
| `fairway env`               | Die [`.env`](env.md) öffnen, prüfen und übernehmen                          |
| `fairway update`            | Daten sichern und auf die neueste Version aktualisieren                     |
| `fairway import [ordner]`   | Einen [NginxProxyManager übernehmen](umzug.md)                              |
| `fairway domain <name>`     | Die Oberfläche unter einer Domain erreichbar machen                         |
| `fairway backup [ordner]`   | Daten sichern, Fairway läuft dabei weiter                                   |
| `fairway restore <datei>`   | Eine Sicherung einspielen                                                   |
| `fairway code`              | Den Einrichtungscode für den ersten Zugang zeigen                           |
| `fairway users`             | Alle Zugänge zeigen                                                         |
| `fairway password <E-Mail>` | Ein vergessenes Passwort zurücksetzen                                       |
| `fairway second <E-Mail>`   | Den [zweiten Faktor](anmeldung.md#zweiter-faktor) eines Zugangs ausschalten |
| `fairway unban [adresse]`   | Gesperrte Adressen zeigen oder eine freigeben                               |
| `fairway uninstall`         | Fairway entfernen, die Daten bleiben                                        |

Ohne das Skript gibt es im Container dieselben Befehle für Zugänge, Sicherung und Sperren, zum Beispiel `docker compose exec fairway fairway users`.

## Aktualisieren

```sh
sudo fairway update
```

Der Befehl sichert zuerst deine Daten nach `/opt/fairway/backups` und behält die letzten drei Sicherungen. Danach lädt er das neue Image und startet Fairway neu. Deine Hosts sind dabei ein paar Sekunden nicht erreichbar.

Mit Docker Compose allein sind es zwei Befehle:

```sh
docker compose pull
docker compose up -d
```

Die Datenbank passt sich beim Start an. Zurück auf eine ältere Version geht es danach nur mit einer Sicherung. Was sich geändert hat, steht im [Changelog](../CHANGELOG.md).

## Sichern und wiederherstellen

```sh
sudo fairway backup
```

Die Sicherung landet in `/opt/fairway/backups`, oder in dem Ordner, den du dahinter angibst. Darin stecken alle Hosts, Zugänge, Einstellungen und Zertifikate samt ihrer privaten Schlüssel, dazu deine `.env`. Bewahr die Datei so sicher auf wie ein Passwort.

Jede Nacht um drei sichert dieser Eintrag in `sudo crontab -e`:

```
0 3 * * * /usr/local/bin/fairway backup >/dev/null
```

Zurück geht es so:

```sh
sudo fairway restore /opt/fairway/backups/fairway-2026-12-24-120000.tar.gz
```

Fairway hält dafür kurz an, prüft die Sicherung und startet mit ihrem Stand neu. Stimmt etwas mit der Datei nicht, läuft es mit dem bisherigen weiter.

## Auf einen anderen Server umziehen

1. Sichere auf dem alten Server mit `sudo fairway backup`.
2. Installiere Fairway auf dem neuen und spiel dort die Sicherung ein.
3. Stell die DNS-Einträge um.

Die Zertifikate ziehen mit und gelten auf dem neuen Server sofort.

## Passwort vergessen

```sh
sudo fairway password emi@example.com
```

Der Befehl setzt ein neues Passwort, zeigt es an und meldet alle Geräte dieses Zugangs ab. Welche Zugänge es gibt, zeigt `sudo fairway users`.

Ist das Handy mit dem zweiten Faktor weg und kein Ersatzcode mehr da, hilft `sudo fairway second emi@example.com`.

## Selbst ausgesperrt

Hat der [Schutz](schutz.md#sperren) dich erwischt, gibst du deine Adresse auf dem Server wieder frei:

```sh
sudo fairway unban 198.51.100.23
```

Ohne Adresse zeigt der Befehl alle Sperren. Trag dein Netz danach unter **Schutz › Ausnahmen** ein, dann passiert es nicht wieder.

## Was Fairway speichert und wie lange

Alles liegt im Ordner `data` neben der `compose.yaml`, mit dem Installationsskript also in `/opt/fairway/data`. Die Datenbank ist eine einzige Datei, `fairway.db`, mit SQLite. Der Ordner gehört dem Benutzer 1000, unter dem Fairway im Container läuft. Docker-Volumes benutzt Fairway nicht.

Kopier `fairway.db` nicht, während Fairway läuft, sonst fehlt womöglich das Neueste. Nimm dafür [`fairway backup`](#sichern-und-wiederherstellen).

| Was                                        | Wie lange                                    |
| ------------------------------------------ | -------------------------------------------- |
| Hosts, Zugänge, Einstellungen, Zertifikate | Bis du sie löschst                           |
| Zahlen je Host in 5-Minuten-Schritten      | 2 Tage                                       |
| Zahlen je Host und Stunde                  | 35 Tage                                      |
| Werte des Servers                          | 3 Stunden je Minute, 8 Tage je Viertelstunde |
| Anmeldungen mit Browser und IP-Adresse     | 30 Tage oder bis zum Abmelden                |
| Protokoll der Änderungen                   | Die letzten 5.000 Einträge                   |
| Gesperrte Adressen                         | Bis die Sperre endet                         |
| Geprüfte Adressen von Suchmaschinen        | 7 Tage                                       |
| Einzelne Anfragen                          | Nur im Arbeitsspeicher, die jüngsten         |

Einzelne Anfragen hält Fairway auf Wunsch zensiert oder gar nicht fest, siehe [Datenschutzmodus](ueberwachung.md#datenschutzmodus).

## Protokoll

```sh
sudo fairway logs
```

Hier steht, was Fairway und HAProxy melden, aber keine einzelnen Besuche. Docker behält davon höchstens 30 MB.

## Entfernen

```sh
sudo fairway uninstall
```

Der Befehl entfernt den Container und sich selbst. Deine Daten bleiben, bis du sie mit den Befehlen löschst, die er am Ende zeigt.
