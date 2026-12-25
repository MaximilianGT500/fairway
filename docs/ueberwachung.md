# Überwachung

- [Anfragen live](#anfragen-live)
- [Datenschutzmodus](#datenschutzmodus)
- [Werte des Servers](#werte-des-servers)
- [Warnungen](#warnungen)
- [WebSockets](#websockets)
- [Prometheus und Grafana](#prometheus-und-grafana)

## Anfragen live

Unter **Anfragen** zeigt ein Diagramm jede Sekunde der letzten zwei Minuten: beantwortet, abgewiesen oder gescheitert. Mit **Anhalten** bleibt es stehen, damit du dir eine Spitze ansehen kannst. Dasselbe Diagramm gibt es in der **Übersicht**, wenn du dort **Live** wählst.

## Datenschutzmodus

Unter dem Diagramm stehen die jüngsten Anfragen. Fairway hält sie nur im Arbeitsspeicher, nie auf der Festplatte. Wie viel davon übrig bleibt, bestimmst du unter **Einstellungen › Datenschutz** für alle Hosts und bei jedem Host auf Wunsch anders:

| Auswahl         | Was festgehalten wird                                                                                                                            |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Vollständig** | Alles, mit ganzer IP-Adresse                                                                                                                     |
| **Zensiert**    | `203.0.113.x` statt der ganzen Adresse, bei IPv6 nur das `/48`. Aus der Anfrage fallen Parameter, E-Mail-Adressen und Teile ab 24 Zeichen heraus |
| **Gar nicht**   | Nichts. Diagramme und Zähler laufen weiter, sie kennen nur Mengen                                                                                |

Gekürzt wird schon im Proxy, das Ganze landet also gar nicht erst im Arbeitsspeicher. Stellst du es strenger ein, ist auch weg, was schon dastand.

Der [Schutz](schutz.md#was-gespeichert-wird) braucht für Sperren und die Prüfung von Suchmaschinen weiter ganze Adressen. Die Dienste hinter Fairway bekommen die IP-Adresse des Besuchers wie immer und schreiben ihre eigenen Protokolle.

## Werte des Servers

Die Seite **Server** zeigt Prozessor, Arbeitsspeicher, Festplatte, Netz und Temperatur, live oder für die letzte Stunde, den Tag und die Woche.

- Prozessor und Arbeitsspeicher gelten für den ganzen Server, auch wenn Fairway in Docker läuft.
- Bei der Festplatte zählt die, auf der die Daten von Fairway liegen.
- Beim Netz zählt in Docker nur, was durch Fairway läuft.
- Die Temperatur fehlt auf vielen gemieteten Servern, weil es dort keinen Fühler gibt.

## Warnungen

Wird es eng, steht das in der **Übersicht** unter **Braucht dich**: ab 90 % beim Prozessor im Schnitt der letzten fünf Minuten, ab 95 % beim Arbeitsspeicher und ab 90 % auf der Festplatte. Die Grenzen änderst du unter **Einstellungen › Warnungen**, mit 0 schaltest du eine aus.

## WebSockets

WebSockets laufen von selbst, über HTTP/1.1 und HTTP/2. Beim Host stellst du zwei Dinge ein:

- **WebSockets erlauben**: Aus bekommt, wer eine öffnen will, die Antwort 403. Normale Anfragen gehen weiter.
- **Stille Verbindungen trennen nach**: Kommt so lange gar nichts an, trennt Fairway. Voreingestellt sind zwei Stunden, höchstens geht eine Woche.

Wie viele gerade offen sind, steht beim Host, in der Übersicht und unter **Anfragen**.

## Prometheus und Grafana

Unter **Einstellungen › Messwerte für Prometheus** klickst du auf **Einschalten**. Fairway zeigt dir einmal den Schlüssel und den fertigen Eintrag für die `prometheus.yml`:

```yaml
scrape_configs:
  - job_name: fairway
    authorization:
      credentials: DEIN_SCHLÜSSEL
    static_configs:
      - targets: ['fairway.example.com']
    scheme: https
```

Läuft Prometheus als Container im Netz `fairway`, geht auch das Ziel `fairway:8098` ohne `scheme`.

| Messwert                                                     | Was er zählt                                                      |
| ------------------------------------------------------------ | ----------------------------------------------------------------- |
| `fairway_up`                                                 | 1, wenn der Proxy läuft                                           |
| `fairway_requests_total`                                     | Anfragen, getrennt nach `answer`: `good`, `refused` oder `failed` |
| `fairway_host_requests_total`                                | Dasselbe je Host                                                  |
| `fairway_host_up`                                            | 1, wenn das Ziel eines Hosts antwortet                            |
| `fairway_websockets`, `fairway_host_websockets`              | Offene WebSockets, insgesamt und je Host                          |
| `fairway_connections`, `fairway_bytes_total`                 | Offene Verbindungen und übertragene Bytes                         |
| `fairway_proxy_busy_ratio`                                   | Auslastung des Proxys, von 0 bis 1                                |
| `fairway_certificate_expiry_seconds`                         | Wann ein Zertifikat abläuft, als Unix-Zeit                        |
| `fairway_machine_cpu_ratio`, `fairway_machine_load1`         | Auslastung und Last des Servers                                   |
| `fairway_machine_memory_bytes`, `fairway_machine_disk_bytes` | Arbeitsspeicher und Festplatte, `state` ist `used` oder `total`   |
| `fairway_machine_heat_celsius`                               | Temperatur, wenn es einen Fühler gibt                             |

Die Zähler mit `_total` beginnen nach einem Neustart von Fairway wieder bei null, Prometheus kommt damit zurecht.
