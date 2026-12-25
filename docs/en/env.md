# The `.env` explained

The `.env` is a small text file next to `compose.yaml`. It only contains what Fairway has to know at startup, above all the ports. Hosts, certificates, protection and everything else is set up in the browser.

- [Do I need it at all?](#do-i-need-it-at-all)
- [How to change it](#how-to-change-it)
- [Ready-made examples](#ready-made-examples)
- [All variables](#all-variables)
- [Common mistakes](#common-mistakes)
- [Without Docker](#without-docker)

## Do I need it at all?

- **You used the installation script:** Then it already exists, filled in under `/opt/fairway/.env`. There is nothing to do.
- **Ports 80, 443 and 8098 are free:** Then Fairway also runs without this file.
- **You want other ports, a fixed version or another time zone:** Then you need a few lines.

## How to change it

With the installation script it is one command. It opens the file, checks it after saving and starts Fairway with the new values:

```sh
sudo fairway env
```

By hand it takes three steps:

```sh
cp .env.en.example .env
nano .env
docker compose up -d
```

`docker compose restart` is not enough. It restarts Fairway but does not read the `.env` again.

The template [`.env.en.example`](../../.env.en.example) explains every line in place.

## Ready-made examples

### Trying it next to another proxy

Fairway runs on ports of its own, the current proxy stays as it is. There are no certificates from Let’s Encrypt yet this way, port 80 has to be reachable for that.

```ini
HTTP_PORT=8000
HTTPS_PORT=8443
```

### Opening the interface in your home network

You then reach it from every device in the network at `http://IP-of-the-server:8098`. Do not do this on a server on the internet, without HTTPS your password travels in plain text.

```ini
FAIRWAY_BIND=0.0.0.0
```

### Staying with a version

`1` takes all fixes and new features of version 1, `1.0.0` never changes.

```ini
FAIRWAY_TAG=1
```

### A certificate authority of your own

Any authority that speaks ACME with the check over HTTP works, for example step-ca.

```ini
ACME_DIRECTORY=https://ca.example.com/acme/acme/directory
```

## All variables

| Variable           | Default         | Meaning                                                                       |
| ------------------ | --------------- | ----------------------------------------------------------------------------- |
| `HTTP_PORT`        | `80`            | Port for visitors without HTTPS, Let’s Encrypt checks through it as well      |
| `HTTPS_PORT`       | `443`           | Port for visitors with HTTPS and HTTP/3                                       |
| `FAIRWAY_PORT`     | `8098`          | Port of the interface on your server                                          |
| `FAIRWAY_BIND`     | `127.0.0.1`     | Who reaches the interface: only the server itself, or everyone with `0.0.0.0` |
| `FAIRWAY_LANGUAGE` | `de`            | Language of the commands on the server, `de` or `en`. The interface is German |
| `FAIRWAY_TAG`      | `latest`        | Which version of the image runs                                               |
| `TZ`               | `Europe/Berlin` | Time zone for the log                                                         |
| `ACME_DIRECTORY`   | Let’s Encrypt   | Another certificate authority                                                 |
| `COMPOSE_FILE`     | `compose.yaml`  | Which Compose files apply. The [move](moving.md) adds its own here            |

## Common mistakes

- **Spaces around the equals sign:** `HTTP_PORT = 80` does not work, `HTTP_PORT=80` is right.
- **Only ran `restart`:** The new values apply after `docker compose up -d`.
- **Changed port 443 and links lead nowhere:** Browsers always open `https://` on port 443. Another port only helps while your router or another proxy forwards it.

## Without Docker

If you start Fairway with `npm start`, it reads the `.env` in the same folder. Instead of `FAIRWAY_PORT` and `FAIRWAY_BIND` these values apply:

| Variable      | Default     | Meaning                                                                            |
| ------------- | ----------- | ---------------------------------------------------------------------------------- |
| `HOST`        | `127.0.0.1` | Address the interface listens on                                                   |
| `PORT`        | `8098`      | Port of the interface                                                              |
| `HTTP_PORT`   | `8000`      | Port for visitors without HTTPS                                                    |
| `HTTPS_PORT`  | `8443`      | Port for visitors with HTTPS                                                       |
| `DATA_DIR`    | `data`      | Folder for the database, the certificates and the HAProxy configuration            |
| `HAPROXY_BIN` | `haproxy`   | Path to the program if it is not simply called `haproxy`                           |
| `KEEP_PROXY`  |             | With `1`, HAProxy keeps running when you stop Fairway and is taken over afterwards |
