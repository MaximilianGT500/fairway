# Operations

- [The command `fairway`](#the-command-fairway)
- [Updating](#updating)
- [Backing up and restoring](#backing-up-and-restoring)
- [Moving to another server](#moving-to-another-server)
- [Forgotten password](#forgotten-password)
- [Locked yourself out](#locked-yourself-out)
- [What Fairway stores and for how long](#what-fairway-stores-and-for-how-long)
- [Log](#log)
- [Removing it](#removing-it)

## The command `fairway`

The [installation script](installation.md#with-the-installation-script) sets it up. All commands need `sudo`.

| Command                     | What it does                                                              |
| --------------------------- | ------------------------------------------------------------------------- |
| `fairway status`            | Show state, version and address, also whether there is an update          |
| `fairway logs`              | Follow the log, stop with Ctrl+C                                          |
| `fairway start`             | Start Fairway                                                             |
| `fairway stop`              | Stop Fairway                                                              |
| `fairway restart`           | Restart Fairway                                                           |
| `fairway env`               | Open, check and apply the [`.env`](env.md)                                |
| `fairway update`            | Back up the data and update to the newest version                         |
| `fairway import [folder]`   | [Take over an NginxProxyManager](moving.md)                               |
| `fairway domain <name>`     | Make the interface reachable at a domain                                  |
| `fairway backup [folder]`   | Back up the data while Fairway keeps running                              |
| `fairway restore <file>`    | Restore a backup                                                          |
| `fairway code`              | Show the setup code for the first account                                 |
| `fairway users`             | Show all accounts                                                         |
| `fairway password <e-mail>` | Reset a forgotten password                                                |
| `fairway second <e-mail>`   | Switch off the [second factor](signing-in.md#second-factor) of an account |
| `fairway unban [address]`   | Show blocked addresses or release one                                     |
| `fairway uninstall`         | Remove Fairway, the data stays                                            |

Without the script the container has the same commands for accounts, backups and blocks, for example `docker compose exec fairway fairway users`.

## Updating

```sh
sudo fairway update
```

The command first backs up your data to `/opt/fairway/backups` and keeps the last three backups. Then it downloads the new image and restarts Fairway. Your hosts are not reachable for a few seconds meanwhile.

With Docker Compose alone it takes two commands:

```sh
docker compose pull
docker compose up -d
```

The database adapts itself at startup. After that you only get back to an older version with a backup. The [changelog](../../CHANGELOG.md) says what changed, in German.

## Backing up and restoring

```sh
sudo fairway backup
```

The backup goes to `/opt/fairway/backups`, or into the folder you name behind it. It holds all hosts, accounts, settings and certificates with their private keys, plus your `.env`. Keep the file as safe as a password.

This entry in `sudo crontab -e` makes a backup every night at three:

```
0 3 * * * /usr/local/bin/fairway backup >/dev/null
```

This is how you go back:

```sh
sudo fairway restore /opt/fairway/backups/fairway-2026-12-24-120000.tar.gz
```

Fairway stops briefly for that, checks the backup and starts again with its state. If something is wrong with the file, it keeps running with the current one.

## Moving to another server

1. Make a backup on the old server with `sudo fairway backup`.
2. Install Fairway on the new one and restore the backup there.
3. Change the DNS records.

The certificates move along and are valid on the new server right away.

## Forgotten password

```sh
sudo fairway password emi@example.com
```

The command sets a new password, shows it and signs out all devices of this account. `sudo fairway users` shows which accounts there are.

If the phone with the second factor is gone and no backup code is left, `sudo fairway second emi@example.com` helps.

## Locked yourself out

If the [protection](protection.md#blocking) caught you, release your address on the server:

```sh
sudo fairway unban 198.51.100.23
```

Without an address the command shows all blocks. Then enter your network under **Schutz › Ausnahmen** so it does not happen again.

## What Fairway stores and for how long

Everything is in the folder `data` next to the `compose.yaml`, so in `/opt/fairway/data` with the installation script. The database is a single file, `fairway.db`, with SQLite. The folder belongs to user 1000, which Fairway runs as in the container. Fairway does not use Docker volumes.

Do not copy `fairway.db` while Fairway is running, the latest changes might be missing. Use `sudo fairway backup` for that.

| What                                    | How long                                          |
| --------------------------------------- | ------------------------------------------------- |
| Hosts, accounts, settings, certificates | Until you delete them                             |
| Numbers per host in 5-minute steps      | 2 days                                            |
| Numbers per host and hour               | 35 days                                           |
| Values of the server                    | 3 hours per minute, 8 days per quarter of an hour |
| Sign-ins with browser and IP address    | 30 days or until signing out                      |
| Log of changes                          | The last 5,000 entries                            |
| Blocked addresses                       | Until the block ends                              |
| Checked addresses of search engines     | 7 days                                            |
| Single requests                         | Only in memory, the most recent ones              |

Fairway keeps single requests censored or not at all if you like, see [privacy mode](monitoring.md#privacy-mode).

## Log

```sh
sudo fairway logs
```

This shows what Fairway and HAProxy report, but no single visits. Docker keeps at most 30 MB of it.

## Removing it

```sh
sudo fairway uninstall
```

The command removes the container and itself. Your data stays until you delete it with the commands it shows at the end.
