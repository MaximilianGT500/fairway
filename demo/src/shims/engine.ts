import type { Live, LogRule, Reason } from '@shared/types.ts'
import { HOSTS, PATHS, SERVICES, SILENT, wave } from '../../../server/demo/world.ts'
import { hostOf, PROBE, samePlan, sameShape, type Plan } from '../../../server/proxy/plan.ts'
import { SHIELD_FLAG } from '../../../server/proxy/shield.ts'
import { WAY_FLAG } from '../../../server/proxy/visitor.ts'

export class ProxyError extends Error {}

const LINES = 400
const STARTED = Date.now() - 12.4 * 24 * 60 * 60 * 1000
const NEW_HOST = 600
const SETTLES = 1500

interface Refusal {
  reason: Reason
  flags: string
  share: number
  status: number
  paths: string[]
}

const REFUSALS: Refusal[] = [
  { reason: 'ai', flags: SHIELD_FLAG.training + SHIELD_FLAG.robots, share: 0.031, status: 403, paths: ['/', '/preise', '/suche?q=tasse'] },
  { reason: 'scraper', flags: SHIELD_FLAG.scrapers, share: 0.013, status: 403, paths: ['/', '/v1/artikel/4711'] },
  { reason: 'attack', flags: 'x', share: 0.005, status: 403, paths: ['/.env', '/?id=1%20union%20select', '/.git/config'] },
  { reason: 'scan', flags: 'x', share: 0.006, status: 404, paths: ['/wp-login.php', '/phpmyadmin/', '/xmlrpc.php'] },
  { reason: 'password', flags: 'u', share: 0.007, status: 401, paths: ['/', '/anmelden'] },
  { reason: 'fake', flags: SHIELD_FLAG.any, share: 0.0007, status: 403, paths: ['/'] },
  { reason: 'limit', flags: SHIELD_FLAG.limit, share: 0.013, status: 429, paths: ['/v1/artikel/4711', '/suche?q=tasse'] },
  { reason: 'check', flags: SHIELD_FLAG.everyone + SHIELD_FLAG.odd, share: 0.014, status: 403, paths: ['/', '/konto'] },
  { reason: 'passed', flags: SHIELD_FLAG.everyone + SHIELD_FLAG.odd, share: 0.009, status: 204, paths: ['/.fairway/check'] },
]
const DROPPED = 0.0028
const SOCKETS: Record<number, number> = { 1: 14, 4: 6 }

interface Counter {
  hrsp_2xx: number
  hrsp_3xx: number
  hrsp_4xx: number
  hrsp_5xx: number
  bin: number
  bout: number
}

interface Place {
  id: number
  name: string
  domain: string
  load: number
  delay: number
  trouble: number
  down: boolean
  since: number
}

const RULES: LogRule[] = ['full', 'short', 'off']
const usualRule = (base: string): LogRule =>
  !base.includes('ring requests') || base.includes('silent unless') ? 'off' : /%ci|client\) src unless/.test(base) ? 'full' : 'short'

const pick = <T>(values: T[]): T => values[Math.floor(Math.random() * values.length)]!
const blank = (): Counter => ({ hrsp_2xx: 0, hrsp_3xx: 0, hrsp_4xx: 0, hrsp_5xx: 0, bin: 0, bout: 0 })
const some = (expected: number) => Math.floor(expected) + (Math.random() < expected % 1 ? 1 : 0)
const table = (rows: Record<string, string | number | undefined>[]) => {
  const names = [...new Set(rows.flatMap((row) => Object.keys(row)))]
  return [`# ${names.join(',')}`, ...rows.map((row) => names.map((name) => row[name] ?? '').join(','))].join('\n')
}
const address = () =>
  Math.random() < 0.2
    ? `2001:db8:${Math.floor(Math.random() * 40 + 16).toString(16)}::${Math.floor(Math.random() * 200 + 1).toString(16)}`
    : `${pick(['203.0.113', '198.51.100', '192.0.2'])}.${Math.floor(Math.random() * 230) + 10}`

