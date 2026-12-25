import { lookup, reverse } from 'node:dns/promises'
import { isIPv4 } from 'node:net'
import { OPEN, type Ban, type Guard, type Reason, type ShieldBucket, type ShieldView } from '../../shared/types.ts'
import type { Control } from '../control.ts'
import { STRIKES } from '../proxy/shield.ts'
import type { Store } from '../store.ts'
import { BOTS, ENGINES } from './bots.ts'

const HOUR = 3600
const DAY = 24 * HOUR
const MINUTE = 60 * 1000
const REMEMBERED = 7 * DAY * 1000
const AT_ONCE = 20

export interface Lookups {
  reverse: (address: string) => Promise<string[]>
  forward: (name: string) => Promise<string[]>
}

const DNS: Lookups = {
  reverse,
  forward: async (name) => (await lookup(name, { all: true })).map(({ address }) => address),
}

type Entry = { key: string } & Record<string, string>

export const readTable = (text: string): Entry[] =>
  text.split('\n').flatMap((line) => {
    const pairs = line.replace(/^0x\w+: /, '')
    if (!pairs.startsWith('key=')) return []
    return [
      Object.fromEntries(pairs.split(' ').map((pair) => [pair.slice(0, pair.indexOf('=')), pair.slice(pair.indexOf('=') + 1)])) as Entry,
    ]
  })

const plainAddress = (address: string) => address.replace(/^::ffff:(?=\d+\.)/, '')
export const networkOf = (address: string) => (isIPv4(plainAddress(address)) ? `${plainAddress(address)}/32` : `${address}/64`)

export async function genuine(address: string, engine: string, lookups: Lookups): Promise<boolean | null> {
  const homes = ENGINES.find(({ name }) => name === engine)?.homes ?? []
  const calm = (error: NodeJS.ErrnoException): string[] => {
    if (['ENOTFOUND', 'ENODATA'].includes(error.code ?? '')) return []
    throw error
  }
  try {
    const names = (await lookups.reverse(address).catch(calm)).filter((name) =>
      homes.some((home) => name.toLowerCase().endsWith(`.${home}`)),
    )
    for (const name of names) if ((await lookups.forward(name).catch(calm)).includes(address)) return true
    return false
  } catch {
    return null
  }
}

export interface ShieldWorld {
  store: Store
  control: Pick<Control, 'inLine' | 'sync' | 'hosts'>
  ask: (command: string) => Promise<string>
  dropped: () => number
  lookups?: Lookups
}

const BLANK: Record<Reason, number> = {
  attack: 0,
  scan: 0,
  password: 0,
  fake: 0,
  ai: 0,
  scraper: 0,
  limit: 0,
  ban: 0,
  direct: 0,
  check: 0,
  passed: 0,
}
const GUARDS = Object.keys(OPEN) as (keyof Guard)[]
const guardOf = (host: Guard) => Object.fromEntries(GUARDS.map((key) => [key, host[key]])) as unknown as Guard
const GROUPS: Partial<Record<Reason, Exclude<keyof ShieldBucket, 'at'>>> = {
  ai: 'bots',
  scraper: 'bots',
  fake: 'bots',
  attack: 'attacks',
  scan: 'attacks',
  password: 'attacks',
  limit: 'limits',
  check: 'checks',
}

