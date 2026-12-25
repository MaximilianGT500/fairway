import { useSyncExternalStore } from 'react'
import type { LivePoint } from '@shared/types.ts'
import { queries } from './api.ts'

const MOST = 120
const AGAIN = 1500

let points: LivePoint[] = []
let leave: AbortController | null = null
const listeners = new Set<() => void>()

function take(fresh: LivePoint[]) {
  if (fresh.length === 0) return
  const known = new Map([...points, ...fresh].map((point) => [point.at, point]))
  points = [...known.values()].toSorted((a, b) => a.at - b.at).slice(-MOST)
  for (const tell of listeners) tell()
}

async function read(signal: AbortSignal) {
  const response = await fetch('/api/live', { signal })
  if (response.status === 401) void queries.invalidateQueries({ queryKey: ['session'] })
  if (!response.ok || !response.body) return
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
  let rest = ''
  for (;;) {
    const { value, done } = await reader.read()
    if (done) return
    const lines = (rest + value).split('\n')
    rest = lines.pop() ?? ''
    take(lines.filter(Boolean).map((line) => JSON.parse(line) as LivePoint))
  }
}

async function follow(signal: AbortSignal) {
  while (!signal.aborted) {
    await read(signal).catch(() => undefined)
    if (!signal.aborted) await new Promise((done) => setTimeout(done, AGAIN))
  }
}

function subscribe(tell: () => void) {
  listeners.add(tell)
  if (!leave) {
    leave = new AbortController()
    void follow(leave.signal)
  }
  return () => {
    listeners.delete(tell)
    if (listeners.size > 0) return
    leave?.abort()
    leave = null
    points = []
  }
}

export const useLive = () => useSyncExternalStore(subscribe, () => points)

export function filled(seen: LivePoint[]): LivePoint[] {
  const start = seen[0]?.at ?? Math.floor(Date.now() / 1000) * 1000
  const missing = Math.max(0, MOST - seen.length)
  const blank = { good: 0, refused: 0, failed: 0, bytes: 0, connections: 0, sockets: 0, machine: null }
  return [...Array.from({ length: missing }, (_, index) => ({ ...blank, at: start - (missing - index) * 1000 })), ...seen]
}
