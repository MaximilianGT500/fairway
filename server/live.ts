import type { LivePoint } from '../shared/types.ts'
import type { MachineWatch } from './machine.ts'
import { parseCsv } from './proxy/socket.ts'

export const LIVE_POINTS = 120

interface Counts {
  good: number
  refused: number
  failed: number
  bytes: number
}

const number = (value: string | undefined) => Number(value) || 0

export interface LiveWorld {
  ask: (command: string) => Promise<string>
  machine: MachineWatch
  sockets: () => number
  measuring: () => boolean
  now?: () => number
}

export function createLive({ ask, machine, sockets, measuring, now = () => Date.now() }: LiveWorld) {
  const watchers = new Set<(point: LivePoint) => void>()
  let points: LivePoint[] = []
  let before: Counts | null = null

  return {
    points: () => points,
    watch(tell: (point: LivePoint) => void) {
      watchers.add(tell)
      return () => void watchers.delete(tell)
    },
    async look() {
      const seen = await machine.look()
      const row = await ask('show stat entry 1 -1').then(
        (text) => parseCsv(text)[0],
        () => undefined,
      )
      const counts: Counts = {
        good: number(row?.hrsp_1xx) + number(row?.hrsp_2xx) + number(row?.hrsp_3xx),
        refused: number(row?.hrsp_4xx),
        failed: number(row?.hrsp_5xx) + number(row?.hrsp_other),
        bytes: number(row?.bin) + number(row?.bout),
      }
      const last = before
      before = row ? counts : null
      const fresh = (name: keyof Counts) => {
        if (!row || measuring()) return 0
        return last && counts[name] >= last[name] ? counts[name] - last[name] : last ? counts[name] : 0
      }
      const point: LivePoint = {
        at: Math.floor(now() / 1000) * 1000,
        good: fresh('good'),
        refused: fresh('refused'),
        failed: fresh('failed'),
        bytes: fresh('bytes'),
        connections: number(row?.scur),
        sockets: sockets(),
        machine: seen,
      }
      points = [...points.filter(({ at }) => at !== point.at), point].slice(-LIVE_POINTS)
      for (const tell of watchers) tell(point)
    },
  }
}

export type LiveWatch = ReturnType<typeof createLive>
