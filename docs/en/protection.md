# Protection against bots, AI crawlers and attacks

Fairway decides for every visitor whether they may pass before your service notices anything. You choose what is checked for every host. Without any setting Fairway lets everyone through.

- [What you can turn on](#what-you-can-turn-on)
- [The check in the browser](#the-check-in-the-browser)
- [Apps and interfaces](#apps-and-interfaces)
- [AI crawlers](#ai-crawlers)
- [Search engines](#search-engines)
- [Blocking](#blocking)
- [Alarm](#alarm)
- [Looking up what happened](#looking-up-what-happened)
- [What is stored](#what-is-stored)
- [Where the protection ends](#where-the-protection-ends)

## What you can turn on

Open **Hosts**, choose a host and click **Bearbeiten**. There is a section called **Schutz**.

| Setting                        | What it does                                                                                                            |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------------- |
| **KI-Crawler**                 | Turns away bots that collect texts for training, or those for AI search and assistants as well                          |
| **Browser prüfen**             | Lets visitors solve a small puzzle first, either only suspicious ones or everyone                                       |
| **Datensammler abweisen**      | Keeps out tools for search engine marketing, price comparison and address harvesting                                    |
| **Bekannte Angriffe abweisen** | Blocks requests for files like `.env`, typical SQL injection and known scanners                                         |
| **Anfragen begrenzen**         | Allows each visitor only as many requests in 10 seconds as you set. After that they briefly see a note                  |
| **Sicherheits-Header setzen**  | Stops browsers from guessing file types and others from embedding the page, and hides which web server the service uses |

Fairway always sets the header `X-Powered-By` to `Fairway`, even without these settings. What the service itself puts there is never shown to visitors.

For a normal website **Nur Training abweisen**, checking **Verdächtige**, **Datensammler** and **Bekannte Angriffe** are a good start.

## The check in the browser

Whoever is checked briefly sees a page with a circle. The browser solves a puzzle in the background, then the right page loads by itself. Nobody has to click anything. Once passed, this is valid for 12 hours, remembered in a cookie that only fits your network and this browser.

With **Verdächtige** it only affects visitors who do not look like a normal browser:

- programs such as `curl`, `python-requests` or remote-controlled browsers
- anyone who claims to be a browser but leaves out what a browser always sends
- addresses that stood out with attacks in the last ten minutes

Everyone else does not notice it. With **Alle** everybody sees the check on their first visit.

No third-party service is involved. The page comes from Fairway, loads nothing and passes nothing on. Without JavaScript and without cookies nobody gets through the check.

## Apps and interfaces

Mobile apps, webhooks and feeds cannot solve a puzzle. Enter their paths under **Pfade ohne Prüfung**, for example `/api` or `/feed`. The other rules still apply there, only the check is left out.

If an app comes from a fixed address, such as your monitoring, enter its network under **Schutz › Ausnahmen**. Nothing from there is checked, limited or blocked.

Everything under `/.well-known/` always stays open, certificate authorities and mail servers check there.

## AI crawlers

Fairway knows 46 bots that collect texts for training and 72 that fetch pages for AI search and assistants. You see the lists under **Schutz › Ausnahmen** with a click on the number. If one is missing, add a word from its user agent there.

- **Nur Training abweisen** lets search and assistants in. Someone who asks ChatGPT about your page still gets an answer.
- **Alle abweisen** keeps both out.

If your service has no `robots.txt` of its own, Fairway serves one that names the same bots. That also keeps those away that only ask there, like Google when training its models. Fairway does not touch a `robots.txt` of your own.

## Search engines

Google, Bing, Apple, Yandex, Baidu and Seznam always get through, also through the check. Because anyone can claim to be Googlebot, Fairway asks the DNS whether the address really belongs there. Impostors are turned away. The page **Schutz** shows how many there were.

## Blocking

Whoever keeps trying does not get through at all for a while. Attacks, the search for known holes, wrong passwords at access lists and fake search engines count. After ten attempts in ten minutes Fairway blocks the address for an hour and closes every new connection at once. You set both under **Schutz › Angreifer sperren**.

- With IPv6 the block covers the whole `/64`, because a connection has any number of addresses from it.
- Fairway never blocks private addresses by itself, so you do not lock yourself out in your home network.
- With **Adresse sperren** you block an address or a whole network by hand, without an end if you like.
- **Freigeben** lifts a block at once. If you no longer reach the interface yourself, it works on the server with `sudo fairway unban 198.51.100.23`.

If Cloudflare sits in front of a domain, switch it on [in the host](installation.md#behind-cloudflare) first, for another proxy enter its network [in the settings](installation.md#behind-another-proxy). Otherwise Fairway only sees the proxy instead of the attacker. That is why it never blocks addresses of Cloudflare by itself. Behind a proxy a blocked visitor gets the answer 403 instead of a closed connection, because many visitors share one there.

## Alarm

If a flood of bots is coming in right now, click **Schutz › Alarm einschalten**. Fairway then shows the check to everyone on every host, no matter what is set there. Paths without the check and exceptions still apply. Do not forget to turn the alarm off again, the overview reminds you.

## Looking up what happened

- **Schutz** shows the last 24 hours: bots, attacks, too many requests, checks and blocked addresses, plus every host with its settings.
- **Anfragen** shows the reason for every request that was turned away.
- If a visitor complains, ask for the **ID** at the bottom of the error page. With it you find the request in the search.

## What is stored

- Blocked addresses are in the database with the reason until the block ends.
- Fairway keeps checked addresses of search engines for seven days.
- Of everything else Fairway only stores numbers per host and hour, for 35 days. Single requests only stay in memory, [censored or not at all](monitoring.md#privacy-mode) if you like.

## Where the protection ends

- **Names can be forged.** A bot that claims to be Chrome and sends everything Chrome sends only stands out in the check.
- **A real browser passes the check**, even if a program controls it and hides that. The puzzle makes it more expensive, not impossible.
- **Fairway cannot empty a full line.** Only a service in front of it helps against attacks that fill your whole bandwidth.
- **The rules against attacks are coarse.** They catch the usual searches for holes and do not replace updates of your services.
