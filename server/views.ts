import { readFileSync } from 'node:fs'
import type {
  AccessView,
  Bucket,
  EventLine,
  Host,
  HostView,
  MachineView,
  Note,
  Overview,
  Performance,
  Span,
  State,
  StreamView,
} from '../shared/types.ts'
import type { Control } from './control.ts'
import { MACHINE_SPANS, type MachineWatch } from './machine.ts'
import { withoutAnswer, type Sampler } from './sampler.ts'
import type { Store } from './store.ts'

const DAY = 24 * 3600

function memoryOf(process: string | undefined): number | null {
  try {
    return Number(/^VmRSS:\s+(\d+) kB/m.exec(readFileSync(`/proc/${process}/status`, 'utf8'))?.[1]) * 1024 || null
  } catch {
    return null
  }
}

const SPANS: Record<Span, { size: number; source: number; count: number }> = {
  hour: { size: 300, source: 300, count: 12 },
  day: { size: 3600, source: 3600, count: 24 },
  week: { size: 6 * 3600, source: 3600, count: 28 },
}

interface Sums {
  host_id: number
  requests: number
  failed: number
  ms: number
}

export interface ViewWorld {
  store: Store
  control: Control
  sampler: Sampler
  machine: MachineWatch
  facts: { version: string | null; library: string | null }
  running: () => boolean
}

