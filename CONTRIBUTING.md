# Mitwirken an Fairway

Danke, dass du Fairway besser machen willst. Fehler, Ideen und Pull Requests sind willkommen. Für alle, die mitmachen, gilt der [Verhaltenskodex](CODE_OF_CONDUCT.md).

## Fehler melden

Schau zuerst in die [Issues](https://github.com/MaximilianGT500/fairway/issues), ob es den Fehler schon gibt. Wenn nicht, eröffne ein neues mit der Vorlage „Fehler melden“. Am meisten helfen die Version, die Art der Installation und die passenden Zeilen aus dem Protokoll. Nimm vorher Passwörter, Schlüssel und fremde E-Mail-Adressen heraus.

Sicherheitslücken meldest du bitte nicht öffentlich, sondern vertraulich wie in der [SECURITY.md](SECURITY.md) beschrieben.

## Ideen vorschlagen

Für neue Funktionen gibt es die Vorlage „Idee vorschlagen“. Beschreib dort vor allem, was du erreichen möchtest.

### Einen Bot ergänzen

Kommt ein Bot durch, den Fairway kennen sollte, schick seinen User-Agent als Issue oder ergänze ihn selbst in `server/shield/bots.ts`. Nimm das kürzeste Wort daraus, das zu keinem normalen Browser passt.

### Eine Suchmaschine ergänzen

Suchmaschinen stehen in derselben Datei unter `ENGINES`. Dazu gehören die Domains, auf die ihre Adressen im DNS zurückführen, sonst kann Fairway echte und falsche nicht unterscheiden.

### Eine nginx-Zeile ergänzen

Lässt Fairway beim Umzug einen Host ausgeschaltet, obwohl eine seiner Zeilen nichts ausmacht, gehört sie in `server/import/lines.ts`, mit einem Test in `test/import.test.ts`.

## Code beitragen

Wie du startest, steht unter [Entwicklung](docs/entwicklung.md). Vor einem Pull Request sollten diese Befehle ohne Fehler durchlaufen:

```sh
npm run format
npm run check
npm test
npm run build
```

Ohne HAProxy 3.4 überspringen die Tests alles, was einen echten Proxy braucht. Auf GitHub laufen sie immer mit.

## Regeln für den Code

- Keine Kommentare im Code. Namen von Funktionen und Variablen erklären, was passiert.
- Formatiert wird mit Prettier, die Einstellungen stehen in `.prettierrc`.
- Abhängigkeiten immer in der neuesten stabilen Version. HAProxy bleibt bei der Reihe 3.4, weil sie bis 2031 Fehlerkorrekturen bekommt.
- Beispielnamen in Code, Tests und Beispieldaten sind Emi, Emily, Mia und Lea, Beispieladressen nutzen `example.com` oder `.example`.
- Texte sprechen mit „du“, ohne Ausrufezeichen und ohne Übertreibungen. Texte auf den Fehlerseiten gibt es auf Deutsch und Englisch.
- Farben und Größen kommen aus `web/src/app.css`, Farben für Diagramme aus `web/src/charts/tones.ts`.
- Jede Anfrage zählt. Eine neue Regel für HAProxy gehört hinter eine Bedingung, damit Hosts ohne sie nichts davon merken, und `npm run leistung` zeigt, was sie kostet.
- Kommt eine Umgebungsvariable dazu, gehört sie in beide Vorlagen, `.env.example` und `.env.en.example`, und in beide Anleitungen, [`docs/env.md`](docs/env.md) und [`docs/en/env.md`](docs/en/env.md).

## Lizenz

Mit deinem Beitrag bestätigst du, dass du ihn selbst erstellt hast und er unter der [MIT-Lizenz](LICENSE) des Projekts stehen darf.
