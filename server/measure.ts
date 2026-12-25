import { execFile } from 'node:child_process'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import { join } from 'node:path'
import type { Measure, MeasureKind } from '../shared/types.ts'
import type { Store } from './store.ts'

const SECONDS = 5
const UNITS: Record<string, number> = { us: 0.001, ms: 1, s: 1000 }

export const RESOLVE_LOCALLY = "function wrk.resolve(_, service)\n  wrk.addrs = { wrk.lookup('127.0.0.1', service)[1] }\nend\n"

const milliseconds = (text: string | undefined) => {
  const [, value, unit] = /^([\d.]+)(us|ms|s)$/.exec(text ?? '') ?? []
  return value && unit ? Number(value) * UNITS[unit]! : 0
}

export function readWrk(text: string) {
  const socket = /Socket errors: connect (\d+), read (\d+), write (\d+), timeout (\d+)/.exec(text)?.slice(1) ?? []
  const refused = Number(/Non-2xx or 3xx responses: (\d+)/.exec(text)?.[1] ?? 0)
  return {
    requests: Number(/(\d+) requests in/.exec(text)?.[1] ?? 0),
    rate: Number(/Requests\/sec:\s+([\d.]+)/.exec(text)?.[1] ?? 0),
    p50: milliseconds(/50%\s+(\S+)/.exec(text)?.[1]),
    p99: milliseconds(/99%\s+(\S+)/.exec(text)?.[1]),
    errors: socket.reduce((sum, value) => sum + Number(value), refused),
  }
}

export function busyTime(process: number): number {
  try {
    const tasks = `/proc/${process}/task`
    return readdirSync(tasks).reduce(
      (sum, task) => sum + Number(readFileSync(join(tasks, task, 'schedstat'), 'utf8').split(' ')[0]) / 1000,
      0,
    )
  } catch {
    return 0
  }
}

export interface MeasureWorld {
  store: Store
  folder: string
  httpPort: number
  httpsPort: number
  worker: () => Promise<number>
  write: <T>(work: () => T) => Promise<T>
  program?: string
  seconds?: number
}

export class MeasureError extends Error {}

export function createMeasures({ store, folder, httpPort, httpsPort, worker, write, program = 'wrk', seconds = SECONDS }: MeasureWorld) {
  let running = false

  return {
    running: () => running,
    list: () => store.all<Measure>('select * from measures order by at desc limit 50'),
    async run(kind: MeasureKind): Promise<Measure> {
      if (running) throw new MeasureError('Es läuft schon eine Messung')
      running = true
      try {
        const secure = kind !== 'http'
        const port = secure ? httpsPort : httpPort
        const script = join(folder, 'measure.lua')
        writeFileSync(script, RESOLVE_LOCALLY, { mode: 0o600 })
        const threads = Math.max(1, Math.floor(availableParallelism() / 2))
        const process = await worker()
        const before = busyTime(process)
        const output = await new Promise<string>((resolve, reject) =>
          execFile(
            program,
            [
              `-t${threads}`,
              `-c${threads * 64}`,
              `-d${seconds}s`,
              '--latency',
              '-s',
              script,
              ...(kind === 'handshake' ? ['-H', 'Connection: close'] : []),
              `${secure ? 'https' : 'http'}://${store.probeName}:${port}/`,
            ],
            (error, text) => {
              if (!error) resolve(text)
              else reject(new MeasureError(error.code === 'ENOENT' ? 'Dafür fehlt das Programm wrk' : 'Die Messung ist abgebrochen'))
            },
          ),
        )
        const spent = busyTime(process) - before
        const { requests, rate, p50, p99, errors } = readWrk(output)
        if (requests === 0) throw new MeasureError('Der Proxy hat auf keine Anfrage geantwortet')
        const at = Date.now()
        const cost = spent / requests
        return await write(() => {
          const { id } = store.run(
            'insert into measures (at, kind, rate, p50, p99, cost, errors) values (?, ?, ?, ?, ?, ?, ?)',
            at,
            kind,
            rate,
            p50,
            p99,
            cost,
            errors,
          )
          store.run('delete from measures where id <= (select max(id) from measures) - 200')
          return { id, at, kind, rate, p50, p99, cost, errors }
        })
      } finally {
        running = false
      }
    },
  }
}

export type Measures = ReturnType<typeof createMeasures>
