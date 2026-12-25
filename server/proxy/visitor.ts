import { createHash } from 'node:crypto'
import type { Host, LogRule, Settings } from '../../shared/types.ts'
import { isFriend, PRIVATE, settle, type ShieldPlaces } from './shield.ts'

export const WAY_FLAG = { force: 't', cloud: 'g', cloudOnly: 'q', full: 'F', short: 'S', off: 'N' } as const

export const PLAIN = /^t?g?q?[FSN]?$/

const WATCHED_RATE = 1000
const WATCHED_SHARE = 50
const SHORT_ADDRESS = '~%[src,ipmask(24,48)]'
const SHORT_PATH = `'path,regsub("(?<=/)(?:[^/]*(?:@|%40)[^/]*|[^/]{24,})","***",g)'`

const marked = (...flags: string[]) => `{ var(txn.site) -m sub ${flags.join(' ')} }`
const FLAGGED = marked(`.${WAY_FLAG.cloud}`, `.${WAY_FLAG.force}${WAY_FLAG.cloud}`)
const ONLY = marked(`${WAY_FLAG.cloud}${WAY_FLAG.cloudOnly}`)
const CLOUD = '{ var(txn.cloud) -m bool }'
const BEHIND = '{ var(txn.behind) -m bool }'
const DIRECT = '{ var(txn.why) -m str direct }'

export interface Ways {
  trusting: boolean
  clouding: boolean
  only: boolean
  behind: boolean
  logs: Set<LogRule>
  marks: string
}

export const logOf = (host: Pick<Host, 'log'>, settings: Pick<Settings, 'log'>): LogRule => (host.log === 'same' ? settings.log : host.log)

export function waysOf(hosts: Host[], settings: Settings): Ways {
  const active = hosts.filter(({ enabled }) => enabled)
  const other = active.filter((host) => logOf(host, settings) !== settings.log)
  const clouding = active.some(({ cloudflare }) => cloudflare !== 'off')
  const trusting = settings.trusted.length > 0
  return {
    trusting,
    clouding,
    only: active.some(({ cloudflare }) => cloudflare === 'only'),
    behind: trusting || clouding,
    logs: new Set([settings.log, ...other.map((host) => logOf(host, settings))]),
    marks: createHash('sha256')
      .update(other.map(({ id, log }) => `${id} ${log}`).join())
      .digest('hex')
      .slice(0, 8),
  }
}

export function wayFlags(host: Host, secured: boolean, settings: Settings): string {
  const log = logOf(host, settings)
  return [
    secured && host.forceHttps && WAY_FLAG.force,
    host.cloudflare !== 'off' && WAY_FLAG.cloud,
    host.cloudflare === 'only' && WAY_FLAG.cloudOnly,
    log !== settings.log && WAY_FLAG[log],
  ]
    .filter(Boolean)
    .join('')
}

const groups = <T>(values: T[], size: number) =>
  Array.from({ length: Math.ceil(values.length / size) }, (_, index) => values.slice(index * size, (index + 1) * size))

const givenScheme = (from: string) =>
  `http-request set-var(txn.scheme) req.hdr(x-forwarded-proto,-1),lower if ${from} { req.hdr(x-forwarded-proto,-1),lower -m str http https }`
const givenAddress = (header: string, conditions: string) =>
  `http-request set-src hdr_ip(${header}) if ${conditions} !{ hdr_ip(${header}) ${PRIVATE} }`

