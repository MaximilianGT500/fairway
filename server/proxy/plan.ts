import { createHash } from 'node:crypto'
import { isIP } from 'node:net'
import { join } from 'node:path'
import type { AccessMode, Host, PageKind, PathTarget, Settings, Stream, Target } from '../../shared/types.ts'
import { botMap, robotsText } from '../shield/bots.ts'
import { networkMasks } from './networks.ts'
import { ERROR_CODES, forProxy, pageHtml, statusOf } from './pages.ts'
import {
  closedDoors,
  closedDoorsBehind,
  doubtVisitors,
  judgeVisitors,
  prepareAnswers,
  refuseVisitors,
  shieldFlags,
  tables,
  testVisitors,
  TRUSTED,
  usesOf,
  watchAnswers,
  wrongPassword,
  type ShieldPlaces,
} from './shield.ts'

export const MAPS = [
  'networks',
  'users',
  'redirects',
  'paths',
  'challenges',
  'bots',
  'friends',
  'crawlers',
  'bans',
  'limits',
  'free',
  'wildcards',
  'hosts',
] as const
export type MapName = (typeof MAPS)[number]

export interface AccessRule {
  id: number
  slot: number
  mode: AccessMode
  networks: string[]
  logins: string[]
  forwardLogin: boolean
}

export interface CertificateFile {
  pem: string
  names: string[]
}

export interface Wishes {
  hosts: Host[]
  streams: Stream[]
  access: AccessRule[]
  certificates: Map<string, CertificateFile>
  challenges: Map<string, string>
  settings: Settings
  bans: string[]
  crawlers: Map<string, string>
  loginKey: string
  passKey: string
  probeName: string
}

export interface Surroundings {
  folder: string
  httpPort: number
  httpsPort: number
  ipv6: boolean
  hotMemory: number
  resolve: (name: string) => string | null
}

export type Backend = 'targets' | 'guarded'

export interface Plan {
  base: string
  backends: Record<Backend, string>
  servers: Map<string, string>
  maps: Record<MapName, Map<string, string>>
  pages: Map<string, string>
  certificates: Map<string, CertificateFile>
}

export const WATCHED_RATE = 1000
export const WATCHED_SHARE = 50

const FLAG = {
  force: 't',
  hsts: 'h',
  hstsAll: 's',
  attacks: 'x',
  cache: 'c',
  paths: 'l',
  login: 'u',
  network: 'n',
  either: 'y',
  forwardLogin: 'a',
  keepPath: 'k',
} as const

const CODE_FLAGS = { 301: '1', 302: '2', 307: '7', 308: '8' } as const

const ATTACKS = {
  path: String.raw`(?:^|/)\.(?:env|git|svn|hg|htpasswd|aws|ssh)(?:[/.]|$)|\.\./|/etc/passwd|/proc/self/|wp-config\.php[.~]|\x00`,
  query: String.raw`<\s*script|\bunion\b.{0,40}\bselect\b|\bselect\b.{1,80}\bfrom\b.{1,60}\bwhere\b|\b(?:sleep|benchmark|load_file|base64_decode)\s*\(|\.\./\.\./|/etc/passwd|proc/self/environ|php://(?:input|filter)|\$\{jndi:`,
  agent: String.raw`\b(?:sqlmap|nikto|nessus|acunetix|masscan|zgrab|wpscan|dirbuster|gobuster|nuclei)\b`,
}

export const TEXT_TYPES = [
  'text/html',
  'text/css',
  'text/plain',
  'text/javascript',
  'application/javascript',
  'application/json',
  'application/manifest+json',
  'application/xml',
  'application/rss+xml',
  'image/svg+xml',
]

const ASSETS = 'css js mjs map json webmanifest woff woff2 ttf otf ico svg png jpg jpeg gif webp avif'.split(' ').map((end) => `.${end}`)

export const hostOf = (site: string | null | undefined) => Number(/^[pgrc](\d+)\./.exec(site ?? '')?.[1]) || null

export const PROBE = 'q0..0.probe'

const short = (text: string) => createHash('sha256').update(text).digest('hex').slice(0, 8)

export const quote = (text: string) => `"${text.replace(/["\\$]/g, '\\$&')}"`

const bracket = (address: string) => (address.includes(':') ? `ipv6@${address}` : address)

