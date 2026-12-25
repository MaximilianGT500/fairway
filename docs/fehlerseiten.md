# Fehlerseiten

Wenn ein Dienst nicht antwortet oder Fairway jemanden nicht durchlässt, sieht der Besucher eine Seite, die sagt, woran es liegt. Sie zeigt den Weg vom Besucher über Fairway bis zum Dienst und wo er abreißt. Bei 502 und 503 versucht sie es von selbst wieder und lädt neu, sobald der Dienst zurück ist.

- [Welche Seiten es gibt](#welche-seiten-es-gibt)
- [Anpassen](#anpassen)
- [Eigenes HTML](#eigenes-html)
- [Auch Fehler des Dienstes ersetzen](#auch-fehler-des-dienstes-ersetzen)
- [Wartung](#wartung)

## Welche Seiten es gibt

| Seite                 | Wann sie erscheint                                                 |
| --------------------- | ------------------------------------------------------------------ |
| Prüfung               | Bevor ein Besucher weiterdarf, wenn der Host Browser prüft         |
| Wartung               | Solange für den Host die Wartung läuft                             |
| 403 Abgewiesen        | Bei Angriffen, Bots, gesperrten Adressen und Zugriffslisten        |
| 429 Zu viele Anfragen | Wenn ein Besucher seine Grenze überschreitet                       |
| 500 Fehler im Dienst  | Wenn der Dienst selbst einen Fehler meldet und du das einschaltest |
| 502 Falsche Antwort   | Wenn der Dienst unverständlich antwortet                           |
| 503 Nicht erreichbar  | Wenn der Dienst nicht läuft                                        |
| 504 Keine Antwort     | Wenn der Dienst zu lange braucht                                   |
| 404 Nicht gefunden    | Bei gesperrten Hosts, die nichts ausliefern                        |
| Unbekannte Domain     | Unter einer Domain, die kein Host kennt                            |
| 400 Unlesbar          | Wenn die Anfrage des Browsers kaputt ist                           |
| 408 Zu langsam        | Wenn der Browser seine Anfrage nicht zu Ende schickt               |

Unten auf jeder Seite stehen eine Kennung, die Adresse des Besuchers und die Zeit. Mit der Kennung findest du die Anfrage unter **Anfragen** wieder.

## Anpassen

Öffne **Fehlerseiten**. Die Vorschau zeigt jede Änderung sofort, am Computer und am Handy. Für Besucher gilt sie erst nach dem Speichern.

- **Überschrift und Text** änderst du für jede Seite einzeln. Leer gelassen, nimmt Fairway seine eigenen.
- **Name und Logo** stehen oben auf jeder Seite. Ohne Namen steht dort die Domain.
- **Farbe** gilt für den Kreis bei Prüfung, Wartung und Wartezeit.
- **Hell oder dunkel** legst du fest oder überlässt es dem Browser.
- **Sprache**: Fairway spricht auf den Seiten Deutsch und Englisch und richtet sich nach dem Browser. Deine eigenen Texte übersetzt es nicht.
- **Kontakt** zeigt einen Link für alle, die nicht weiterkommen.
- **Fairway erwähnen** schaltest du aus, wenn unten nichts von Fairway stehen soll.

Die Seiten laden nichts nach, weder Schriften noch Bilder. Sie funktionieren also auch, wenn sonst nichts mehr geht.

## Eigenes HTML

Mit **Eigenes HTML** ersetzt du eine Seite ganz. Alles muss in dieser einen Datei stehen, auch Stile und Bilder, höchstens 26 KB. Diese Platzhalter ersetzt Fairway:

| Platzhalter    | Wird zu                                                      |
| -------------- | ------------------------------------------------------------ |
| `{{status}}`   | Code des Fehlers, zum Beispiel `502`                         |
| `{{id}}`       | Kennung der Anfrage                                          |
| `{{ip}}`       | Adresse des Besuchers                                        |
| `{{pruefung}}` | Nur auf der Seite Prüfung: die Rechenaufgabe für den Browser |

Fehlt `{{pruefung}}` auf der Prüfungsseite, hängt Fairway die Aufgabe unten an. Ohne sie käme sonst niemand mehr durch.

## Auch Fehler des Dienstes ersetzen

Meldet dein Dienst selbst 500, 502, 503 oder 504, kommt normalerweise seine eigene Seite an. Schaltest du beim Host **Auch Fehler des Dienstes ersetzen** ein, sehen Besucher stattdessen deine Fehlerseite. Schnittstellen bekommen weiter die echte Antwort, denn Fairway ersetzt sie nur, wenn der Besucher eine Webseite erwartet.

## Wartung

Beim Host schaltest du unter **Fehler und Wartung** die **Wartung** ein. Alle sehen dann die Wartungsseite, und Suchmaschinen erfahren mit `503`, dass sie später wiederkommen sollen. Netze, die du unter **Schutz › Ausnahmen** eingetragen hast, kommen weiter zum Dienst. So kannst du in Ruhe prüfen, ob alles läuft, bevor du wieder öffnest.
