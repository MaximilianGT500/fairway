# Schutz vor Bots, KI-Crawlern und Angriffen

Fairway entscheidet bei jedem Besucher, ob er durchdarf, bevor dein Dienst etwas davon merkt. Was geprüft wird, stellst du für jeden Host einzeln ein. Ohne Einstellung lässt Fairway alle durch.

- [Was du einschalten kannst](#was-du-einschalten-kannst)
- [Die Prüfung im Browser](#die-prüfung-im-browser)
- [Apps und Schnittstellen](#apps-und-schnittstellen)
- [KI-Crawler](#ki-crawler)
- [Suchmaschinen](#suchmaschinen)
- [Sperren](#sperren)
- [Alarm](#alarm)
- [Nachsehen, was passiert ist](#nachsehen-was-passiert-ist)
- [Was gespeichert wird](#was-gespeichert-wird)
- [Wo der Schutz aufhört](#wo-der-schutz-aufhört)

## Was du einschalten kannst

Öffne **Hosts**, wähl einen Host und klick auf **Bearbeiten**. Dort gibt es den Abschnitt **Schutz**.

| Einstellung                    | Was sie tut                                                                                                                        |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------- |
| **KI-Crawler**                 | Weist Bots ab, die Texte fürs Training sammeln, oder auch die für KI-Suche und Assistenten                                         |
| **Browser prüfen**             | Lässt Besucher erst eine kleine Rechenaufgabe lösen, entweder nur verdächtige oder alle                                            |
| **Datensammler abweisen**      | Hält Werkzeuge für Suchmaschinenwerbung, Preisvergleiche und Adresssammler draußen                                                 |
| **Bekannte Angriffe abweisen** | Sperrt Zugriffe auf Dateien wie `.env`, typische SQL-Injection und bekannte Scanner                                                |
| **Anfragen begrenzen**         | Erlaubt jedem Besucher nur so viele Anfragen in 10 Sekunden, wie du angibst. Danach sieht er kurz einen Hinweis                    |
| **Sicherheits-Header setzen**  | Verbietet Browsern, Dateitypen zu raten und die Seite fremd einzubetten, und verrät nicht mehr, welcher Webserver im Dienst steckt |

Den Header `X-Powered-By` setzt Fairway immer auf `Fairway`, auch ohne diese Einstellungen. Was der Dienst selbst hineinschreibt, bekommt niemand zu sehen.

Für eine normale Website sind **Nur Training abweisen**, **Verdächtige** prüfen, **Datensammler** und **Bekannte Angriffe** ein guter Anfang.

## Die Prüfung im Browser

Wer geprüft wird, sieht kurz eine Seite mit einem Kreis. Der Browser löst im Hintergrund eine Rechenaufgabe, danach lädt die richtige Seite von selbst. Klicken muss niemand etwas. Bestanden gilt das 12 Stunden, gemerkt in einem Cookie, das nur für dein Netz und diesen Browser passt.

Bei **Verdächtige** trifft es nur Besucher, die nicht wie ein normaler Browser aussehen:

- Programme wie `curl`, `python-requests` oder gesteuerte Browser
- wer sich als Browser ausgibt, aber die Angaben weglässt, die ein Browser immer mitschickt
- Adressen, die in den letzten zehn Minuten schon durch Angriffe aufgefallen sind

Alle anderen merken davon nichts. Bei **Alle** sieht jeder die Prüfung beim ersten Besuch.

Es ist kein fremder Dienst beteiligt. Die Seite kommt von Fairway, lädt nichts nach und schickt nichts weiter. Ohne JavaScript und ohne Cookies kommt niemand durch die Prüfung.

## Apps und Schnittstellen

Handy-Apps, Webhooks und Feeds können keine Rechenaufgabe lösen. Trag ihre Pfade unter **Pfade ohne Prüfung** ein, zum Beispiel `/api` oder `/feed`. Die anderen Regeln gelten dort weiter, nur die Prüfung entfällt.

Kommt eine App von einer festen Adresse, etwa deine Überwachung, trägst du ihr Netz unter **Schutz › Ausnahmen** ein. Von dort wird nichts geprüft, begrenzt oder gesperrt.

Alles unter `/.well-known/` bleibt immer frei, denn dort prüfen Zertifizierungsstellen und Mailserver.

## KI-Crawler

Fairway kennt 46 Bots, die Texte fürs Training sammeln, und 72, die für KI-Suche und Assistenten Seiten abrufen. Die Listen siehst du unter **Schutz › Ausnahmen** mit einem Klick auf die Zahl. Fehlt einer, ergänzt du dort ein Wort aus seinem User-Agent.

- **Nur Training abweisen** lässt Suche und Assistenten hinein. Wer ChatGPT nach deiner Seite fragt, bekommt also weiter eine Antwort.
- **Alle abweisen** hält beide draußen.

Hat dein Dienst keine eigene `robots.txt`, liefert Fairway eine aus, in der dieselben Bots stehen. Damit bleiben auch die weg, die sich nur dort erkundigen, wie Google beim Training seiner Modelle. Eine eigene `robots.txt` fasst Fairway nicht an.

## Suchmaschinen

Google, Bing, Apple, Yandex, Baidu und Seznam kommen immer durch, auch durch die Prüfung. Weil sich jeder als Googlebot ausgeben kann, fragt Fairway im DNS nach, ob die Adresse wirklich dorthin gehört. Fälscher werden abgewiesen. Wie viele es waren, steht auf der Seite **Schutz**.

## Sperren

Wer es immer wieder versucht, kommt eine Weile gar nicht mehr durch. Gezählt werden Angriffe, die Suche nach bekannten Lücken, falsche Passwörter an Zugriffslisten und falsche Suchmaschinen. Nach zehn Versuchen in zehn Minuten sperrt Fairway die Adresse für eine Stunde und trennt jede neue Verbindung sofort. Beides stellst du unter **Schutz › Angreifer sperren** ein.

- Bei IPv6 gilt die Sperre für das ganze `/64`, weil ein Anschluss davon beliebig viele Adressen hat.
- Private Adressen sperrt Fairway nie von selbst, damit du dich im Heimnetz nicht aussperrst.
- Eine Adresse oder ein ganzes Netz sperrst du mit **Adresse sperren** auch von Hand, auf Wunsch ohne Ende.
- **Freigeben** hebt eine Sperre sofort auf. Kommst du selbst nicht mehr an die Oberfläche, geht es auf dem Server mit `sudo fairway unban 198.51.100.23`.

Steht Cloudflare vor einer Domain, schalte es zuerst [beim Host](installation.md#hinter-cloudflare) ein, bei einem anderen Proxy trägst du sein Netz [in den Einstellungen](installation.md#hinter-einem-anderen-proxy) ein. Sonst sieht Fairway statt des Angreifers nur den Proxy. Adressen von Cloudflare sperrt es deshalb nie von selbst. Wer hinter einem Proxy gesperrt ist, bekommt die Antwort 403 statt einer getrennten Verbindung, weil sich dort viele Besucher eine teilen.

## Alarm

Läuft gerade eine Flut von Bots auf, klick auf **Schutz › Alarm einschalten**. Fairway zeigt dann auf jedem Host allen die Prüfung, egal was dort eingestellt ist. Pfade ohne Prüfung und Ausnahmen gelten weiter. Vergiss nicht, den Alarm danach wieder auszuschalten, die Übersicht erinnert dich daran.

## Nachsehen, was passiert ist

- **Schutz** zeigt die letzten 24 Stunden: Bots, Angriffe, zu viele Anfragen, Prüfungen und gesperrte Adressen, dazu jeden Host mit seinen Einstellungen.
- **Anfragen** zeigt bei jeder abgewiesenen Anfrage den Grund.
- Beschwert sich ein Besucher, frag nach der **Kennung** unten auf seiner Fehlerseite. Damit findest du seine Anfrage in der Suche.

## Was gespeichert wird

- Wer gesperrt ist, steht mit Adresse und Grund in der Datenbank, bis die Sperre endet.
- Geprüfte Adressen von Suchmaschinen behält Fairway sieben Tage.
- Von allem anderen speichert Fairway nur Zahlen je Host und Stunde, 35 Tage lang. Einzelne Anfragen liegen nur im Arbeitsspeicher, auf Wunsch [zensiert oder gar nicht](ueberwachung.md#datenschutzmodus).

## Wo der Schutz aufhört

- **Namen lassen sich fälschen.** Ein Bot, der sich als Chrome ausgibt und alles mitschickt, was Chrome mitschickt, fällt erst bei der Prüfung auf.
- **Ein echter Browser besteht die Prüfung**, auch wenn ein Programm ihn steuert und das verbirgt. Die Aufgabe macht es teurer, nicht unmöglich.
- **Eine volle Leitung kann Fairway nicht leeren.** Gegen Angriffe, die deine ganze Bandbreite füllen, hilft nur ein Dienst davor.
- **Die Regeln für Angriffe sind grob.** Sie fangen die üblichen Suchen nach Lücken ab und ersetzen keine Updates deiner Dienste.
