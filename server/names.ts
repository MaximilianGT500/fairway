import { lookup } from 'node:dns/promises'
import { isIP } from 'node:net'
import { setTimeout as pause } from 'node:timers/promises'

const PATIENCE = 2000

export type Names = ReturnType<typeof createNames>

export function createNames(find = (name: string) => lookup(name, { all: true })) {
  const known = new Map<string, string>()

  const learn = async (name: string): Promise<boolean> => {
    const found = await find(name).catch(() => [])
    const before = known.get(name)
    if (found.length === 0 || found.some(({ address }) => address === before)) return false
    const next = found.find(({ family }) => family === 4) ?? found[0]!
    known.set(name, next.address)
    return true
  }

  const open = (names: Iterable<string>) => [...new Set(names)].filter((name) => isIP(name) === 0)

  return {
    resolve: (name: string): string | null => (isIP(name) ? name : (known.get(name) ?? null)),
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
