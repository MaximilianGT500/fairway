import { readFileSync, readdirSync } from 'node:fs'
import { statfs } from 'node:fs/promises'
import { availableParallelism } from 'node:os'
import type { Machine, MachineBucket, Span } from '../shared/types.ts'
import type { Store } from './store.ts'

const HEAT = '/sys/class/thermal'
export const MACHINE_SPANS: Record<Span, { size: number; source: number; count: number }> = {
  hour: { size: 60, source: 60, count: 60 },
  day: { size: 900, source: 900, count: 96 },
  week: { size: 7200, source: 900, count: 84 },
}
const KEPT = [
  { size: 60, keep: 3 * 3600 },
  { size: 900, keep: 8 * 24 * 3600 },
]

const file = (path: string) => {
  try {
    return readFileSync(path, 'utf8')
  } catch {
    return ''
  }
}

export function readTicks(text: string): { busy: number; whole: number } | null {
  const parts = /^cpu\s+(.+)$/m.exec(text)?.[1]?.trim().split(/\s+/).slice(0, 8).map(Number)
  if (!parts || parts.length < 5 || parts.some(Number.isNaN)) return null
  const whole = parts.reduce((sum, part) => sum + part, 0)
  return { whole, busy: whole - parts[3]! - parts[4]! }
}

export function readMemory(text: string): Pick<Machine, 'memory' | 'swap'> | null {
  const value = (name: string) => Number(new RegExp(`^${name}:\\s+(\\d+) kB`, 'm').exec(text)?.[1] ?? 0) * 1024
  const total = value('MemTotal')
  if (total === 0) return null
  const swap = value('SwapTotal')
  return {
    memory: { total, used: total - value('MemAvailable') },
    swap: swap > 0 ? { total: swap, used: swap - value('SwapFree') } : null,
  }
}

export function readTraffic(text: string): { received: number; sent: number } {
  const sums = { received: 0, sent: 0 }
  for (const [, name, rest] of text.matchAll(/^\s*([^\s:|]+):\s*(\d.*)$/gm)) {
    if (/^(?:lo|veth|br-|docker|virbr|tun|tap)/.test(name!)) continue
    const parts = rest!.trim().split(/\s+/).map(Number)
    sums.received += parts[0] ?? 0
    sums.sent += parts[8] ?? 0
  }
  return sums
}

function readHeat(): number | null {
  try {
    const values = readdirSync(HEAT)
      .filter((name) => name.startsWith('thermal_zone'))
      .map((name) => Number(file(`${HEAT}/${name}/temp`)) / 1000)
      .filter((value) => value > 0 && value < 130)
    return values.length > 0 ? Math.max(...values) : null
  } catch {
    return null
  }
}

export interface MachineSource {
  read: () => { stat: string; memory: string; traffic: string; load: string; uptime: string }
  disk: () => Promise<Machine['disk']>
  heat: () => number | null
}

export const realSource = (folder: string): MachineSource => ({
  read: () => ({
    stat: file('/proc/stat'),
    memory: file('/proc/meminfo'),
    traffic: file('/proc/net/dev'),
    load: file('/proc/loadavg'),
    uptime: file('/proc/uptime'),
  }),
  disk: () =>
    statfs(folder).then(
      ({ blocks, bfree, bavail, bsize }) => ({ used: (blocks - bfree) * bsize, total: (blocks - bfree + bavail) * bsize }),
      () => null,
    ),
  heat: readHeat,
})

interface Row {
  at: number
  samples: number
  cpu: number
  top: number
  memory: number
  disk: number
  received: number
  sent: number
}

const part = (value: { used: number; total: number } | null) => (value && value.total > 0 ? value.used / value.total : 0)

export function createMachine(store: Store, source: MachineSource, now = () => Date.now()) {
  const begin = source.read()
  const startTicks = readTicks(begin.stat)
  let before = startTicks ? { at: now(), ...startTicks, ...readTraffic(begin.traffic) } : null
  let latest: Machine | null = null
  let disk: Machine['disk'] = null
  let heat: number | null = null
  let rounds = 0
  let recent: number[] = []

  return {
    now: () => latest,
    pressure: () => (recent.length >= 60 ? recent.reduce((sum, value) => sum + value, 0) / recent.length : 0),
    async look(): Promise<Machine | null> {
      if (rounds++ % 30 === 0) {
        disk = await source.disk()
        heat = source.heat()
      }
      const { stat, memory: memoryText, traffic, load, uptime } = source.read()
      const ticks = readTicks(stat)
      const memory = readMemory(memoryText)
      if (!ticks || !memory) return (latest = null)
      const at = now()
      const moved = readTraffic(traffic)
      const last = before
      before = { at, ...ticks, ...moved }
      const seconds = last ? Math.max(0.2, (at - last.at) / 1000) : 1
      const whole = last ? ticks.whole - last.whole : 0
      const cpu = last && whole > 0 ? Math.min(1, Math.max(0, (ticks.busy - last.busy) / whole)) : (latest?.cpu ?? 0)
      recent = [...recent, cpu].slice(-300)
      latest = {
        cpu,
        cores: availableParallelism(),
        load: Number(load.split(' ')[0]) || 0,
        ...memory,
        disk,
        received: last ? Math.max(0, moved.received - last.received) / seconds : 0,
        sent: last ? Math.max(0, moved.sent - last.sent) / seconds : 0,
        uptime: Number(uptime.split(' ')[0]) || 0,
        heat,
      }
      return latest
    },
    book(seconds: number) {
      if (!latest) return
      for (const { size } of KEPT)
        store.run(
          `insert into machine (span, at, samples, cpu, top, memory, disk, received, sent) values (?, ?, 1, ?, ?, ?, ?, ?, ?)
           on conflict (span, at) do update set samples = samples + 1, cpu = cpu + excluded.cpu, top = max(top, excluded.top),
           memory = memory + excluded.memory, disk = excluded.disk, received = received + excluded.received, sent = sent + excluded.sent`,
          size,
          Math.floor(now() / 1000 / size) * size,
          latest.cpu,
          latest.cpu,
          part(latest.memory),
          part(latest.disk),
          Math.round(latest.received * seconds),
          Math.round(latest.sent * seconds),
        )
    },
    rows(span: Span): (MachineBucket | { at: number; cpu: null })[] {
      const { size, source: from, count } = MACHINE_SPANS[span]
      const start = Math.floor(now() / 1000 / size) * size - (count - 1) * size
      const found = new Map(
        store
          .all<Row>(
            `select (at / ?) * ? as at, sum(samples) as samples, sum(cpu) as cpu, max(top) as top, sum(memory) as memory, max(disk) as disk,
             sum(received) as received, sum(sent) as sent from machine where span = ? and at >= ? group by 1`,
            size,
            size,
            from,
            start,
          )
          .map((row) => [row.at, row]),
      )
      return Array.from({ length: count }, (_, index) => {
        const at = start + index * size
        const row = found.get(at)
        if (!row) return { at: at * 1000, cpu: null }
        return {
          at: at * 1000,
          cpu: row.cpu / row.samples,
          top: row.top,
          memory: row.memory / row.samples,
          disk: row.disk,
          received: row.received,
          sent: row.sent,
        }
      })
    },
    tidy() {
      for (const { size, keep } of KEPT) store.run('delete from machine where span = ? and at < ?', size, Math.floor(now() / 1000) - keep)
    },
  }
}

export type MachineWatch = ReturnType<typeof createMachine>