function serverLine(target: Target, address: string, domains: string[]): string {
  const plain = `${bracket(address)}:${target.port} weight 0 check inter 10s fall 2 rise 1`
  if (target.scheme === 'http') return plain
  const ownName = target.verify && isIP(target.host) === 0 && target.host.includes('.')
  const name = ownName ? target.host : domains.find((domain) => !domain.startsWith('*.'))
  return [
    plain,
    'ssl check-ssl',
    target.verify ? 'verify required ca-file @system-ca' : 'verify none',
    ...(ownName ? [`sni str(${target.host})`] : []),
    ...(name ? [`check-sni ${name}`] : []),
  ].join(' ')
}

function accessFlags(rule: AccessRule | undefined): string {
  if (!rule) return ''
  const network = rule.networks.length > 0
  const login = rule.logins.length > 0
  return [
    network && FLAG.network,
    login && FLAG.login,
    network && login && rule.mode === 'any' && FLAG.either,
    login && rule.forwardLogin && FLAG.forwardLogin,
  ]
    .filter(Boolean)
    .join('')
}

function hostFlags(host: Host, rule: AccessRule | undefined, secured: boolean, alarm: boolean): string {
  return [
    secured && host.forceHttps && FLAG.force,
    secured && host.forceHttps && host.hsts !== 'off' && FLAG.hsts,
    secured && host.forceHttps && host.hsts === 'all' && FLAG.hstsAll,
    host.blockAttacks && FLAG.attacks,
    host.kind === 'proxy' && host.cache && FLAG.cache,
    host.kind === 'proxy' && host.paths.length > 0 && FLAG.paths,
    host.kind === 'redirect' && host.redirect && CODE_FLAGS[host.redirect.code],
    host.kind === 'redirect' && host.redirect?.keepPath && FLAG.keepPath,
    accessFlags(rule),
    shieldFlags(host, alarm),
  ]
    .filter(Boolean)
    .join('')
}

function pagesFor({ look }: Settings): Map<string, [file: string, content: string]> {
  const kinds: PageKind[] = ['check', 'pause', 'empty', ...ERROR_CODES.map((code) => String(code) as PageKind)]
  const contents: [name: string, content: string, end: string][] = [
    ...kinds.map((kind): [string, string, string] => [kind, forProxy(pageHtml(kind, look), statusOf(kind)), 'html']),
    ['robots-training', robotsText(['training']), 'txt'],
    ['robots-all', robotsText(['training', 'ai']), 'txt'],
  ]
  return new Map(contents.map(([name, content, end]) => [name, [`${name}-${short(content)}.${end}`, content]]))
}

const placesFor = (pages: ReturnType<typeof pagesFor>, folder: string, key: string): ShieldPlaces => ({
  map: (name) => join(folder, 'maps', `${name}.map`),
  page: (name) => join(folder, 'pages', pages.get(name)![0]),
  key,
})