export function createShield({ store, control, ask, dropped, lookups = DNS }: ShieldWorld) {
  const counted = new Map<string, number>()
  const nameOf = (hostId: number) => control.hosts().find(({ id }) => id === hostId)?.domains[0] ?? ''

  const bans = (): Ban[] => store.all<Ban>('select network, reason, detail, since, until from bans order by since desc')

  const grown = (key: string, count: number) => {
    const last = counted.get(key) ?? 0
    counted.set(key, count)
    return count >= last ? count - last : count
  }

  const book = (reason: string, hostId: number, count: number) => {
    if (count <= 0 || !(reason in BLANK)) return
    store.run(
      `insert into refusals (at, host_id, reason, count) values (?, ?, ?, ?)
       on conflict (at, host_id, reason) do update set count = count + excluded.count`,
      Math.floor(Date.now() / 1000 / HOUR) * HOUR,
      hostId,
      reason,
      count,
    )
  }

  const findOffenders = async () => {
    const { banAfter, banMinutes } = store.settings()
    if (banAfter === 0) return []
    const known = new Set(bans().map(({ network }) => network))
    const now = Date.now()
    return readTable(await ask(`show table offenders data.gpc0 ge ${banAfter}`)).flatMap(({ key, gpt0 }) => {
      const network = networkOf(key)
      if (known.has(network)) return []
      const tag = Number(gpt0) || 0
      const reason = Object.entries(STRIKES).find(([, code]) => code === tag % 10)?.[0] ?? 'attack'
      return [{ network, reason, detail: nameOf(Math.floor(tag / 10)), since: now, until: now + banMinutes * MINUTE }]
    })
  }

  const checkCrawlers = async () => {
    const fresh = readTable(await ask('show table crawlers'))
      .map(({ key }) => ({ address: plainAddress(key.slice(0, key.indexOf('/'))), engine: key.slice(key.indexOf('/search.') + 8) }))
      .filter(({ address }) => !store.one('select 1 as known from crawlers where address = ?', address))
      .slice(0, AT_ONCE)
    const verdicts = await Promise.all(
      fresh.map(async (entry) => ({ ...entry, real: await genuine(entry.address, entry.engine, lookups) })),
    )
    return verdicts.filter(({ real }) => real !== null)
  }

  return {
    bans,
    async look() {
      const [offenders, tallies, crawlers] = await Promise.all([
        findOffenders(),
        ask('show table tallies').then(readTable),
        checkCrawlers(),
      ])
      const changed = await control.inLine(() => {
        const now = Date.now()
        for (const { key, gpc0 } of tallies) {
          const [reason = '', id = ''] = key.split('/')
          book(reason, Number(id.slice(1)) || 0, grown(key, Number(gpc0) || 0))
        }
        book('ban', 0, grown('dropped', dropped()))
        for (const { network, reason, detail, since, until } of offenders)
          store.run(
            'insert or ignore into bans (network, reason, detail, since, until) values (?, ?, ?, ?, ?)',
            network,
            reason,
            detail,
            since,
            until,
          )
        for (const { address, engine, real } of crawlers)
          store.run(
            'insert or replace into crawlers (address, engine, genuine, at) values (?, ?, ?, ?)',
            address,
            engine,
            real ? 1 : 0,
            now,
          )
        const over = store.run('delete from bans where until is not null and until <= ?', now).changes
        const old = store.run('delete from crawlers where at < ?', now - REMEMBERED).changes
        return offenders.length + crawlers.length + over + old > 0
      })
      if (changed) await control.sync()
    },
    ban: (network: string, minutes: number | null, detail: string) =>
      store.run(
        `insert into bans (network, reason, detail, since, until) values (?, 'own', ?, ?, ?)
         on conflict (network) do update set reason = excluded.reason, detail = excluded.detail, since = excluded.since, until = excluded.until`,
        network,
        detail,
        Date.now(),
        minutes === null ? null : Date.now() + minutes * MINUTE,
      ),
    free: (network: string) => store.run('delete from bans where network = ?', network).changes > 0,
    async forgive(network: string) {
      const [address = ''] = network.split('/')
      await ask(`clear table offenders key ${isIPv4(address) ? `::ffff:${address}` : address}`).catch(() => '')
    },
    tidy: () => store.run('delete from refusals where at < ?', Math.floor(Date.now() / 1000) - 35 * DAY),
    view(): ShieldView {
      const now = Math.floor(Date.now() / 1000 / HOUR) * HOUR
      const rows = store.all<{ at: number; host_id: number; reason: Reason; count: number }>(
        'select * from refusals where at > ?',
        now - DAY,
      )
      const sums = { ...BLANK }
      const perHost = new Map<number, number>()
      const buckets = Array.from({ length: 24 }, (_, index): ShieldBucket => ({
        at: (now - (23 - index) * HOUR) * 1000,
        bots: 0,
        attacks: 0,
        limits: 0,
        checks: 0,
      }))
      for (const { at, host_id, reason, count } of rows) {
        sums[reason] += count
        const group = GROUPS[reason]
        const bucket = buckets.find((entry) => entry.at === at * 1000)
        if (group && bucket) bucket[group] += count
        if (group && group !== 'checks') perHost.set(host_id, (perHost.get(host_id) ?? 0) + count)
      }
      const { alarm, banAfter, banMinutes, friends, bots } = store.settings()
      const crawlers = store.all<{ engine: string; genuine: number; count: number }>(
        'select engine, genuine, count(*) as count from crawlers group by engine, genuine',
      )
      return {
        settings: { alarm, banAfter, banMinutes, friends, bots },
        bans: bans(),
        sums,
        buckets,
        hosts: control
          .hosts()
          .filter(({ kind }) => kind === 'proxy')
          .map(({ id, domains, enabled, blockAttacks, ...host }) => ({
            id,
            name: domains[0]!,
            enabled,
            blockAttacks,
            ...guardOf(host),
            refused: perHost.get(id) ?? 0,
          }))
          .toSorted((a, b) => a.name.localeCompare(b.name, 'de')),
        crawlers: ENGINES.flatMap(({ name, title }) => {
          const count = (genuine: number) => crawlers.find((row) => row.engine === name && row.genuine === genuine)?.count ?? 0
          return count(0) + count(1) > 0 ? [{ name: title, real: count(1), fake: count(0) }] : []
        }),
        known: { training: BOTS.training, ai: BOTS.ai, scraper: BOTS.scraper },
      }
    },
  }
}

export type Shield = ReturnType<typeof createShield>
