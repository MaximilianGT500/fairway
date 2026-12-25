import type { Pulse, State } from '../shared/types.ts'
import type { Control } from './control.ts'
import { hostOf, PROBE } from './proxy/plan.ts'
import { parseCsv, parseInfo } from './proxy/socket.ts'
import type { Store } from './store.ts'

const SPANS = [
  { size: 300, keep: 2 * 24 * 3600 },
  { size: 3600, keep: 35 * 24 * 3600 },
] as const

export const PULSE = 5000
const PULSES = 60

interface Count {
  good: number
  refused: number
  failed: number
  bytes: number
  ms: number
}

type Row = Record<string, string>
type Change = Count & { total: number }

const without = (whole: Change, part: Change): Change | null => {
  const total = whole.total - part.total
  if (total <= 0) return null
  return {
    good: Math.max(0, whole.good - part.good),
    refused: Math.max(0, whole.refused - part.refused),
    failed: Math.max(0, whole.failed - part.failed),
    bytes: Math.max(0, whole.bytes - part.bytes),
    ms: whole.ms,
    total,
  }
}

const number = (value: string | undefined) => Number(value) || 0

const readCount = (row: Row): Change => {
  const good = number(row.hrsp_1xx) + number(row.hrsp_2xx) + number(row.hrsp_3xx)
  const refused = number(row.hrsp_4xx)
  const failed = number(row.hrsp_5xx) + number(row.hrsp_other)
  return { good, refused, failed, bytes: number(row.bin) + number(row.bout), ms: number(row.ttime), total: good + refused + failed }
}

const SILENT = 'Das Ziel reagiert nicht. Stimmen Adresse und Port?'
const CLOSED = 'Das Ziel lehnt die Verbindung ab. Läuft der Dienst?'

export const withoutAnswer = ({ detail }: State) => detail === SILENT || detail === CLOSED

export function serverState(row: Row): State {
  const status = row.status ?? ''
  if (['', 'INI', 'UNK'].includes(row.check_status ?? '') && status !== 'no check') return { tone: 'wait', title: 'Wird geprüft' }
  if (status.startsWith('UP')) return { tone: 'ok', title: 'Erreichbar' }
  if (status.startsWith('DOWN')) return { tone: 'fail', title: 'Antwortet nicht', detail: reason(row) }
  if (status === 'no check') return { tone: 'off', title: 'Nicht geprüft' }
  return { tone: 'wait', title: 'Wird geprüft' }
}

function reason(row: Row): string {
  const REASONS: Record<string, string> = {
    L4TOUT: SILENT,
    L4CON: CLOSED,
    L6RSP: 'Die verschlüsselte Verbindung zum Ziel scheitert. Spricht es HTTPS, und ist sein Zertifikat gültig, falls du es prüfst?',
    L6TOUT: 'Das Ziel antwortet auf HTTPS nicht',
    SOCKERR: 'Das Ziel ist nicht erreichbar',
  }
  if (row.last_chk?.includes('certificate different')) return 'Das Zertifikat des Ziels gilt für einen anderen Namen'
  return REASONS[row.check_status?.replace(/^\* /, '') ?? ''] ?? row.last_chk ?? 'Das Ziel ist nicht erreichbar'
}

