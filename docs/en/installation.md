# Installation

Fairway runs as a single container on your server. It then takes visitors on ports 80 and 443, sends them to your services and takes care of the certificates.

- [What you need](#what-you-need)
- [With the installation script](#with-the-installation-script)
- [With Docker Compose](#with-docker-compose)
- [From source](#from-source)
- [Without Docker](#without-docker)
- [Just looking](#just-looking)
- [The first start](#the-first-start)
- [Reaching your services](#reaching-your-services)
- [The interface at a domain of its own](#the-interface-at-a-domain-of-its-own)
- [Streams](#streams)
- [HTTP/3](#http3)
- [IPv6](#ipv6)
- [Behind Cloudflare](#behind-cloudflare)
- [Behind another proxy](#behind-another-proxy)
- [If something does not work](#if-something-does-not-work)

The interface is in German. The names of buttons and pages in this guide are therefore the German ones.

## What you need

| What   | How much                                                                                                                |
| ------ | ----------------------------------------------------------------------------------------------------------------------- |
| Server | Linux on `amd64` or `arm64`                                                                                             |
| Memory | About 250 MB                                                                                                            |
| Docker | Compose 2.24 or newer. If Docker is missing, the script sets it up.                                                     |
| Ports  | 80 and 443, free and reachable from the internet. If an NginxProxyManager still runs there, [it moves over](moving.md). |
| Domain | At least one whose DNS record points to the server                                                                      |

## With the installation script

```sh
curl -fsSL https://raw.githubusercontent.com/MaximilianGT500/fairway/main/install.sh | sudo bash
```

This is what the script does:

1. It checks architecture, memory, disk space and Docker. If Docker is missing, it asks whether to run the official script from get.docker.com.
2. It asks for a domain for the interface. Without a domain you only reach it on the server itself.
3. It looks whether ports 80 and 443 are free. If an NginxProxyManager uses them, Fairway starts next to it on other ports first.
4. It puts the files into `/opt/fairway`, downloads the image, starts Fairway and waits until it answers.
5. If it found an NginxProxyManager, it offers to take over its hosts, access lists, streams and certificates.
6. It shows you the address and the setup code.

Everything it does is written to `/var/log/fairway-install.log`. If you want to read the script first, download it and run it afterwards:

```sh
curl -fsSLO https://raw.githubusercontent.com/MaximilianGT500/fairway/main/install.sh
less install.sh
sudo bash install.sh
```

### Options

With options the script asks no questions:

```sh
curl -fsSL https://raw.githubusercontent.com/MaximilianGT500/fairway/main/install.sh | sudo bash -s -- --lang en --domain fairway.example.com --yes
```

| Option           | Meaning                                                           |
| ---------------- | ----------------------------------------------------------------- |
| `--lang CODE`    | Language of the script and the command `fairway`: `de` or `en`    |
| `--domain NAME`  | Domain for the interface. Fairway fetches the certificate itself. |
| `--http PORT`    | Port for visitors without HTTPS, 80 by default                    |
| `--https PORT`   | Port for visitors with HTTPS, 443 by default                      |
| `--port PORT`    | Port of the interface, 8098 by default                            |
| `--bind ADDRESS` | Address the interface listens on, `127.0.0.1` by default          |
| `--dir FOLDER`   | Installation folder, `/opt/fairway` by default                    |
| `--update`       | Update an existing installation                                   |
| `--check`        | Only check whether the server is suitable                         |
| `--yes`          | Ask nothing                                                       |

If you run the script a second time, it updates Fairway. Your data and your `.env` stay.

## With Docker Compose

```sh
mkdir fairway && cd fairway
curl -fsSLO https://raw.githubusercontent.com/MaximilianGT500/fairway/main/compose.yaml
docker compose up -d
docker compose logs fairway
```

The log contains the setup code. Your data ends up in the folder `data` next to it. You change ports and addresses in a `.env` next to `compose.yaml`, [the .env explained](env.md) has ready-made examples.

## From source

The script builds the image itself if it sits in the source code:

```sh
git clone https://github.com/MaximilianGT500/fairway.git /opt/fairway
sudo bash /opt/fairway/install.sh
```

By hand it works with `docker compose up -d --build`.

## Without Docker

You need Node.js from 24.24 and HAProxy from 3.4. For the measurements in the interface you also need `wrk`. What many distributions ship is too old. [haproxy.org](https://www.haproxy.org/) links current packages.

```sh
npm ci
npm run build
npm start
```

Fairway then listens on ports 8000 and 8443, the interface is on 8098. For 80 and 443 you set `HTTP_PORT` and `HTTPS_PORT` in the `.env` and allow them for normal users:

```sh
sudo sysctl -w net.ipv4.ip_unprivileged_port_start=80
```

## Just looking

In the browser it works without installing anything, in the [demo](https://lunoxia-studio.de/fairway/demo/). On your computer you start Fairway with made-up hosts and real traffic:

```sh
docker run --rm -p 8098:8098 ghcr.io/maximiliangt500/fairway node server/index.ts --demo
```

Then open `http://localhost:8098` and sign in with `emi@example.com` and `demo-passwort`. When you stop it, everything is gone again.

## The first start

1. Open the address the script showed you, otherwise `http://localhost:8098`.
2. Enter the setup code and create your account. `sudo fairway code` shows the code as well.
3. Open **Hosts › Host anlegen**.
4. Enter the domain, for example `app.example.com`, and as the target the name or IP address and the port of your service.
5. Click **Host anlegen**.

For well-known apps such as Nextcloud, Home Assistant or Jellyfin, choose a **Vorlage** (template) first. It fills in the port and suitable settings and tells you what to change in the app. **Als Vorlage speichern** keeps a finished host for next time.

The host is reachable right away. The certificate follows shortly after by itself, from then on `http://` leads to `https://`. Fairway renews it as soon as a third of its lifetime is left.

Without a domain the interface is deliberately only open on the server itself. From your computer you get there through an SSH tunnel, then the address from step 1 works there too:

```sh
ssh -L 8098:127.0.0.1:8098 emi@server.example.com
```

## Reaching your services

**Other containers** are reachable by their name if they are in the same Docker network. Attach the service to the network `fairway` for that. You then no longer have to publish its port.

```yaml
services:
  webapp:
    image: ghcr.io/example/webapp
    networks:
      - fairway

networks:
  fairway:
    external: true
```

As the target you enter `webapp` and the port inside the container.

**Services on the server itself** are reachable with `0.0.0.0` as the target, even if Fairway runs in Docker. In that case they have to listen on all addresses, because `127.0.0.1` on the server cannot be reached from a container. If a firewall blocks the way, open it, for port 3000 for example with `sudo ufw allow from 172.16.0.0/12 to any port 3000 proto tcp`.

**Other devices in the network** are entered with their IP address.

**Services that only speak HTTPS themselves** get `https` as the target. A self-signed certificate is fine as long as you do not have it checked.

## The interface at a domain of its own

Fairway serves its own interface, with a certificate and without a tunnel:

```sh
sudo fairway domain fairway.example.com
```

You get the same by hand with a host that has `127.0.0.1` and port `8098` as its target. Best choose an access list under **Wer darf hinein** that only allows your own network.

## Streams

A stream forwards a whole port, for services that do not speak HTTP. In Docker you also have to publish the port. Put a `compose.override.yaml` next to `compose.yaml` for that:

```yaml
services:
  fairway:
    ports:
      - 25565:25565
```

Then run `docker compose up -d` and create the stream under **Streams**. Streams only work over TCP, HAProxy cannot forward UDP.

## HTTP/3

1. Allow UDP on port 443 in the firewall. `compose.yaml` already publishes it.
2. Turn on **Einstellungen › Verbindungen › HTTP/3**.

Browsers switch by themselves on the next visit. HTTP/3 helps with bad mobile connections, but costs more computing time on the server than HTTP/2.

## IPv6

If a domain has an AAAA record but the Docker network has no IPv6, Fairway only sees the address of Docker for these visitors. An access list that allows private networks such as `172.16.0.0/12` would let them all in, and Fairway would not recognise blocked addresses either. So turn on IPv6 for the network as well, in `compose.override.yaml`:

```yaml
networks:
  default:
    enable_ipv6: true
```

This needs Docker 27 or newer. The network has to be created again once, so stop the other containers attached to it first and then run:

```sh
docker compose down
docker compose up -d
```

## Behind Cloudflare

If the DNS record of a domain is set to **Proxied** at Cloudflare, every request comes from Cloudflare and no longer from the visitor. Then choose under **Cloudflare davor** in the host:

- **Ja**: Fairway takes the real IP address of the visitor and whether they came over HTTPS. This applies to requests, blocks, limits, access lists and the service behind it.
- **Ja, nur darüber**: The same, and whoever bypasses Cloudflare and comes straight to your server is turned away. Only the networks under **Schutz › Ausnahmen** still may.

Fairway only believes such claims from the [networks of Cloudflare](https://www.cloudflare.com/ips/). It removes them from everyone else, so that your service does not fall for forged ones either. The list of networks is built in. As long as a host uses the switch, Fairway fetches the current one from `www.cloudflare.com` once a day. If you forget the switch, the **Übersicht** says so after a few requests.

**Certificate**: The easiest way is to create an origin certificate at Cloudflare, upload it under **Zertifikate**, choose **Eigenes Zertifikat** in the host and set **SSL/TLS** at Cloudflare to **Full (strict)**. Let’s Encrypt works too. If **Always Use HTTPS** is on at Cloudflare, turn it off until the first certificate is there. Renewing works with it afterwards.

**Tunnel**: With `cloudflared` the requests come from your own network. Enter the network of the tunnel under **Einstellungen › Vorgeschaltete Proxys**, you do not need the switch in the host then.

**IPv6**: If the DNS record also has an IPv6 address, the Docker network needs [IPv6](#ipv6) as well. Otherwise Fairway only sees the address of Docker and does not recognise Cloudflare.

## Behind another proxy

If a proxy of your own sits in front of Fairway, all visitors seem to come from there. Enter its network under **Einstellungen › Vorgeschaltete Proxys**. Only from these addresses does Fairway take the real IP address from `X-Forwarded-For`, it discards all other claims. Without this entry the [protection](protection.md) would block the whole proxy instead of a single attacker.

## If something does not work

- **“Let’s Encrypt erreicht app.example.com nicht auf Port 80”**: Does the domain really point to this server, and is port 80 open in the firewall and the router? Then click **Jetzt versuchen** under **Zertifikate**.
- **“port is already allocated” when starting**: Another program uses port 80 or 443, often a web server or the old proxy. `sudo ss -ltnp 'sport = :80'` shows which one.
- **Visitors see “The service cannot be reached right now”**: Fairway does not get to the target. The reason is shown under **Hosts**. In Docker the shared network is usually missing.
- **An app no longer gets through**: Maybe the check holds it up. **Anfragen** shows the reason, [paths without the check](protection.md#apps-and-interfaces) let it through again.
- **Everyone sees an error page with the reason “Only via Cloudflare”**: The DNS record is not set to **Proxied** at Cloudflare, or the Docker network lacks [IPv6](#ipv6).
- **You are blocked yourself**: `sudo fairway unban` shows all blocked addresses, with an address behind it the command releases it.
- **Forgotten password**: `sudo fairway password emi@example.com` sets a new one and shows it.
- **Something else**: `sudo fairway logs` shows what Fairway reported last. You can open an [issue](https://github.com/MaximilianGT500/fairway/issues) with that, English is fine.

Without the installation script the commands look like this: `docker compose exec fairway fairway users`.