export function planFor(wishes: Wishes, around: Surroundings): Plan {
  const servers = new Map<string, string>()
  const maps = Object.fromEntries(MAPS.map((name) => [name, new Map<string, string>()])) as Plan['maps']
  const rules = new Map(wishes.access.map((rule) => [rule.id, rule]))
  const secured = new Set([...wishes.certificates.values()].flatMap(({ names }) => names))

  const serve = (id: string, flags: string, slot: string, target: Target, domains: string[]) => {
    const address = around.resolve(target.host)
    const line = address ? serverLine(target, address, domains) : null
    const site = `${id}.${flags}.${slot}.${short(line ?? `unknown ${target.host}`)}`
    if (line) servers.set(`${id.startsWith('g') ? 'guarded' : 'targets'}/${site}`, line)
    return site
  }

  for (const host of wishes.hosts.filter(({ enabled }) => enabled)) {
    const rule = host.accessId === null ? undefined : rules.get(host.accessId)
    const flags = hostFlags(
      host,
      rule,
      host.domains.every((domain) => secured.has(domain)),
      wishes.settings.alarm,
    )
    const slot = rule ? (1n << BigInt(rule.slot)).toString() : '0'
    const plain = flags === '' || flags === FLAG.force
    const id = `${host.kind === 'redirect' ? 'r' : host.kind === 'closed' ? 'c' : plain ? 'p' : 'g'}${host.id}`
    let site = `${id}.${flags}.${slot}.0`
    if (host.kind === 'proxy' && host.target) {
      site = serve(id, flags, slot, host.target, host.domains)
      for (const path of host.paths) maps.paths.set(`${id}${path.path}`, serve(id, flags, slot, path satisfies PathTarget, host.domains))
    }
    if (host.kind === 'proxy' && host.limit !== null) maps.limits.set(id, String(host.limit))
    if (host.kind === 'proxy') for (const path of host.free) maps.free.set(`${id}${path}`, '1')
    if (host.kind === 'redirect' && host.redirect)
      maps.redirects.set(id, host.redirect.keepPath ? host.redirect.url.replace(/\/+$/, '') : host.redirect.url)
    for (const domain of host.domains) {
      if (domain.startsWith('*.')) maps.wildcards.set(domain.slice(2), site)
      else maps.hosts.set(domain, site)
    }
  }

  const { fallback, fallbackUrl } = wishes.settings
  maps.hosts.set('*', fallback === 'redirect' ? `r0.${CODE_FLAGS[302]}.0.0` : fallback === 'close' ? 'x0..0.0' : 'd0..0.0')
  if (fallback === 'redirect') maps.redirects.set('r0', fallbackUrl)

  servers.set(`targets/${PROBE}`, `unix@${join(around.folder, 'probe.sock')} weight 0`)
  maps.hosts.set(wishes.probeName, PROBE)

  for (const [network, mask] of networkMasks(wishes.access)) maps.networks.set(network, mask)
  for (const rule of wishes.access) for (const login of rule.logins) maps.users.set(`${1n << BigInt(rule.slot)}.${login}`, '1')
  for (const [token, answer] of wishes.challenges) maps.challenges.set(token, answer)
  for (const network of wishes.settings.friends) maps.friends.set(network, '1')
  for (const network of wishes.bans) maps.bans.set(network, '1')
  for (const [address, name] of wishes.crawlers) maps.crawlers.set(address, name)
  for (const [name, kind] of botMap(wishes.settings.bots)) maps.bots.set(name, kind)

  const pages = pagesFor(wishes.settings)
  const places = placesFor(pages, around.folder, wishes.passKey)
  return {
    base: baseConfig(wishes, around, places),
    backends: backendConfig(wishes, around, places),
    servers,
    maps,
    pages: new Map(pages.values()),
    certificates: wishes.certificates,
  }
}

function binds(port: number, ipv6: boolean, options = ''): string[] {
  return [`bind :${port}${options}`, ...(ipv6 ? [`bind :::${port} v6only${options}`] : [])]
}

const flagged = (flag: keyof typeof FLAG) => `{ var(txn.flags) -m sub ${FLAG[flag]} }`
const HOST = 'req.hdr(host),host_only,lower'