export function createSampler(
  store: Store,
  control: Pick<Control, 'inLine'>,
  ask: (command: string) => Promise<string>,
  now = () => Date.now(),
  askOld: (command: string) => Promise<string[]> = () => Promise.resolve([]),
) {
  const before = new Map<string, Change>()
  const states = new Map<number, State>()
  const streams = new Map<number, { state: State; connections: number }>()
  const totals = new Map<number, Count>()
  let sockets = new Map<number, number>()
  let pulses: Pulse[] = []
  let moved: number | null = null
  let info: Record<string, string> | null = null
  let first = true
  let dropped = 0
  let last: Promise<unknown> = Promise.resolve()
  const fresh = () => ({ since: now(), requests: 0, ms: 0, timed: 0, bytes: 0, measuring: false })
  let open = fresh()

  const book = (hostId: number, count: Count) => {
    for (const { size } of SPANS)
      store.run(
        `insert into traffic (host_id, span, at, good, refused, failed, bytes, ms) values (?, ?, ?, ?, ?, ?, ?, ?)
         on conflict (span, at, host_id) do update set good = good + excluded.good, refused = refused + excluded.refused,
         failed = failed + excluded.failed, bytes = bytes + excluded.bytes, ms = ms + excluded.ms`,
        hostId,
        size,
        Math.floor(now() / 1000 / size) * size,
        count.good,
        count.refused,
        count.failed,
        count.bytes,
        Math.round(count.ms),
      )
  }

  const add = (hostId: number, count: Count) => {
    const sum = totals.get(hostId) ?? { good: 0, refused: 0, failed: 0, bytes: 0, ms: 0 }
    totals.set(hostId, {
      good: sum.good + count.good,
      refused: sum.refused + count.refused,
      failed: sum.failed + count.failed,
      bytes: sum.bytes + count.bytes,
      ms: sum.ms + count.ms,
    })
  }

  const countSockets = async () => {
    const texts = await Promise.all([ask('show table sockets').then((text) => [text]), askOld('show table sockets').catch(() => [])])
    const next = new Map<number, number>()
    for (const [, id, open] of texts
      .flat()
      .join('\n')
      .matchAll(/key=[a-z](\d+) .*conn_cur=(\d+)/g))
      next.set(Number(id), (next.get(Number(id)) ?? 0) + Number(open))
    sockets = next
  }

  const step = (key: string, row: Row): Change | null => {
    const next = readCount(row)
    const last = before.get(key)
    before.set(key, next)
    if (first && !last) return null
    const base =
      last && last.total <= next.total && last.bytes <= next.bytes ? last : { good: 0, refused: 0, failed: 0, bytes: 0, total: 0 }
    const total = next.total - base.total
    if (total <= 0) return null
    return {
      good: Math.max(0, next.good - base.good),
      refused: Math.max(0, next.refused - base.refused),
      failed: Math.max(0, next.failed - base.failed),
      bytes: next.bytes - base.bytes,
      ms: next.ms * total,
      total,
    }
  }

  const read = async (tick: boolean) => {
    const [entries, servers, probes, facts] = await Promise.all([
      ask('show stat entry 1 -1').then(parseCsv),
      Promise.all([ask('show stat targets 4 -1'), ask('show stat guarded 4 -1')]).then((texts) => texts.flatMap(parseCsv)),
      ask('show stat').then((text) => parseCsv(text).filter((row) => row.pxname?.startsWith('stream-'))),
      ask('show info').then(parseInfo),
    ])
    info = facts
    await countSockets()
    states.clear()
    const sums = new Map<number, Change>()
    for (const row of servers) {
      const id = hostOf(row.svname)
      if (!id) continue
      const retired = (row.status ?? '').startsWith('MAINT')
      const state = serverState(row)
      if (!retired && (states.get(id)?.tone ?? 'ok') !== 'fail') states.set(id, state)
      const change = step(row.svname!, row)
      if (!change) continue
      const sum = sums.get(id)
      sums.set(
        id,
        sum
          ? {
              good: sum.good + change.good,
              refused: sum.refused + change.refused,
              failed: sum.failed + change.failed,
              bytes: sum.bytes + change.bytes,
              ms: sum.ms + change.ms,
              total: sum.total + change.total,
            }
          : change,
      )
    }
    streams.clear()
    for (const row of probes) {
      const id = Number(row.pxname!.slice(7))
      if (row.svname === 'target') streams.set(id, { state: serverState(row), connections: number(row.scur) })
    }
    const names = new Set(servers.map(({ svname }) => svname))
    for (const key of before.keys()) if (key !== 'entry' && key !== 'probe' && !names.has(key)) before.delete(key)
    const front = entries[0]
    if (!front) return () => undefined
    dropped = number(front.dcon)
    const own = step('probe', servers.find(({ svname }) => svname === PROBE) ?? {})
    const whole = step('entry', front)
    const change = whole && own ? without(whole, own) : whole
    const time = [...sums.values()].reduce((sum, { ms, total }) => ({ ms: sum.ms + ms, total: sum.total + total }), { ms: 0, total: 0 })
    const at = now()
    const total = number(front.bin) + number(front.bout)
    open.requests += change?.total ?? 0
    open.ms += time.ms
    open.timed += time.total
    open.bytes += moved !== null && total >= moved ? total - moved : 0
    open.measuring ||= own !== null
    moved = total
    if (tick) {
      const seconds = Math.max(1, (at - open.since) / 1000)
      pulses = [
        ...pulses,
        {
          at,
          requests: open.requests,
          rate: open.requests / seconds,
          time: open.timed > 0 ? open.ms / open.timed : null,
          connections: [front, ...probes.filter(({ svname }) => svname === 'FRONTEND')].reduce((sum, { scur }) => sum + number(scur), 0),
          bits: open.measuring ? null : (open.bytes * 8) / seconds,
          busy: Math.max(0, 100 - number(facts.Idle_pct)),
        },
      ].slice(-PULSES)
      open = fresh()
    }
    first = false
    return () => {
      for (const [id, sum] of sums) {
        book(id, sum)
        add(id, sum)
      }
      if (change) {
        book(0, { ...change, ms: time.ms })
        add(0, { ...change, ms: time.ms })
      }
    }
  }

  const look = async ({ within = false, tick = false } = {}) => {
    const turn = last.then(() => read(tick))
    last = turn.catch(() => undefined)
    const write = await turn
    if (within) return write()
    await control.inLine(() => {
      store.exec('begin')
      write()
      store.exec('commit')
    })
  }

  return {
    look,
    pulses: () => pulses,
    info: () => info,
    dropped: () => dropped,
    totals: () => totals,
    openSockets: (id?: number) => (id === undefined ? [...sockets.values()].reduce((sum, open) => sum + open, 0) : (sockets.get(id) ?? 0)),
    host: (id: number) => states.get(id) ?? null,
    stream: (id: number) => streams.get(id) ?? null,
    forget() {
      info = null
      states.clear()
      streams.clear()
      sockets.clear()
    },
    tidy() {
      for (const { size, keep } of SPANS) store.run('delete from traffic where span = ? and at < ?', size, Math.floor(now() / 1000) - keep)
    },
  }
}

export type Sampler = ReturnType<typeof createSampler>