export class Engine {
  readonly folder = '/data/haproxy'
  #plan: Plan | null = null
  #places: Place[] = []
  #counters = new Map<string, Counter>()
  #front = { ...blank(), dcon: 0 }
  #tallies = new Map<string, number>()
  #lines: string[] = []
  #last = Date.now()

  at(...parts: string[]) {
    return [this.folder, ...parts].join('/')
  }

  version() {
    return '3.4.11'
  }

  library() {
    return 'AWS-LC'
  }

  async apply(plan: Plan): Promise<Live> {
    const before = this.#plan
    if (before && samePlan(before, plan)) return { ms: 0, reloaded: false }
    const reloaded = before === null || !sameShape(before, plan)
    const ms = reloaded ? 115 + Math.random() * 50 : 2 + Math.random() * 9
    await new Promise((done) => setTimeout(done, before ? ms : 0))
    this.#plan = plan
    if (reloaded) this.#lines = []
    const domains = new Map([...plan.maps.hosts].map(([domain, site]) => [hostOf(site), domain]))
    this.#places = [...plan.servers].flatMap(([path, line]) => {
      const name = path.slice(path.indexOf('/') + 1)
      const id = hostOf(name)
      if (!id) return []
      const known = HOSTS[id - 1]
      const service = SERVICES[known?.input.target?.host ?? '']
      const down = line.includes(`:${SILENT}`)
      return [
        {
          id,
          name,
          domain: domains.get(id) ?? '',
          load: known?.load ?? NEW_HOST,
          delay: down ? 2000 : (service?.delay ?? 12),
          trouble: service?.trouble ?? 0,
          down,
          since: this.#places.find((place) => place.name === name)?.since ?? (before ? Date.now() : 0),
        },
      ]
    })
    return { ms, reloaded }
  }

  #count(name: string, status: number, size: number) {
    const counter = this.#counters.get(name) ?? blank()
    this.#counters.set(name, counter)
    for (const each of [counter, this.#front]) {
      each[`hrsp_${Math.floor(status / 100)}xx` as 'hrsp_2xx'] += 1
      each.bin += 640
      each.bout += size
    }
  }

  #write(at: number, place: Place, status: number, ms: number, size: number, path: string, reason: string) {
    const flags = place.name.split('.')[1] ?? ''
    const rule = RULES.find((name) => flags.includes(WAY_FLAG[name])) ?? usualRule(this.#plan?.base ?? '')
    if (rule === 'off') return
    const from = address()
    const [client, seen] =
      rule === 'full'
        ? [from, path]
        : [`~${from.includes(':') ? from.replace(/::.*/, '::') : from.replace(/\d+$/, '0')}`, path.replace(/\?.*/, '')]
    this.#lines.push(`<134>${at} ${status} ${ms} ${size} ${client} HTTP/2.0 GET ${place.name} ${place.domain} ${reason} ${seen}`)
  }

  #live() {
    const now = Date.now()
    const seconds = Math.min(60, Math.max(0, (now - this.#last) / 1000))
    this.#last = now
    const strength = wave(now / 1000) * (0.8 + 0.4 * Math.random())
    const seen = new Set<number>()
    const fresh = this.#lines.length
    for (const place of this.#places) {
      if (seen.has(place.id)) continue
      seen.add(place.id)
      const expected = (place.load / 3600) * seconds * strength
      for (let left = some(expected); left > 0; left--) {
        const path = pick(PATHS)
        const status = place.down ? 503 : Math.random() < place.trouble ? 500 : path === '/gibt-es-nicht' ? 404 : 200
        const kept = place.name.includes('c') && path.startsWith('/assets/') ? 0 : 1
        const ms = Math.round(place.delay * (0.6 + Math.random()) * kept)
        const size = place.down ? 0 : 200 + Math.floor(Math.random() * 9000)
        this.#count(place.name, status, size)
        this.#write(now - Math.floor(Math.random() * seconds * 1000), place, status, ms, size, path, '-')
      }
      const flags = place.name.split('.')[1] ?? ''
      for (const { reason, flags: needed, share, status, paths } of REFUSALS) {
        if (![...needed].some((flag) => flags.includes(flag))) continue
        for (let left = some(expected * share); left > 0; left--) {
          const key = `${reason}/g${place.id}`
          this.#tallies.set(key, (this.#tallies.get(key) ?? 0) + 1)
          this.#front[`hrsp_${Math.floor(status / 100)}xx` as 'hrsp_4xx'] += 1
          this.#write(now - Math.floor(Math.random() * seconds * 1000), place, status, 0, 0, pick(paths), reason)
        }
      }
      this.#front.dcon += some(expected * DROPPED)
    }
    this.#lines = [...this.#lines.slice(0, fresh), ...this.#lines.slice(fresh).toSorted()].slice(-LINES)
  }

  askOld(): Promise<string[]> {
    return Promise.resolve([])
  }

  async ask(command: string): Promise<string> {
    const now = Date.now()
    if (command === 'show stat entry 1 -1') {
      this.#live()
      const connections = Math.round(24 + 30 * wave(now / 1000) + Math.random() * 9)
      return table([{ pxname: 'entry', svname: 'FRONTEND', status: 'OPEN', scur: connections, ...this.#front }])
    }
    if (command.startsWith('show stat targets') || command.startsWith('show stat guarded')) {
      const guarded = command.includes('guarded')
      return table([
        ...(guarded ? [] : [{ pxname: 'targets', svname: PROBE, status: 'no check', ...blank() }]),
        ...this.#places
          .filter(({ name }) => name.startsWith('g') === guarded)
          .map(({ name, delay, down, since }) => ({
            pxname: guarded ? 'guarded' : 'targets',
            svname: name,
            status: down ? 'DOWN' : 'UP',
            check_status: now - since < SETTLES ? 'INI' : down ? 'L4CON' : 'L4OK',
            ttime: Math.round(delay * (0.9 + Math.random() * 0.2)),
            ...(this.#counters.get(name) ?? blank()),
          })),
      ])
    }
    if (command === 'show stat') {
      const streams = [...(this.#plan?.base.matchAll(/^(?:listen|frontend|backend) (stream-\d+)/gm) ?? [])].map(([, name]) => name!)
      return table([
        { pxname: 'entry', svname: 'FRONTEND' },
        ...[...new Set(streams)].flatMap((pxname) => [
          { pxname, svname: 'FRONTEND', scur: 3 },
          { pxname, svname: 'target', status: 'UP', check_status: 'L4OK', scur: 3 },
        ]),
      ])
    }
    if (command === 'show info')
      return [
        'Version: 3.4.11',
        'Nbthread: 2',
        'Pid: 7',
        `Uptime_sec: ${Math.floor((now - STARTED) / 1000)}`,
        `Idle_pct: ${Math.round(98 - 2 * Math.random())}`,
        `SslFrontendKeyRate: ${Math.round(Math.random() * 3)}`,
      ].join('\n')
    if (command === 'show table sockets')
      return this.#places
        .filter(({ id }, index, all) => SOCKETS[id] && all.findIndex((place) => place.id === id) === index)
        .map(
          ({ name, id }) =>
            `0x7f00: key=${name.split('.')[0]} use=1 exp=86400000 shard=0 conn_cur=${Math.round(SOCKETS[id]! * (0.7 + 0.6 * wave(now / 1000)))}`,
        )
        .join('\n')
    if (command === 'show events requests') return this.#lines.join('\n')
    if (command === 'show table tallies')
      return [...this.#tallies].map(([key, count]) => `0x7f00: key=${key} use=0 exp=80000000 shard=0 gpc0=${count}`).join('\n')
    return ''
  }

  async stop() {}
}

export const hasIpv6 = () => Promise.resolve(false)
export const hotMemory = () => 1024 * 1024