export function backendConfig({ hosts, settings, loginKey }: Wishes, { folder }: Surroundings, places: ShieldPlaces): Plan['backends'] {
  const map = (name: MapName) => join(folder, 'maps', `${name}.map`)
  const caching = hosts.some((host) => host.enabled && host.cache)
  const secure = settings.trusted.length > 0 ? '{ var(txn.scheme) -m str https }' : '{ ssl_fc }'
  const uses = usesOf(hosts, settings.alarm)
  const attacks = [
    `{ path,url_dec -m reg -i ${quote(ATTACKS.path)} }`,
    `{ query,url_dec(1) -m reg -i ${quote(ATTACKS.query)} }`,
    `{ req.hdr(user-agent) -m reg -i ${quote(ATTACKS.agent)} }`,
  ].map((condition) => `${flagged('attacks')} ${condition}`)
  const stranger = '{ var(txn.stranger) -m bool }'
  const closed = `{ var(txn.flags) -m sub ${FLAG.network} ${FLAG.login} }`
  const known = (condition: string) => [
    ...(caching ? [`http-request cache-use assets if ${flagged('cache')} ${condition}`] : []),
    `http-request allow if ${condition}`,
  ]
  const guarded = [
    'http-request set-var(txn.flags) var(txn.site),field(2,.)',
    'http-request set-var(txn.id) var(txn.site),field(1,.)',
    `http-request set-var(txn.slot) var(txn.site),field(3,.) if ${closed}`,
    `http-request set-var(txn.path) path if ${flagged('paths')}`,
    `http-request set-var(txn.site) var(txn.id),concat(,txn.path),map_beg(${map('paths')}) if ${flagged('paths')}`,
    ...(caching ? [`http-request set-var(txn.asset) bool(true) if ${flagged('cache')} { path_end -i ${ASSETS.join(' ')} }`] : []),
    ...prepareAnswers(uses, settings.banAfter),
    ...judgeVisitors(places, uses, attacks),
    ...(uses.shield ? doubtVisitors(places, secure, settings.banAfter) : []),
    ...known(`${TRUSTED} !${closed}`),
    ...refuseVisitors(uses, settings),
    `http-request set-var(txn.inside) src,map_ip_int(${map('networks')},0),and(txn.slot) if ${flagged('network')}`,
    `http-request set-var(txn.login) req.hdr(authorization),hmac(sha256,${loginKey}),hex if ${flagged('login')}`,
    `http-request set-var(txn.known) var(txn.slot),concat(.,txn.login),map_str(${map('users')}) if ${flagged('login')} { var(txn.login) -m found }`,
    `http-request deny status 403 default-errorfiles if ${flagged('network')} !${flagged('either')} !{ var(txn.inside) -m int gt 0 }`,
    `http-request set-var(txn.stranger) bool(true) if ${flagged('login')} !{ var(txn.known) -m found } !${flagged('either')}`,
    `http-request set-var(txn.stranger) bool(true) if ${flagged('login')} !{ var(txn.known) -m found } ${flagged('either')} !{ var(txn.inside) -m int gt 0 }`,
    ...wrongPassword(stranger, settings.banAfter),
    `http-request auth realm Fairway if ${stranger}`,
    `http-request del-header authorization if ${flagged('login')} !${flagged('forwardLogin')}`,
    ...known(TRUSTED),
    ...(uses.shield ? testVisitors(places, secure) : []),
    ...(caching
      ? [
          `http-request cache-use assets if ${flagged('cache')}`,
          `http-response set-header cache-control ${quote('public, max-age=1800')} if { var(txn.asset) -m bool } { status 200 } !{ res.hdr(cache-control) -m found } !{ res.hdr(set-cookie) -m found }`,
          `http-response cache-store assets if ${flagged('cache')}`,
        ]
      : []),
    ...watchAnswers(places, uses, settings),
    ...hstsRules(secure),
  ]
  const routing = ['balance roundrobin', 'use-server %[var(txn.site)] if TRUE']
  return {
    guarded: section('backend guarded from web', [...guarded, ...routing]),
    targets: section('backend targets from web', routing),
  }
}

const groups = <T>(values: T[], size: number) =>
  Array.from({ length: Math.ceil(values.length / size) }, (_, index) => values.slice(index * size, (index + 1) * size))

const hstsRules = (secure: string) => [
  `http-after-response set-header strict-transport-security max-age=63072000 if ${flagged('hsts')} !${flagged('hstsAll')} ${secure}`,
  `http-after-response set-header strict-transport-security ${quote('max-age=63072000; includeSubDomains')} if ${flagged('hstsAll')} ${secure}`,
]

const section = (title: string, lines: string[]) => [title, ...lines.map((line) => `  ${line}`)].join('\n')

