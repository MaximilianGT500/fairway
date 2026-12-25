# Error pages

If a service does not answer or Fairway does not let someone through, the visitor sees a page that says what the matter is. It shows the way from the visitor through Fairway to the service and where it breaks off. With 502 and 503 it tries again by itself and reloads as soon as the service is back.

- [Which pages there are](#which-pages-there-are)
- [Adjusting them](#adjusting-them)
- [HTML of your own](#html-of-your-own)
- [Replacing errors of the service](#replacing-errors-of-the-service)
- [Maintenance](#maintenance)

## Which pages there are

| Page                  | When it appears                                             |
| --------------------- | ----------------------------------------------------------- |
| Prüfung               | Before a visitor may pass, if the host checks browsers      |
| Wartung               | While maintenance is on for the host                        |
| 403 Abgewiesen        | For attacks, bots, blocked addresses and access lists       |
| 429 Zu viele Anfragen | If a visitor goes over their limit                          |
| 500 Fehler im Dienst  | If the service itself reports an error and you turn that on |
| 502 Falsche Antwort   | If the service sends a broken answer                        |
| 503 Nicht erreichbar  | If the service is not running                               |
| 504 Keine Antwort     | If the service takes too long                               |
| 404 Nicht gefunden    | For blocked hosts that serve nothing                        |
| Unbekannte Domain     | At a domain no host knows                                   |
| 400 Unlesbar          | If the request of the browser is broken                     |
| 408 Zu langsam        | If the browser does not finish sending its request          |

At the bottom of every page there are an ID, the address of the visitor and the time. With the ID you find the request again under **Anfragen**.

## Adjusting them

Open **Fehlerseiten**. The preview shows every change at once, on a computer and on a phone. It applies to visitors after saving.

- You change **heading and text** for every page separately. If left empty, Fairway uses its own.
- **Name and logo** are at the top of every page. Without a name the domain is shown there.
- **Colour** applies to the circle on the pages for the check, maintenance and waiting.
- **Light or dark** is up to you or to the browser.
- **Language**: On these pages Fairway speaks German and English and follows the browser. It does not translate your own texts.
- **Contact** shows a link for everyone who gets stuck.
- Turn off **Fairway erwähnen** if nothing about Fairway should be at the bottom.

The pages load nothing else, neither fonts nor images. So they also work when nothing else does.

## HTML of your own

With **Eigenes HTML** you replace a page completely. Everything has to be in that one file, styles and images included, at most 26 KB. Fairway replaces these placeholders:

| Placeholder    | Becomes                                              |
| -------------- | ---------------------------------------------------- |
| `{{status}}`   | Code of the error, for example `502`                 |
| `{{id}}`       | ID of the request                                    |
| `{{ip}}`       | Address of the visitor                               |
| `{{pruefung}}` | Only on the page Prüfung: the puzzle for the browser |

If `{{pruefung}}` is missing on the page for the check, Fairway adds the puzzle at the end. Without it nobody would get through any more.

## Replacing errors of the service

If your service reports 500, 502, 503 or 504 itself, its own page normally arrives. If you turn on **Auch Fehler des Dienstes ersetzen** for the host, visitors see your error page instead. Interfaces still get the real answer, because Fairway only replaces it if the visitor expects a web page.

## Maintenance

You turn on **Wartung** for the host under **Fehler und Wartung**. Everyone then sees the maintenance page, and search engines learn from the `503` that they should come back later. Networks you entered under **Schutz › Ausnahmen** still get to the service. That way you can check in peace whether everything works before you open again.
