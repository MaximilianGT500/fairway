# Leistung

Hier steht, wie schnell Fairway ist, wie das gemessen wurde und wo die Messung aufhört.

- [Ergebnis](#ergebnis)
- [Was der Schutz kostet](#was-der-schutz-kostet)
- [Warum HAProxy](#warum-haproxy)
- [Was Fairway schnell macht](#was-fairway-schnell-macht)
- [Änderungen im Betrieb](#änderungen-im-betrieb)
- [So wurde gemessen](#so-wurde-gemessen)
- [Was die Zahlen nicht sagen](#was-die-zahlen-nicht-sagen)
- [Selbst messen](#selbst-messen)

## Ergebnis

Über HTTPS schafft Fairway je Kern doppelt so viele kleine Anfragen wie nginx mit den Einstellungen des NginxProxyManagers und braucht für jede davon nur halb so viel Rechenzeit. Sogar mit dem ganzen Schutz davor bleibt es unter dessen Wert ohne Schutz.

Anfragen pro Sekunde auf einem einzigen Kern, mehr ist besser:

| Fall                                     | Fairway | nginx wie im NginxProxyManager | nginx, abgestimmt | HAProxy ohne Extras |
| ---------------------------------------- | ------: | -----------------------------: | ----------------: | ------------------: |
| HTTP, 13 Byte, 64 Verbindungen           |  20.870 |                         13.246 |            49.390 |              41.757 |
| HTTPS, 1 KB, 64 Verbindungen             |  21.276 |                         10.463 |            26.112 |              32.578 |
| HTTPS, 1 MB, 16 Verbindungen             |     580 |                            401 |               751 |                 610 |
| HTTPS, jede Anfrage mit neuer Verbindung |   1.675 |                          1.436 |             1.639 |               1.618 |

Rechenzeit des Proxys je Anfrage, weniger ist besser:

| Fall                                     |    Fairway | nginx wie im NginxProxyManager | nginx, abgestimmt | HAProxy ohne Extras |
| ---------------------------------------- | ---------: | -----------------------------: | ----------------: | ------------------: |
| HTTP, 13 Byte, 64 Verbindungen           |    47,6 µs |                        73,8 µs |           20,0 µs |             23,8 µs |
| HTTPS, 1 KB, 64 Verbindungen             |    44,0 µs |                        90,7 µs |           37,6 µs |             29,8 µs |
| HTTPS, 1 MB, 16 Verbindungen             | 1.633,9 µs |                     2.482,9 µs |        1.173,4 µs |          1.610,2 µs |
| HTTPS, jede Anfrage mit neuer Verbindung |   406,2 µs |                       692,1 µs |          596,5 µs |            383,4 µs |

Die langsamste von hundert Anfragen dauerte bei HTTPS mit 1 KB in Fairway 4,8 ms, mit den Einstellungen des NginxProxyManagers 8,2 ms. Fehler gab es in keinem Fall.

**1.000 Hosts** kosten nichts: 21.136 Anfragen pro Sekunde über HTTP und 21.981 über HTTPS, der Unterschied zu einem Host liegt im Rauschen.

Von Hand abgestimmt sind nginx und HAProxy bei kleinen Anfragen schneller als Fairway. Sie kennen dann aber nur einen Host und schreiben nichts mit. Für den Unterschied bekommst du die Suche nach dem Host, die Zahlen in der Oberfläche, die Seite **Anfragen**, Komprimierung und Kopfzeilen, die ein Besucher nicht fälschen kann.

## Was der Schutz kostet

Nur Hosts, die ihn eingeschaltet haben, zahlen dafür. Gemessen über HTTPS mit 1 KB und allen Kopfzeilen, die ein Browser mitschickt:

| Host                                                    | Anfragen pro Sekunde | Rechenzeit je Anfrage |
| ------------------------------------------------------- | -------------------: | --------------------: |
| Ohne Schutz                                             |               22.378 |               43,6 µs |
| Bekannte Angriffe abweisen                              |               18.056 |               54,4 µs |
| Alles eingeschaltet, Besucher hat die Prüfung bestanden |               12.154 |               78,2 µs |
| Alles eingeschaltet, KI-Crawler wird abgewiesen         |               20.925 |               46,6 µs |

Einen Bot abzuweisen kostet also etwa so viel wie eine normale Anfrage, und dein Dienst merkt davon gar nichts.

## Warum HAProxy

Zur Wahl standen HAProxy, nginx, Pingora, Caddy und ein eigener Proxy in Go. Die Vorauswahl lief auf einem anderen Server, eine Runde lang und ohne Feinabstimmung. Sie taugt also nur zur Einordnung und nicht zum Vergleich mit den Tabellen oben. Rechenzeit je Anfrage:

| Proxy               | HTTP, 13 Byte | HTTPS, 1 KB | Neue HTTPS-Verbindung |
| ------------------- | ------------: | ----------: | --------------------: |
| nginx 1.31          |       17,3 µs |     23,5 µs |              563,1 µs |
| HAProxy 3.5, AWS-LC |       21,6 µs |     27,4 µs |              214,1 µs |
| HAProxy 3.4, AWS-LC |       26,1 µs |     50,4 µs |              232,8 µs |
| Pingora 0.9         |       52,4 µs |           – |                     – |
| Go, `net/http`      |       75,6 µs |           – |                     – |
| Caddy 2.11          |      117,2 µs |    110,5 µs |              561,2 µs |

nginx und HAProxy lagen klar vorn, mit Feinabstimmung gleichauf. Für HAProxy sprachen drei Dinge:

1. **Er ändert sich im Betrieb.** Neue Hosts, Zertifikate und Zugriffslisten nimmt er über einen Socket an. nginx muss dafür jedes Mal neu laden.
2. **Neue verschlüsselte Verbindungen sind billig.** Mit AWS-LC braucht er dafür deutlich weniger Rechenzeit als nginx mit OpenSSL, und genau die sind im Alltag teuer.
3. **Er misst selbst mit.** Anfragen, Fehler und Antwortzeiten je Host kommen aus HAProxy, ohne Logdateien auszuwerten.

Fairway nimmt die Reihe 3.4, weil sie bis 2031 Fehlerkorrekturen bekommt.

## Was Fairway schnell macht

- **Der Verkehr läuft nie durch Node.js.** Fairway verwaltet nur, weiter leitet allein HAProxy.
- **Verbindungen zu den Zielen bleiben offen** und werden für alle Besucher wiederverwendet. Die Einstellungen des NginxProxyManagers öffnen für jede Anfrage eine neue.
- **Hosts stehen in einer Karte im Arbeitsspeicher.** Ob du drei oder tausend hast, ändert an der Suche nichts.
- **Einfache Hosts nehmen den kurzen Weg.** Zugriffslisten, Schutz, Pfade und Zwischenspeicher werden nur dort geprüft, wo du sie einschaltest. Auch bei geschützten Hosts verlassen unauffällige Besucher die Regeln so früh wie möglich.
- **Bestandene Prüfungen merkt sich Fairway.** Die aufwendige Rechnung läuft für einen Besucher höchstens alle 30 Minuten, dazwischen reicht ein Blick in den Arbeitsspeicher.
- **Mitgeschrieben wird im Arbeitsspeicher**, nicht auf der Festplatte. Ab 1.000 Anfragen pro Sekunde nur noch jede fünfzigste. Die Zahlen in der Übersicht zählen trotzdem jede.
- **Große Antworten** reicht der Linux-Kernel ohne Umweg weiter, wenn nichts verschlüsselt oder komprimiert werden muss.

## Änderungen im Betrieb

| Was                                                 | Ergebnis                                                            |
| --------------------------------------------------- | ------------------------------------------------------------------- |
| Host anlegen, ändern, löschen, Zertifikat hochladen | Gilt nach 2 bis 15 ms, ohne Neuladen                                |
| Stream ändern oder HTTP/3 einschalten               | Lädt neu, dauert 110 bis 180 ms, offene Verbindungen laufen weiter  |
| 1.500-mal das Ziel gewechselt, unter voller Last    | 317.004 Anfragen, alle beantwortet (HAProxy 3.4.0, Vorabversion)    |
| Oberfläche unter Last hart beendet (Vorabversion)   | 451.879 Anfragen, alle beantwortet, Oberfläche nach 1,8 s wieder da |

## So wurde gemessen

- Virtueller Server mit zwei Kernen, Intel Xeon mit 2,8 GHz, Linux 6.18
- Ein Kern gehört dem Proxy, der andere dem Lastgenerator `wrk` und dem Ziel, einem kleinen Programm in C
- HAProxy 3.4.2 mit AWS-LC 4.0.0, nginx 1.31.11 mit OpenSSL 3.0.13
- Fairway 1.0.0 mit seinen echten Einstellungen, also mit Mitschreiben und Komprimierung
- nginx wie im NginxProxyManager heißt: nginx 1.31.11 mit den Einstellungen, die der NginxProxyManager 2.17.1 für einen Host schreibt, nicht dessen Docker-Image
- Fünf Runden zu je drei Sekunden, Angabe ist der mittlere Wert

## Was die Zahlen nicht sagen

- **Auf einem Server mit wenig Verkehr merkst du nichts davon.** Dort bestimmt dein Dienst die Antwortzeit. Der Unterschied zählt bei vielen Besuchern gleichzeitig oder auf kleinen Geräten.
- **Die Werte schwanken.** Der Messserver teilt sich seine Hardware mit anderen, zwischen zwei Läufen lagen bis zu 25 Prozent.
- **Der Abstand hängt vom Prozessor ab.** Auf einem anderen Server mit 2,1 GHz schaffte eine Vorabversion ohne den Schutz sogar 2,7-mal so viele kleine Anfragen über HTTP und 2,9-mal so viele über HTTPS wie nginx mit den Einstellungen des NginxProxyManagers.
- **Bei neuen Verbindungen bremst der Lastgenerator mit**, er muss jede Verbindung selbst verschlüsseln. Aussagekräftig ist dort die Rechenzeit, nicht die Anzahl.
- **Im Docker-Image steckt eine neuere Version**, HAProxy 3.4.11. Gemessen ist 3.4.2.
- **Echte Netze fehlen.** Alles lief auf einem Rechner, ohne Laufzeiten und ohne das Netz von Docker dazwischen.

## Selbst messen

In der Oberfläche unter **Leistung › Leistung messen**. Fairway schickt sich dann fünf Sekunden lang selbst Anfragen und zeigt, was dein Server schafft. Der Lastgenerator läuft auf demselben Server mit, für Besucher von außen ist also noch Luft.

Den Vergleich von oben wiederholst du unter Linux mit mindestens zwei Kernen, HAProxy 3.4, `wrk`, einem C-Compiler und wahlweise nginx:

```sh
npm ci
npm run leistung
```

Die Pfade zu eigenen Versionen setzt du mit `HAPROXY_BIN` und `NGINX_BIN`, Länge und Anzahl mit `npm run leistung -- runden=5 sekunden=10`.