export function baseConfig({ hosts, streams, settings }: Wishes, around: Surroundings, places: ShieldPlaces): string {
  const { folder, httpPort, httpsPort, ipv6, hotMemory } = around
  const at = (...parts: string[]) => join(folder, ...parts)
  const map = (name: MapName) => at('maps', `${name}.map`)
  const site = (letter: string) => `{ var(txn.site) -m beg ${letter} }`
  const publicPort = httpsPort === 443 ? '' : `:${httpsPort}`
  const tls = ` ssl crt-list ${at('certificates.list')} strict-sni`
  const caching = hosts.some((host) => host.enabled && host.cache)
  const trusting = settings.trusted.length > 0
  const secure = trusting ? '{ var(txn.scheme) -m str https }' : '{ ssl_fc }'
  const answer = `path,field(4,/),map_str(${map('challenges')})`

  const entry = [
    ...binds(httpPort, ipv6),
    ...binds(httpsPort, ipv6, `${tls} alpn h2,http/1.1`),
    ...(settings.http3
      ? [`bind quic4@:${httpsPort}${tls} alpn h3`, ...(ipv6 ? [`bind quic6@:::${httpsPort} v6only${tls} alpn h3`] : [])]
      : []),
    ...closedDoors(places, settings),
    ...(settings.watchRequests
      ? [
          'log ring@requests len 2048 format raw local0 info',
          `log-format ${quote('%[request_date(ms)] %ST %Ta %B %ci %HV %HM %[var(txn.site)] %[var(txn.host)] %[var(txn.why)] %HU')}`,
          `http-request set-log-level silent if { fe_req_rate gt ${WATCHED_RATE} } !{ rand(${WATCHED_SHARE}) 0 }`,
          `http-request set-var(txn.host) ${HOST} unless { fe_req_rate gt ${WATCHED_RATE} }`,
        ]
      : []),
    ...(settings.compress
      ? ['filter compression', 'compression direction response', 'compression algo gzip', `compression type ${TEXT_TYPES.join(' ')}`]
      : []),
    `http-request return status 200 content-type text/plain lf-string ${quote(`%[${answer}]`)} if !{ ssl_fc } { path_beg /.well-known/acme-challenge/ } { ${answer} -m found }`,
    `http-request set-var(txn.site) ${HOST},map_str(${map('hosts')})`,
    `http-request set-var(txn.site) ${HOST},field(2,.,0),map_str(${map('wildcards')}) unless { var(txn.site) -m found }`,
    `http-request set-var(txn.site) str(*),map_str(${map('hosts')}) unless { var(txn.site) -m found }`,
    ...(trusting
      ? [
          ...groups(settings.trusted, 30).map((networks) => `acl trusted src ${networks.join(' ')}`),
          'http-request set-var(txn.scheme) ssl_fc,iif(https,http)',
          `http-request set-var(txn.scheme) req.hdr(x-forwarded-proto,-1),lower if trusted { req.hdr(x-forwarded-proto,-1),lower -m str http https }`,
          `http-request set-src hdr_ip(x-forwarded-for,-1) if trusted { req.hdr(x-forwarded-for) -m found }`,
          ...closedDoorsBehind(places, settings),
        ]
      : []),
    `http-request redirect location ${quote(`https://%[${HOST}]${publicPort}%[pathq]`)} code 308 if !${secure} { var(txn.site) -m sub .${FLAG.force} }`,
    'http-request del-header x-forwarded- -m beg',
    'http-request set-header x-real-ip %[src]',
    `http-request add-header x-forwarded-proto %[${trusting ? 'var(txn.scheme)' : 'ssl_fc,iif(https,http)'}]`,
    'option forwardfor',
    'http-after-response set-header x-powered-by Fairway',
    ...(settings.http3 ? [`http-after-response set-header alt-svc ${quote(`h3=":${httpsPort}"; ma=86400`)} if { ssl_fc }`] : []),
    `use_backend answers unless { var(txn.site) -m beg p g q }`,
    `use_backend guarded if ${site('g')}`,
    'default_backend targets',
  ]

  const answers = [
    `http-request reject if ${site('x')}`,
    'http-request set-var(txn.flags) var(txn.site),field(2,.)',
    `http-request return status 404 content-type ${quote('text/html; charset=utf-8')} lf-file ${places.page('empty')} hdr cache-control no-store if ${site('d')}`,
    `http-request set-var(txn.to) var(txn.site),field(1,.),map_str(${map('redirects')})`,
    `http-request set-var-fmt(txn.to) ${quote('%[var(txn.to)]%[pathq]')} if ${flagged('keepPath')}`,
    ...Object.entries(CODE_FLAGS).map(
      ([code, flag]) => `http-request redirect location ${quote('%[var(txn.to)]')} code ${code} if { var(txn.flags) -m sub ${flag} }`,
    ),
    'http-request deny status 404 default-errorfiles',
    ...hstsRules(secure),
  ]

  const sections: [title: string, lines: string[]][] = [
    [
      'global',
      [
        `stats socket ${at('admin.sock')} mode 600 level admin`,
        'stats timeout 10m',
        'log stderr format raw local0 warning',
        'fd-hard-limit 200000',
        'hard-stop-after 10m',
        'spread-checks 20',
        'tune.bufsize 32768',
        'tune.stick-counters 4',
        `tune.memory.hot-size ${hotMemory}`,
        'ssl-default-bind-options ssl-min-ver TLSv1.2',
        'ssl-default-bind-ciphers ECDHE-ECDSA-AES128-GCM-SHA256:ECDHE-RSA-AES128-GCM-SHA256:ECDHE-ECDSA-AES256-GCM-SHA384:ECDHE-RSA-AES256-GCM-SHA384:ECDHE-ECDSA-CHACHA20-POLY1305:ECDHE-RSA-CHACHA20-POLY1305',
        'ssl-default-bind-ciphersuites TLS_AES_128_GCM_SHA256:TLS_AES_256_GCM_SHA384:TLS_CHACHA20_POLY1305_SHA256',
      ],
    ],
    ...(settings.watchRequests ? [['ring requests', ['format raw', 'maxlen 2048', 'size 1048576']] as [string, string[]]] : []),
    ...(caching
      ? [['cache assets', ['total-max-size 64', 'max-object-size 2097152', 'max-age 86400', 'process-vary on']] as [string, string[]]]
      : []),
    [
      'defaults web',
      [
        'mode http',
        ...ERROR_CODES.map(
          (code) =>
            `http-error status ${code} content-type ${quote('text/html; charset=utf-8')} lf-file ${places.page(String(code))} hdr cache-control no-store${code === 429 || code === 503 ? ' hdr retry-after 10' : ''}`,
        ),
        'option dontlognull',
        'option idle-close-on-response',
        'option splice-auto',
        'option persist',
        'no option redispatch',
        'http-reuse aggressive',
        'retries 2',
        'timeout connect 5s',
        'timeout http-request 20s',
        'timeout http-keep-alive 75s',
        'timeout client 90s',
        'timeout client-fin 10s',
        'timeout server 180s',
        'timeout server-fin 10s',
        'timeout tunnel 2h',
      ],
    ],
    ...tables(),
    ['frontend entry from web', entry],
    ['backend answers from web', answers],
    [
      'listen probe from web',
      [
        `bind unix@${at('probe.sock')} mode 600`,
        `http-request return status 200 content-type text/plain string ${quote('Fairway '.repeat(128))}`,
      ],
    ],
    [
      'defaults streams',
      [
        'mode tcp',
        'option splice-auto',
        'option clitcpka',
        'option srvtcpka',
        'timeout connect 5s',
        'timeout client 2h',
        'timeout server 2h',
        'timeout client-fin 30s',
        'timeout server-fin 30s',
      ],
    ],
    ...streams
      .filter(({ enabled }) => enabled)
      .map(({ id, port, host, targetPort }): [string, string[]] => {
        const address = around.resolve(host)
        return [
          `listen stream-${id} from streams`,
          [...binds(port, ipv6), ...(address ? [`server target ${bracket(address)}:${targetPort} check inter 10s fall 2 rise 1`] : [])],
        ]
      }),
  ]
  return sections.map(([title, lines]) => section(title, lines)).join('\n\n')
}

export const configText = ({ base, backends, servers }: Plan) =>
  `${[
    base,
    ...(Object.keys(backends) as Backend[]).map((backend) =>
      [
        backends[backend],
        ...[...servers]
          .filter(([name]) => name.startsWith(`${backend}/`))
          .map(([name, line]) => `  server ${name.slice(backend.length + 1)} ${line}`),
      ].join('\n'),
    ),
  ].join('\n\n')}\n`

export const sameShape = (one: Plan, other: Plan) =>
  one.base === other.base && one.backends.targets === other.backends.targets && one.backends.guarded === other.backends.guarded

export const samePlan = (one: Plan, other: Plan) =>
  configText(one) === configText(other) &&
  MAPS.every((name) => mapText(one.maps[name]) === mapText(other.maps[name])) &&
  JSON.stringify([...one.certificates]) === JSON.stringify([...other.certificates])

export const mapText = (entries: Map<string, string>) => [...entries].map(([key, value]) => `${key} ${value}\n`).join('')

export const listText = (folder: string, certificates: Map<string, CertificateFile>) =>
  [...certificates]
    .filter(([, { names }]) => names.length > 0)
    .map(([file, { names }]) => `${join(folder, 'certificates', file)} ${names.join(' ')}\n`)
    .join('')
