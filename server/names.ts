import { lookup } from 'node:dns/promises'
import { existsSync } from 'node:fs'
import { isIP } from 'node:net'
import { setTimeout as pause } from 'node:timers/promises'

const PATIENCE = 2000
const SERVER = 'host.docker.internal'

export const inContainer = () => existsSync('/.dockerenv') || existsSync('/run/.containerenv')

const isServer = (name: string) => isIP(name) > 0 && /^[0:.]+$/.test(name)

export type Names = ReturnType<typeof createNames>

export function createNames(find = (name: string) => lookup(name, { all: true }), contained = inContainer()) {
  const known = new Map<string, string>()

  const real = (name: string) => (isServer(name) ? (contained ? SERVER : '127.0.0.1') : name)

  const learn = async (name: string): Promise<boolean> => {
    const found = await find(name).catch(() => [])
    const before = known.get(name)
    if (found.length === 0 || found.some(({ address }) => address === before)) return false
    const next = found.find(({ family }) => family === 4) ?? found[0]!
    known.set(name, next.address)
    return true
  }

  const open = (names: Iterable<string>) => [...new Set([...names].map(real))].filter((name) => isIP(name) === 0)

  return {
    real,
    beyond: (name: string) => real(name) === SERVER,
    resolve(name: string): string | null {
      const wanted = real(name)
      return isIP(wanted) ? wanted : (known.get(wanted) ?? null)
    },
    async prepare(names: Iterable<string>) {
      const unknown = open(names).filter((name) => !known.has(name))
      if (unknown.length > 0) await Promise.race([Promise.all(unknown.map(learn)), pause(PATIENCE)])
    },
    async refresh(names: Iterable<string>): Promise<boolean> {
      const wanted = open(names)
      for (const name of known.keys()) if (!wanted.includes(name)) known.delete(name)
      return (await Promise.all(wanted.map(learn))).some(Boolean)
    },
  }
}
