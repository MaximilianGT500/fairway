# Performance

- [Result](#result)
- [What the protection costs](#what-the-protection-costs)
- [Why HAProxy](#why-haproxy)
- [What makes Fairway fast](#what-makes-fairway-fast)
- [Changes while running](#changes-while-running)
- [How it was measured](#how-it-was-measured)
- [What the numbers do not say](#what-the-numbers-do-not-say)
- [Measuring it yourself](#measuring-it-yourself)

## Result

Over HTTPS, Fairway handles twice as many small requests per core as nginx with the settings of the NginxProxyManager and needs only half the computing time for each of them. Even with all of the protection in front, it stays below their value without protection.

Requests per second on a single core, more is better:

| Case                                      | Fairway | nginx as in the NginxProxyManager | nginx, tuned | HAProxy without extras |
| ----------------------------------------- | ------: | --------------------------------: | -----------: | ---------------------: |
| HTTP, 13 bytes, 64 connections            |  20,870 |                            13,246 |       49,390 |                 41,757 |
| HTTPS, 1 KB, 64 connections               |  21,276 |                            10,463 |       26,112 |                 32,578 |
| HTTPS, 1 MB, 16 connections               |     580 |                               401 |          751 |                    610 |
| HTTPS, a new connection for every request |   1,675 |                             1,436 |        1,639 |                  1,618 |

Computing time of the proxy per request, less is better:

| Case                                      |    Fairway | nginx as in the NginxProxyManager | nginx, tuned | HAProxy without extras |
| ----------------------------------------- | ---------: | --------------------------------: | -----------: | ---------------------: |
| HTTP, 13 bytes, 64 connections            |    47.6 µs |                           73.8 µs |      20.0 µs |                23.8 µs |
| HTTPS, 1 KB, 64 connections               |    44.0 µs |                           90.7 µs |      37.6 µs |                29.8 µs |
| HTTPS, 1 MB, 16 connections               | 1,633.9 µs |                        2,482.9 µs |   1,173.4 µs |             1,610.2 µs |
| HTTPS, a new connection for every request |   406.2 µs |                          692.1 µs |     596.5 µs |               383.4 µs |

The slowest of a hundred requests took 4.8 ms in Fairway for HTTPS with 1 KB, and 8.2 ms with the settings of the NginxProxyManager. There were no errors in any case.

**1,000 hosts** cost nothing: 21,136 requests per second over HTTP and 21,981 over HTTPS, the difference to one host is noise.

Tuned by hand, nginx and HAProxy are faster than Fairway with small requests. But then they only know one host and write nothing down. For the difference you get the lookup of the host, the numbers in the interface, the page **Anfragen**, compression and headers a visitor cannot forge.

## What the protection costs

Only hosts that have it turned on pay for it. Measured over HTTPS with 1 KB and all headers a browser sends:

| Host                                     | Requests per second | Computing time per request |
| ---------------------------------------- | ------------------: | -------------------------: |
| Without protection                       |              22,378 |                    43.6 µs |
| Known attacks turned away                |              18,056 |                    54.4 µs |
| Everything on, visitor passed the check  |              12,154 |                    78.2 µs |
| Everything on, AI crawler is turned away |              20,925 |                    46.6 µs |

So turning away a bot costs about as much as a normal request, and your service does not notice it at all.

## Why HAProxy

The choice was between HAProxy, nginx, Pingora, Caddy and a proxy of our own in Go. This first round ran on another server, once and without fine-tuning. So it only gives an idea and cannot be compared with the tables above. Computing time per request:

| Proxy               | HTTP, 13 bytes | HTTPS, 1 KB | New HTTPS connection |
| ------------------- | -------------: | ----------: | -------------------: |
| nginx 1.31          |        17.3 µs |     23.5 µs |             563.1 µs |
| HAProxy 3.5, AWS-LC |        21.6 µs |     27.4 µs |             214.1 µs |
| HAProxy 3.4, AWS-LC |        26.1 µs |     50.4 µs |             232.8 µs |
| Pingora 0.9         |        52.4 µs |           – |                    – |
| Go, `net/http`      |        75.6 µs |           – |                    – |
| Caddy 2.11          |       117.2 µs |    110.5 µs |             561.2 µs |

nginx and HAProxy were clearly ahead, and level once tuned. Three things spoke for HAProxy:

1. **It changes while running.** It takes new hosts, certificates and access lists through a socket. nginx has to reload every time.
2. **New encrypted connections are cheap.** With AWS-LC it needs much less computing time for them than nginx with OpenSSL, and those are what is expensive in everyday use.
3. **It measures itself.** Requests, errors and response times per host come from HAProxy, without evaluating log files.

Fairway uses the 3.4 series because it gets fixes until 2031.

## What makes Fairway fast

- **Traffic never goes through Node.js.** Fairway only manages, HAProxy alone forwards.
- **Connections to the targets stay open** and are reused for all visitors. The settings of the NginxProxyManager open a new one for every request.
- **Hosts are in a map in memory.** Whether you have three or a thousand changes nothing about the lookup.
- **Simple hosts take the short way.** Access lists, protection, paths and the cache are only checked where you turn them on. On protected hosts, too, inconspicuous visitors leave the rules as early as possible.
- **Fairway remembers passed checks.** The expensive calculation runs at most every 30 minutes for a visitor, in between a look into memory is enough.
- **Writing down happens in memory**, not on the disk. From 1,000 requests per second on, only every fiftieth. The numbers in the overview still count every single one.
- **Large answers** are passed on by the Linux kernel without a detour if nothing has to be encrypted or compressed.

## Changes while running

| What                                                | Result                                                             |
| --------------------------------------------------- | ------------------------------------------------------------------ |
| Create, change, delete a host, upload a certificate | Applies after 2 to 15 ms, without reloading                        |
| Change a stream or turn on HTTP/3                   | Reloads, takes 110 to 180 ms, open connections go on               |
| Changed the target 1,500 times under full load      | 317,004 requests, all answered (HAProxy 3.4.0, preview version)    |
| Killed the interface under load (preview version)   | 451,879 requests, all answered, the interface was back after 1.8 s |

## How it was measured

- Virtual server with two cores, Intel Xeon at 2.8 GHz, Linux 6.18
- One core belongs to the proxy, the other one to the load generator `wrk` and the target, a small program in C
- HAProxy 3.4.2 with AWS-LC 4.0.0, nginx 1.31.11 with OpenSSL 3.0.13
- Fairway 1.0.0 with its real settings, so with writing down and compression
- nginx as in the NginxProxyManager means: nginx 1.31.11 with the settings the NginxProxyManager 2.17.1 writes for a host, not its Docker image
- Five rounds of three seconds each, the value given is the median

## What the numbers do not say

- **On a server with little traffic you will not notice.** There your service decides the response time. The difference counts with many visitors at once or on small devices.
- **The values vary.** The server used for measuring shares its hardware with others, between two runs there were up to 25 percent.
- **The gap depends on the processor.** On another server at 2.1 GHz, a preview version without the protection even handled 2.7 times as many small requests over HTTP and 2.9 times as many over HTTPS as nginx with the settings of the NginxProxyManager.
- **With new connections the load generator slows things down**, it has to encrypt every connection itself. The computing time is what counts there, not the number.
- **The Docker image holds a newer version**, HAProxy 3.4.11. Version 3.4.2 was measured.
- **Real networks are missing.** Everything ran on one computer, without latency and without the network of Docker in between.

## Measuring it yourself

In the interface under **Leistung › Leistung messen**. Fairway then sends itself requests for five seconds and shows what your server can do. The load generator runs on the same server, so there is still room for visitors from outside.

You repeat the comparison above on Linux with at least two cores, HAProxy 3.4, `wrk`, a C compiler and optionally nginx:

```sh
npm ci
npm run leistung
```

You set the paths to your own versions with `HAPROXY_BIN` and `NGINX_BIN`, length and number of rounds with `npm run leistung -- runden=5 sekunden=10`.
