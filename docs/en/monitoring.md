# Monitoring

- [Live requests](#live-requests)
- [Privacy mode](#privacy-mode)
- [Values of the server](#values-of-the-server)
- [Warnings](#warnings)
- [WebSockets](#websockets)
- [Prometheus and Grafana](#prometheus-and-grafana)

## Live requests

Under **Anfragen** a chart shows every second of the last two minutes: answered, refused or failed. **Anhalten** freezes it so you can look at a peak. The same chart is in the **Übersicht** if you choose **Live** there.

## Privacy mode

Below the chart are the most recent requests. Fairway only keeps them in memory, never on the disk. How much of them remains is up to you, under **Einstellungen › Datenschutz** for all hosts and differently for each host if you like:

| Choice          | What is kept                                                                                                                                                   |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Vollständig** | Everything, with the whole IP address                                                                                                                          |
| **Zensiert**    | `203.0.113.x` instead of the whole address, with IPv6 only the `/48`. Parameters, email addresses and parts from 24 characters on are removed from the request |
| **Gar nicht**   | Nothing. Charts and counters go on, they only know amounts                                                                                                     |

The proxy already shortens everything, so the rest never reaches the memory. If you make it stricter, what was already there is gone too.

The [protection](protection.md#what-is-stored) still needs whole addresses for blocks and for checking search engines. The services behind Fairway get the IP address of the visitor as always and write their own logs.

## Values of the server

The page **Server** shows CPU, memory, disk, network and temperature, live or for the last hour, day and week.

- CPU and memory apply to the whole server, even if Fairway runs in Docker.
- For the disk, it is the one that holds the data of Fairway.
- For the network, only what passes through Fairway counts in Docker.
- The temperature is missing on many rented servers because there is no sensor.

## Warnings

If things get tight, it says so in the **Übersicht** under **Braucht dich**: from 90 % CPU on average over the last five minutes, from 95 % memory and from 90 % disk. You change the limits under **Einstellungen › Warnungen**, 0 switches one off.

## WebSockets

WebSockets just work, over HTTP/1.1 and HTTP/2. You set two things for each host:

- **WebSockets erlauben**: If off, whoever wants to open one gets the answer 403. Normal requests continue.
- **Stille Verbindungen trennen nach**: If nothing at all arrives for that long, Fairway disconnects. The default is two hours, the maximum is one week.

How many are open right now is shown at the host, in the overview and under **Anfragen**.

## Prometheus and Grafana

Under **Einstellungen › Messwerte für Prometheus** click **Einschalten**. Fairway shows you the key once, together with the finished entry for `prometheus.yml`:

```yaml
scrape_configs:
  - job_name: fairway
    authorization:
      credentials: YOUR_KEY
    static_configs:
      - targets: ['fairway.example.com']
    scheme: https
```

If Prometheus runs as a container in the network `fairway`, the target `fairway:8098` without `scheme` works too.

| Metric                                                       | What it counts                                                 |
| ------------------------------------------------------------ | -------------------------------------------------------------- |
| `fairway_up`                                                 | 1 if the proxy is running                                      |
| `fairway_requests_total`                                     | Requests, separated by `answer`: `good`, `refused` or `failed` |
| `fairway_host_requests_total`                                | The same per host                                              |
| `fairway_host_up`                                            | 1 if the target of a host answers                              |
| `fairway_websockets`, `fairway_host_websockets`              | Open WebSockets, in total and per host                         |
| `fairway_connections`, `fairway_bytes_total`                 | Open connections and transferred bytes                         |
| `fairway_proxy_busy_ratio`                                   | How busy the proxy is, from 0 to 1                             |
| `fairway_certificate_expiry_seconds`                         | When a certificate expires, as Unix time                       |
| `fairway_machine_cpu_ratio`, `fairway_machine_load1`         | CPU usage and load of the server                               |
| `fairway_machine_memory_bytes`, `fairway_machine_disk_bytes` | Memory and disk, `state` is `used` or `total`                  |
| `fairway_machine_heat_celsius`                               | Temperature, if there is a sensor                              |

The counters ending in `_total` start at zero again after a restart of Fairway, Prometheus copes with that.
