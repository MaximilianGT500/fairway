# Moving from the NginxProxyManager

Fairway reads your NginxProxyManager and takes over hosts, redirects, blocked hosts, streams, access lists and certificates. You see beforehand what becomes of them. Fairway changes nothing in the NginxProxyManager itself.

- [On the same server](#on-the-same-server)
- [In the browser](#in-the-browser)
- [From another server](#from-another-server)
- [What comes along](#what-comes-along)
- [What you should check](#what-you-should-check)
- [Going back](#going-back)

## On the same server

1. Install Fairway with the [script](installation.md#with-the-installation-script). It notices that the NginxProxyManager uses ports 80 and 443 and starts Fairway next to it.
2. Say yes when the script asks whether to take everything over. Later it works with:

   ```sh
   sudo fairway import
   ```

3. Read the list. Next to every host you see what changes. These notes are in German.
4. Confirm. Fairway takes everything over and joins the same Docker networks as the NginxProxyManager, so it reaches your services by their name.
5. Confirm the switch. Fairway stops the NginxProxyManager and takes ports 80 and 443 itself. That takes a few seconds.

If Fairway does not come up, the NginxProxyManager starts again at once and everything runs as before.

## In the browser

Open **Hosts › Importieren**.

- **Mit einer Datei:** Take the file `database.sqlite` from the folder `data`. If the certificates should come along, pack both folders and upload the archive:

  ```sh
  sudo tar -czf npm.tar.gz data letsencrypt
  ```

- **Über die Adresse:** Enter address, e-mail and password of your NginxProxyManager, for example `http://192.0.2.10:81`. This also works if it stores its data in MySQL or PostgreSQL. Fairway only uses the credentials for this one request.

Then you choose what comes along. If a stream needs a port that Docker does not publish yet, Fairway tells you.

## From another server

Pack the two folders on the old server, copy the archive and read it:

```sh
sudo fairway import npm.tar.gz
```

Then change the DNS records. The certificates that came along are valid right away, so your visitors do not notice the switch.

## What comes along

| NginxProxyManager          | Fairway                                                                |
| -------------------------- | ---------------------------------------------------------------------- |
| Proxy Host                 | Host, kind **An ein Ziel**                                             |
| Redirection Host           | Host, kind **Umleiten**                                                |
| 404 Host                   | Host, kind **Sperren**                                                 |
| Stream                     | Stream, only the part over TCP                                         |
| Access List                | Access list with the same networks, names and passwords                |
| Custom Location            | Targets of its own for paths                                           |
| Block Common Exploits      | Bekannte Angriffe abweisen                                             |
| Cache Assets               | Bilder, Skripte und Stile zwischenspeichern                            |
| Websockets Support, HTTP/2 | Always on                                                              |
| Force SSL, HSTS            | Immer HTTPS, HSTS                                                      |
| SSL Certificate            | Comes along and stays valid. Fairway fetches its own before it expires |
| Default Site               | Answer for unknown domains                                             |
| Audit Log, users           | Stay behind                                                            |

Fairway points the host for the interface of the NginxProxyManager to its own interface. Afterwards you find Fairway at the old address.

## What you should check

- **Your own nginx lines from “Advanced”** are only partly understood. What does not matter or happens anyway is dropped. If Fairway does not know a line, it takes the host over switched off and shows you the line. That way nothing is open that was protected before.
- **Certificates through DNS** are renewed through port 80. So the domain has to be reachable from the internet. Let’s Encrypt cannot check wildcards like `*.example.com` that way, such a certificate stays valid until it expires and has to be replaced then.
- **Paths that were rewritten** go to the target unchanged. Fairway does not change paths.
- **Streams over UDP** do not work, HAProxy cannot forward them.
- **Services at `127.0.0.1`** are in another container than before when using Docker. Use `host.docker.internal` for them.

If you read the same NginxProxyManager again, Fairway recognises what is already there and only offers the rest.

## Going back

The NginxProxyManager stays on the server, stopped and with all its data. This is how it takes the visitors again:

```sh
sudo fairway stop
sudo docker start nginx-proxy-manager
```

`fairway import` showed you the exact name of its container. When switching, Fairway turned off that it starts by itself after a reboot. If you want that back, run `sudo docker update --restart=unless-stopped` with its name.
