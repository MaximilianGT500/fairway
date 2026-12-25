# Sicherheit

Durch Fairway läuft der ganze Verkehr zu deinen Diensten, und es bewahrt die privaten Schlüssel deiner Zertifikate auf. Findest du eine Lücke, hilft eine vertrauliche Meldung allen, die Fairway betreiben.

## Eine Lücke melden

Melde Sicherheitslücken bitte nicht öffentlich als Issue, sondern vertraulich:

- über **Security › Report a vulnerability** in diesem Repository oder
- über das [Kontaktformular](https://m-s.gg).

Hilfreich sind:

- die Version von Fairway, sie steht in `sudo fairway status`
- von wo der Angriff geht: von jedem Besucher einer Domain, mit einem Zugang zum Ansehen oder zum Verwalten
- die Schritte zum Nachstellen und was jemand damit erreicht

Schick keine echten Passwörter, Schlüssel oder Daten anderer Personen mit und teste nur auf deiner eigenen Installation.

## Unterstützte Versionen

Sicherheitsupdates gibt es für die neueste Version. Wie du aktualisierst, steht unter [Betrieb](docs/betrieb.md#aktualisieren).

## So ist Fairway gesichert

- Der Verkehr läuft allein durch HAProxy. Die Oberfläche sieht nur Zahlen und auf Wunsch die jüngsten Anfragen.
- Angaben, mit denen sich ein Besucher als jemand anderes ausgeben könnte, etwa `X-Forwarded-For`, verwirft Fairway. Nur von Proxys, die du eingetragen hast, übernimmt es sie.
- Passwörter für die Anmeldung liegen als scrypt-Hash in der Datenbank. Nach fünf falschen Versuchen verlängert sich die Wartezeit mit jedem weiteren.
- [Passkeys](docs/anmeldung.md#passkeys) gelten nur für die Domain, unter der sie angelegt sind, und nur mit Entsperren des Geräts. Der zweite Faktor nimmt jeden Code nur einmal, Ersatzcodes liegen als Hash in der Datenbank.
- Beim Anmelden über andere Dienste nutzt Fairway den Ablauf mit Code, PKCE und `state`, gebunden an den Browser. Neue Zugänge entstehen dabei nie.
- Wer an seiner Anmeldung etwas ändert, bestätigt sie nach 15 Minuten noch einmal.
- Passwörter aus Zugriffslisten speichert Fairway nur als Prüfwert, der mit einem geheimen Schlüssel berechnet ist.
- Es gibt zwei Rollen. Zugänge zum Ansehen ändern nichts und sehen die Einstellungen von HAProxy nicht.
- Den ersten Zugang legt nur an, wer den Einrichtungscode vom Server kennt.
- Jede Änderung steht mit Name und Zeit im Protokoll.
- Eigene Fehlerseiten laufen in der Vorschau abgeschottet und kommen nicht an die Oberfläche heran.
- Der Container läuft ohne Root-Rechte, mit schreibgeschütztem Dateisystem und ohne zusätzliche Rechte.
- Mit Docker lauscht die Oberfläche ohne weitere Einstellung nur auf `127.0.0.1`.

## Sicher betreiben

- Mach die Oberfläche im Internet nur über [ihre eigene Domain mit HTTPS](docs/installation.md#oberfläche-über-eine-eigene-domain) erreichbar, am besten hinter einer Zugriffsliste.
- Schalt für jeden Zugang, der verwalten darf, einen [Passkey oder den zweiten Faktor](docs/anmeldung.md) ein.
- Steht Cloudflare vor einer Domain, schalte es [beim Host](docs/installation.md#hinter-cloudflare) ein. Bei einem anderen Proxy trägst du sein Netz unter **Einstellungen › Vorgeschaltete Proxys** ein. Sonst gelten Zugriffslisten und Sperren für ihn statt für die Besucher.
- Bewahr [Sicherungen](docs/betrieb.md#sichern-und-wiederherstellen) gut auf. Darin stecken die privaten Schlüssel deiner Zertifikate.

## Bewusste Grenzen

- Die privaten Schlüssel liegen lesbar auf dem Server, weil HAProxy sie braucht. Wer den Server übernimmt, hat auch sie.
- Der Schlüssel für den zweiten Faktor und die Client-Secrets der Anbieter liegen lesbar in der Datenbank, weil Fairway sie braucht. Lesen kann sie nur der Benutzer, unter dem Fairway läuft.
- Wer den Server verwaltet, kann mit `fairway second` jeden zweiten Faktor ausschalten.
- Bei Hosts nur über Cloudflare prüft Fairway, ob eine Anfrage aus dessen Netzen kommt, nicht aus welchem Konto dort. Was niemand sehen darf, gehört zusätzlich hinter eine Zugriffsliste mit Passwort.
- Der Schutz vor Bots und Angriffen hält vieles ab, aber [nicht alles](docs/schutz.md#wo-der-schutz-aufhört). Er ersetzt keine Updates deiner Dienste.

## In English

Please report vulnerabilities privately through **Security › Report a vulnerability** in this repository, not as a public issue. Include the version, where the attack comes from and the steps to reproduce it.