export function createViews({ store, control, sampler, machine, facts, running }: ViewWorld) {
  const { certificates } = control
  const sums = () =>
    new Map(
      store
        .all<Sums>(
          'select host_id, sum(good + refused + failed) as requests, sum(failed) as failed, sum(ms) as ms from traffic where span = 3600 and at > ? group by host_id',
          Math.floor(Date.now() / 1000) - DAY,
        )
        .map((row) => [row.host_id, row]),
    )

  const missing = (name: string): State => ({
    tone: 'fail',
    title: 'Unbekanntes Ziel',
    detail: `Der Name ${control.names.real(name)} lässt sich nicht auflösen`,
  })

  const explained = (state: State, targets: string[]): State =>
    withoutAnswer(state) && targets.some(control.names.beyond)
      ? { ...state, detail: `${state.detail} Auf dem Server selbst muss er auf allen Adressen lauschen, nicht nur auf 127.0.0.1.` }
      : state

  const hostState = (host: Host, secure: State): State => {
    if (!host.enabled) return { tone: 'off', title: 'Ausgeschaltet' }
    if (host.pause) return { tone: 'wait', title: 'Wartung', detail: 'Besucher sehen die Seite für die Wartung' }
    const open: State = secure.tone === 'fail' && secure.title !== 'Abgelaufen' ? { ...secure, title: 'Kein Zertifikat' } : secure
    if (host.kind !== 'proxy') return open.tone === 'fail' ? open : { tone: 'ok', title: 'Aktiv' }
    if (host.target && !control.names.resolve(host.target.host)) return missing(host.target.host)
    const state = sampler.host(host.id) ?? { tone: 'wait' as const, title: 'Wird geprüft' }
    if (state.tone === 'fail') return explained(state, [host.target?.host ?? '', ...host.paths.map((path) => path.host)])
    return open.tone === 'fail' || open.tone === 'wait' ? open : state
  }

  const view = (host: Host, traffic = sums(), lists = accessNames()): HostView => {
    const secure = certificates.secure(host)
    const row = traffic.get(host.id)
    return {
      ...host,
      state: hostState(host, secure),
      secure,
      requests: row?.requests ?? 0,
      failures: row?.failed ?? 0,
      time: row && row.requests > 0 && host.kind === 'proxy' ? row.ms / row.requests : null,
      access: host.accessId === null ? null : (lists.get(host.accessId) ?? null),
      openSockets: sampler.openSockets(host.id),
    }
  }

  const accessNames = () =>
    new Map(store.all<{ id: number; name: string }>('select id, name from access').map(({ id, name }) => [id, name]))

  const hosts = () => {
    const traffic = sums()
    const lists = accessNames()
    return control
      .hosts()
      .map((host) => view(host, traffic, lists))
      .toSorted((a, b) => a.domains[0]!.localeCompare(b.domains[0]!, 'de'))
  }

  const streams = (): StreamView[] =>
    control.streams().map((stream) => {
      const seen = sampler.stream(stream.id)
      const state: State = !stream.enabled
        ? { tone: 'off', title: 'Ausgeschaltet' }
        : control.names.resolve(stream.host)
          ? explained(seen?.state ?? { tone: 'wait', title: 'Wird geprüft' }, [stream.host])
          : missing(stream.host)
      return { ...stream, state, connections: seen?.connections ?? 0 }
    })

  const buckets = (span: Span, hostId = 0): Bucket[] => {
    const { size, source, count } = SPANS[span]
    const end = Math.floor(Date.now() / 1000 / size) * size
    const start = end - (count - 1) * size
    const found = new Map(
      store
        .all<Bucket>(
          'select (at / ?) * ? as at, sum(good) as good, sum(refused) as refused, sum(failed) as failed from traffic where span = ? and host_id = ? and at >= ? group by 1',
          size,
          size,
          source,
          hostId,
          start,
        )
        .map((row) => [row.at, row]),
    )
    return Array.from({ length: count }, (_, index) => {
      const at = start + index * size
      return { good: 0, refused: 0, failed: 0, ...found.get(at), at: at * 1000 }
    })
  }

  const strain = (): Note[] => {
    const now = machine.now()
    if (!now) return []
    const { warnCpu, warnMemory, warnDisk } = store.settings()
    const share = (value: { used: number; total: number } | null) => (value && value.total > 0 ? (value.used / value.total) * 100 : 0)
    const over: [limit: number, value: number, title: string, detail: string][] = [
      [warnDisk, share(now.disk), 'Der Speicherplatz wird knapp', 'der Festplatte mit den Daten von Fairway sind belegt'],
      [warnMemory, share(now.memory), 'Der Arbeitsspeicher ist fast voll', 'des Arbeitsspeichers sind belegt'],
      [warnCpu, machine.pressure() * 100, 'Der Server ist stark ausgelastet', 'Auslastung im Schnitt der letzten fünf Minuten'],
    ]
    return over
      .filter(([limit, value]) => limit > 0 && value >= limit)
      .map(([, value, title, detail]) => ({ tone: 'wait', title, detail: `${Math.round(value)} % ${detail}`, to: '/server' }))
  }

  const notes = (all: HostView[], more: Note[]): Note[] => [
    ...(store.settings().alarm
      ? [{ tone: 'wait' as const, title: 'Alarm ist an', detail: 'Fairway prüft jeden Besucher auf allen Hosts', to: '/schutz' }]
      : []),
    ...(running()
      ? []
      : [{ tone: 'fail' as const, title: 'HAProxy läuft nicht', detail: 'Fairway versucht gerade, ihn zu starten', to: '/leistung' }]),
    ...all
      .filter(({ state }) => state.tone === 'fail')
      .map(({ id, domains, state }) => ({
        tone: 'fail' as const,
        title: domains[0]!,
        detail: state.detail ?? state.title,
        to: '/hosts',
        open: String(id),
      })),
    ...streams()
      .filter(({ state }) => state.tone === 'fail')
      .map(({ name, state }) => ({ tone: 'fail' as const, title: name, detail: state.detail ?? state.title, to: '/streams' })),
    ...certificates
      .list()
      .filter(
        ({ state, hosts: users }) => (state.tone === 'wait' || state.tone === 'fail') && state.title !== 'Wird geholt' && users.length > 0,
      )
      .map(({ id, domains, state }) => ({
        tone: 'wait' as const,
        title: domains[0]!,
        detail: state.detail ?? state.title,
        to: '/zertifikate',
        open: String(id),
      })),
    ...more,
    ...strain(),
  ]

  return {
    view,
    hosts,
    streams,
    buckets,
    overview(span: Span, more: Note[] = []): Overview {
      const all = hosts()
      const pulse = sampler.pulses().at(-1)
      const recent = sampler.pulses().slice(-12)
      const timed = recent.filter(({ time }) => time !== null)
      return {
        running: running(),
        hosts: all.length,
        unreachable: all.filter(({ state }) => state.tone === 'fail').length,
        rate: recent.length > 0 ? recent.reduce((sum, { rate }) => sum + rate, 0) / recent.length : 0,
        time: timed.length > 0 ? timed.reduce((sum, { time }) => sum + time!, 0) / timed.length : null,
        connections: pulse?.connections ?? 0,
        sockets: sampler.openSockets(),
        buckets: buckets(span),
        notes: notes(all, more),
        busiest: all
          .filter(({ requests }) => requests > 0)
          .toSorted((a, b) => b.requests - a.requests)
          .slice(0, 5)
          .map(({ id, domains, requests, failures, time }) => ({ id, name: domains[0]!, requests, failures, time })),
      }
    },
    performance(): Performance {
      const info = sampler.info()
      return {
        running: running(),
        version: info?.Version ?? facts.version,
        library: facts.library,
        threads: info ? Number(info.Nbthread) : null,
        uptime: info ? Number(info.Uptime_sec) : null,
        memory: memoryOf(info?.Pid),
        handshakes: Number(info?.SslFrontendKeyRate ?? 0),
        http3: store.settings().http3,
        servers: control.hosts().filter(({ enabled, kind }) => enabled && kind === 'proxy').length,
        lastChange: control.last(),
        pulses: sampler.pulses(),
      }
    },
    machine: (span: Span): MachineView => ({
      now: machine.now(),
      own: { fairway: process.memoryUsage?.().rss ?? 0, proxy: memoryOf(sampler.info()?.Pid) },
      size: MACHINE_SPANS[span].size,
      rows: machine.rows(span),
    }),
    access(): AccessView[] {
      const users = store.all<{ access_id: number; name: string }>('select access_id, name from logins order by name')
      const all = control.hosts()
      return store
        .all<{ id: number; name: string; mode: 'all' | 'any'; networks: string; forward_login: number; created_at: number }>(
          'select * from access order by name collate nocase',
        )
        .map((row) => ({
          id: row.id,
          name: row.name,
          mode: row.mode,
          networks: JSON.parse(row.networks) as string[],
          users: users.filter(({ access_id }) => access_id === row.id).map(({ name }) => ({ name })),
          forwardLogin: row.forward_login === 1,
          createdAt: row.created_at,
          hosts: all.filter(({ accessId }) => accessId === row.id).map(({ domains }) => domains[0]!),
        }))
    },
    events: (q: string): EventLine[] =>
      store.all<EventLine>(
        "select * from events where user || ' ' || action || ' ' || subject || ' ' || detail like '%' || ? || '%' order by id desc limit 300",
        q,
      ),
  }
}

export type Views = ReturnType<typeof createViews>
