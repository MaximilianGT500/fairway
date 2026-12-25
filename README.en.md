<div align="center">
  <a href="https://lunoxia-studio.de/fairway/"><img src="docs/bilder/en/banner.webp" alt="Visitors get through, bots do not." width="100%"></a>
  <h1>Fairway</h1>
  <p>Fast reverse proxy with protection against bots and one interface for everything</p>

[![Checks](https://img.shields.io/github/actions/workflow/status/MaximilianGT500/fairway/ci.yml?branch=main&label=Checks&style=flat-square&labelColor=000000&color=404040)](https://github.com/MaximilianGT500/fairway/actions/workflows/ci.yml)
[![Version](https://img.shields.io/github/v/release/MaximilianGT500/fairway?label=Version&style=flat-square&labelColor=000000&color=404040)](CHANGELOG.md)
[![Docker image](https://img.shields.io/badge/Docker-ghcr.io-404040?style=flat-square&logo=docker&logoColor=white&labelColor=000000)](https://github.com/MaximilianGT500/fairway/pkgs/container/fairway)
[![License](https://img.shields.io/github/license/MaximilianGT500/fairway?label=License&style=flat-square&labelColor=000000&color=404040)](LICENSE)

<a href="https://lunoxia-studio.de/fairway/">Website</a> &emsp; <a href="https://lunoxia-studio.de/fairway/demo/">Demo</a> &emsp; <a href="#installation">Installation</a> &emsp; <a href="docs/en/moving.md">Moving&nbsp;from&nbsp;the&nbsp;NginxProxyManager</a> &emsp; <a href="CHANGELOG.md">Changelog</a> &emsp; <a href="README.md">Deutsch</a>

</div>

Fairway sends the visitors of your domains to the right services in your network and fetches the certificates for them. Bots, AI crawlers and attacks stay outside before your services notice them. If a service is down, visitors see a page that says what the matter is. You set everything up in one interface, the way you know it from the NginxProxyManager, and you can take that one over with a single command.

The interface is in German for now. The commands on the server, the guides and all pages your visitors see are available in English.

<img src="docs/bilder/uebersicht.webp" alt="Overview with sample data: requests of the last 24 hours and two hosts that need attention" width="100%">

## What Fairway does

<table>
  <tr>
    <td width="50%"><img src="docs/bilder/schutz.webp" alt="Protection page: bots and attacks turned away in the last 24 hours, blocked addresses below"></td>
    <td width="50%"><img src="docs/bilder/en/check.webp" alt="Check page: Checking your browser"></td>
  </tr>
  <tr>
    <td>Turn away bots, AI crawlers and attacks, set per host</td>
    <td>Check suspicious visitors, without clicking and without third parties</td>
  </tr>
  <tr>
    <td><img src="docs/bilder/en/error-page.webp" alt="Error page 502: The service sent a broken answer"></td>
    <td><img src="docs/bilder/umzug.webp" alt="Preview before moving from the NginxProxyManager"></td>
  </tr>
  <tr>
    <td>Error pages that explain, adjustable with a preview</td>
    <td>Move from the NginxProxyManager, look first, then take over</td>
  </tr>
  <tr>
    <td><img src="docs/bilder/anfragen.webp" alt="Requests page: every second of the last two minutes in a chart, below it the latest requests"></td>
    <td><img src="docs/bilder/server.webp" alt="Server page: CPU, memory, disk and network, live"></td>
  </tr>
  <tr>
    <td>Live requests, kept in full, censored or not at all</td>
    <td>Values of the server, with warnings and for Prometheus</td>
  </tr>
</table>

- **Hosts:** Connect domains with services, redirect or block them, with wildcards like `*.example.com` and separate targets for paths. WebSockets, which you can switch off per host, HTTP/2 and, if you like, HTTP/3 just work.
- **Certificates:** Let’s Encrypt fetches and renews them. You upload your own.
- **Protection:** 118 AI crawlers and 44 scrapers, known attacks, a limit for requests and a check in the browser. Whoever keeps trying is blocked.
- **Cloudflare:** Switch it on per host and the real IP address of the visitors counts. If you like, nobody gets in past Cloudflare.
- **Search engines:** Google, Bing and four more always get through. Those who only claim the name are found out.
- **Error pages:** 502, 503, maintenance and more, in German and English, with your logo and your texts or entirely with your own HTML.
- **Access lists:** Only certain networks, people with a password, or both.
- **Streams:** Forward whole TCP ports, for example for databases or games.
- **Templates:** Enter Nextcloud, Home Assistant, Jellyfin and many others with one click, save your own.
- **Monitoring:** Requests live, second by second. Plus CPU, memory, disk and network with warnings and metrics for Prometheus.
- **Privacy:** Keep requests in full, censored or not at all, for all hosts or per host, and only ever in memory.
- **Performance:** Measure at the push of a button what your server can do.
- **Signing in:** Passkeys, a second factor and GitHub, Google, Discord or your own service with OpenID Connect.
- **Log and accounts:** See who changed what, and separate who may manage and who may only look.

Not included yet are wildcard certificates from Let’s Encrypt and streams over UDP.

## Fast

HAProxy forwards the traffic, Fairway only manages it. Over HTTPS it handles twice as many small requests per core as nginx with the settings of the NginxProxyManager. A change to a host applies after a few milliseconds, without a restart and without a single connection breaking off.

| HTTPS, 1 KB, computing time per request          |       |
| ------------------------------------------------ | ----: |
| Fairway                                          | 44 µs |
| Fairway with all protection                      | 78 µs |
| nginx as in the NginxProxyManager, no protection | 91 µs |

Measured on one core of a virtual server. All values, including those where a hand-tuned nginx is faster, are under [Performance](docs/en/performance.md).

## Installation

You need a Linux server and a domain that points to it. One command does the rest:

```sh
curl -fsSL https://raw.githubusercontent.com/MaximilianGT500/fairway/main/install.sh | sudo bash -s -- --lang en
```

The script checks your server, sets up Docker if it is missing and starts Fairway. If it finds an NginxProxyManager, it offers to take it over. At the end it shows you the address and a setup code.

### With Docker Compose

```sh
curl -fsSLO https://raw.githubusercontent.com/MaximilianGT500/fairway/main/compose.yaml
docker compose up -d
docker compose logs fairway
```

### Just looking

In the browser it works without installing anything, in the [demo](https://lunoxia-studio.de/fairway/demo/). You can even read your own NginxProxyManager there and see what would become of it. The file stays in your browser. On your computer you start Fairway with made-up hosts and real traffic:

```sh
docker run --rm -p 8098:8098 ghcr.io/maximiliangt500/fairway node server/index.ts --demo
```

All ways, also without Docker, are in the [installation guide](docs/en/installation.md).

## Guides

| Guide                                                  | What it covers                                                            |
| ------------------------------------------------------ | ------------------------------------------------------------------------- |
| [Installation](docs/en/installation.md)                | Script, Docker Compose, without Docker, the first host, Cloudflare, IPv6  |
| [The .env explained](docs/en/env.md)                   | Ready-made examples, every variable, common mistakes                      |
| [Protection](docs/en/protection.md)                    | Bots, AI crawlers, the check in the browser, blocking and where it ends   |
| [Error pages](docs/en/error-pages.md)                  | Which there are, how to adjust them, HTML of your own, maintenance        |
| [Moving from the NginxProxyManager](docs/en/moving.md) | On the same server, in the browser, from another server and back          |
| [Signing in](docs/en/signing-in.md)                    | Passkeys, second factor, GitHub, Google, Discord and OpenID Connect       |
| [Monitoring](docs/en/monitoring.md)                    | Live requests, privacy mode, values of the server, WebSockets, Prometheus |
| [Operations](docs/en/operations.md)                    | Updating, backing up, moving, forgotten password, locked out              |
| [Performance](docs/en/performance.md)                  | All measurements, how they were made and how to measure yourself          |

The [development guide](docs/entwicklung.md) and the [changelog](CHANGELOG.md) are in German.

## Security and data

Everything stays in one file on your server. Fairway does not store single visits, the most recent ones only stay in memory. The check in the browser and the error pages work without third-party services. The [SECURITY.md](SECURITY.md) has more on that and on how to report a vulnerability privately, with a short section in English.

## Contributing

Bugs and ideas are welcome in the [issues](https://github.com/MaximilianGT500/fairway/issues), pull requests too. English is fine.

## License

[MIT](LICENSE). Fairway is an independent project and is not affiliated with HAProxy, nginx, the NginxProxyManager, Let’s Encrypt or Cloudflare.