export function realVisitor({ map }: ShieldPlaces, { trusting, clouding, only, behind }: Ways, trusted: string[]): string[] {
  if (!behind) return []
  const fromCloud = `{ src,map_ip(${map('clouds')}) -m found }`
  const proxy = clouding ? `trusted !${CLOUD}` : 'trusted'
  return [
    ...groups(trusted, 30).map((networks) => `acl trusted src ${networks.join(' ')}`),
    'http-request set-var(txn.scheme) ssl_fc,iif(https,http)',
    ...(clouding ? [`http-request set-var(txn.cloud) bool(true) if ${FLAGGED} ${fromCloud}`] : []),
    ...(trusting
      ? [
          ...(clouding ? ['http-request set-var(txn.behind) bool(true) if trusted'] : []),
          givenScheme(proxy),
          `http-request set-src hdr_ip(x-forwarded-for,-1) if ${proxy} { req.hdr(x-forwarded-for) -m found }`,
          ...(clouding ? [`http-request set-var(txn.cloud) bool(true) if ${FLAGGED} ${BEHIND} ${fromCloud}`] : []),
        ]
      : []),
    ...(clouding
      ? [
          givenScheme(CLOUD),
          givenAddress('x-forwarded-for,-1', `${CLOUD} !{ req.hdr(cf-connecting-ip) -m found }`),
          givenAddress('cf-connecting-ip', CLOUD),
          givenAddress('cf-connecting-ipv6', `${CLOUD} { src 240.0.0.0/4 }`),
          ...['cf- -m beg', 'true-client-ip'].map(
            (header) => `http-request del-header ${header} if ${FLAGGED} !${CLOUD}${trusting ? ` !${BEHIND}` : ''}`,
          ),
        ]
      : []),
    ...(only
      ? [
          `http-request set-var(txn.why) str(direct) if ${ONLY} !${CLOUD}${trusting ? ` !${BEHIND}` : ''} !${isFriend(map)}`,
          `http-request set-var(txn.id) var(txn.site),field(1,.) if ${DIRECT}`,
        ]
      : []),
  ]
}

export const refuseDirect = (places: ShieldPlaces, { only }: Ways): string[] =>
  only ? [...settle(places, ['direct'], 0), `http-request deny status 403 default-errorfiles if ${DIRECT}`] : []

const everyone = (logs: Set<LogRule>) => logs.size === 1
const silent = (logs: Set<LogRule>) => everyone(logs) && logs.has('off')

export function writeRequests({ logs }: Ways, host: string, quote: (text: string) => string): string[] {
  if (silent(logs)) return []
  const raw = everyone(logs) && logs.has('full')
  const [client, address] = raw ? ['%ci', '%HU'] : ['%[var(txn.client)]', '%[var(txn.address)]']
  return [
    'log ring@requests len 2048 format raw local0 info',
    `log-format ${quote(`%[request_date(ms)] %ST %Ta %B ${client} %HV %HM %[var(txn.site)] %[var(txn.host)] %[var(txn.why)] ${address}`)}`,
    `http-request set-log-level silent if { fe_req_rate gt ${WATCHED_RATE} } !{ rand(${WATCHED_SHARE}) 0 }`,
    `http-request set-var(txn.host) ${host} unless { fe_req_rate gt ${WATCHED_RATE} }`,
  ]
}

export function censorRequests({ logs }: Ways, usual: LogRule, quote: (text: string) => string): string[] {
  if (silent(logs) || (everyone(logs) && logs.has('full'))) return []
  const all: LogRule[] = ['full', 'short', 'off']
  const when = (rule: LogRule) => {
    if (rule !== usual) return ` if ${marked(WAY_FLAG[rule])}`
    const others = all.filter((other) => other !== rule && logs.has(other)).map((other) => WAY_FLAG[other])
    return others.length > 0 ? ` unless ${marked(...others)}` : ''
  }
  const lines: Record<LogRule, string[]> = {
    full: ['http-request set-var(txn.client) src', 'http-request set-var(txn.address) pathq'],
    short: [`http-request set-var-fmt(txn.client) ${quote(SHORT_ADDRESS)}`, `http-request set-var(txn.address) ${SHORT_PATH}`],
    off: ['http-request set-log-level silent'],
  }
  return all.filter((rule) => logs.has(rule)).flatMap((rule) => lines[rule].map((line) => `${line}${when(rule)}`))
}

export const requestRing = ({ logs, marks }: Ways): [title: string, lines: string[]][] =>
  silent(logs) ? [] : [['ring requests', [`description ${marks}`, 'format raw', 'maxlen 2048', 'size 1048576']]]
