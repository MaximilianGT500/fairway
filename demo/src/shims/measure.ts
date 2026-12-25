import type { Measure, MeasureKind } from '@shared/types.ts'
import type { Store } from '../../../server/store.ts'

const TYPICAL: Record<MeasureKind, Omit<Measure, 'id' | 'at' | 'kind' | 'errors'>> = {
  http: { rate: 20_900, p50: 2.9, p99: 4.7, cost: 47.6 },
  https: { rate: 21_300, p50: 2.8, p99: 4.8, cost: 44 },
  handshake: { rate: 1_680, p50: 8.4, p99: 14.3, cost: 406 },
}

export class MeasureError extends Error {}

export function createMeasures({ store, write }: { store: Store; write: <T>(work: () => T) => Promise<T> }) {
  let running = false
  const book = (kind: MeasureKind, at: number): Measure => {
    const some = 0.95 + Math.random() * 0.1
    const { rate, p50, p99, cost } = TYPICAL[kind]
    const measure = { at, kind, rate: rate * some, p50: p50 / some, p99: p99 / some, cost: cost / some, errors: 0 }
    const { id } = store.run(
      'insert into measures (at, kind, rate, p50, p99, cost, errors) values (?, ?, ?, ?, ?, ?, ?)',
      ...(Object.values(measure) as [number, string, number, number, number, number, number]),
    )
    return { id, ...measure }
  }
  const DAY = 24 * 60 * 60 * 1000
  ;(['http', 'https', 'handshake'] as const).forEach((kind, index) => book(kind, Date.now() - 3 * DAY + index * 9000))

  return {
    running: () => running,
    list: () => store.all<Measure>('select * from measures order by at desc limit 50'),
    async run(kind: MeasureKind): Promise<Measure> {
      if (running) throw new MeasureError('Es läuft schon eine Messung')
      running = true
      await new Promise((done) => setTimeout(done, 5000))
      running = false
      return write(() => book(kind, Date.now()))
    },
  }
}

export type Measures = ReturnType<typeof createMeasures>
