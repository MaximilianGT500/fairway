import type { Host, Settings } from '../../shared/types.ts'
import { CHECK_PATH, PASS_COOKIE, PASS_SECONDS } from './pages.ts'

export const SHIELD_FLAG = {
  any: 'z',
  training: 'b',
  robots: 'i',
  scrapers: 'o',
  everyone: 'v',
  odd: 'w',
  limit: 'r',
  free: 'p',
  pause: 'm',
  ownErrors: 'e',
  harden: 'f',
} as const

export const LIMIT_SECONDS = 10
export const STRIKE_MINUTES = 10
const PASS_MINUTES = 30
export const STRIKES = { attack: 1, scan: 2, password: 3, fake: 4 } as const
const PRIVATE = '10.0.0.0/8 100.64.0.0/10 127.0.0.0/8 169.254.0.0/16 172.16.0.0/12 192.168.0.0/16 ::1 fc00::/7 fe80::/10'
const TRAPS = String.raw`^/+(?:wp-login\.php|xmlrpc\.php|wp-admin|wp-content/plugins|phpmyadmin|pma/|vendor/phpunit|cgi-bin/|actuator|server-status|solr/|owa/|autodiscover|boaform|hnap1|manager/html|\.well-known/security\.php|config\.(?:json|php|ya?ml)|backup\.(?:sql|zip|tar)|dump\.sql|admin\.php|shell\.php|adminer)`

export interface ShieldPlaces {
  map: (name: 'bots' | 'bans' | 'friends' | 'crawlers' | 'limits' | 'free') => string
  page: (name: string) => string
  key: string
}

const has = (flag: keyof typeof SHIELD_FLAG) => `{ var(txn.flags) -m sub ${SHIELD_FLAG[flag]} }`
const why = (...reasons: string[]) => `{ var(txn.why) -m str ${reasons.join(' ')} }`
const UNDECIDED = '!{ var(txn.why) -m found }'
const FRIEND = '{ var(txn.friend) -m bool }'
const ADDRESS = 'src,ipmask(32,64)'
const CULPRIT = 'var(txn.id),ltrim(g),mul(10)'
const PROOF = `${ADDRESS},concat(/,txn.stamp,/),concat(,txn.agent)`
const KNOWN_PASS = `${ADDRESS},concat(/,txn.pass,/),concat(,txn.face)`
const ENDPOINT = `{ path ${CHECK_PATH} }`
const DOUBTED = '{ var(txn.doubt) -m bool }'
export const TRUSTED = `${UNDECIDED} !${DOUBTED}`
const HTML = '"text/html; charset=utf-8"'

export function shieldFlags(host: Host, alarm: boolean): string {
  if (host.kind !== 'proxy') return ''
  const check = alarm ? 'all' : host.check
  const shield = [
    host.ai === 'training' && SHIELD_FLAG.training,
    host.ai === 'all' && SHIELD_FLAG.robots,
    host.scrapers && SHIELD_FLAG.scrapers,
    check === 'all' && SHIELD_FLAG.everyone,
    check === 'suspicious' && SHIELD_FLAG.odd,
    host.limit !== null && SHIELD_FLAG.limit,
  ]
  return [
    ...shield,
    shield.some(Boolean) && SHIELD_FLAG.any,
    check !== 'off' && host.free.length > 0 && SHIELD_FLAG.free,
    host.pause && SHIELD_FLAG.pause,
    host.ownErrors && SHIELD_FLAG.ownErrors,
    host.harden && SHIELD_FLAG.harden,
  ]
    .filter(Boolean)
    .join('')
}

export interface Uses {
  shield: boolean
  pause: boolean
  ownErrors: boolean
  harden: boolean
}

export function usesOf(hosts: Host[], alarm: boolean): Uses {
  const active = hosts.filter(({ enabled, kind }) => enabled && kind === 'proxy')
  return {
    shield: active.some((host) => shieldFlags(host, alarm).includes(SHIELD_FLAG.any)),
    pause: active.some(({ pause }) => pause),
    ownErrors: active.some(({ ownErrors }) => ownErrors),
    harden: active.some(({ harden }) => harden),
  }
}

export const tables = (): [title: string, lines: string[]][] => [
  ['backend offenders from web', [`stick-table type ipv6 size 100k expire ${STRIKE_MINUTES}m store gpc0,gpt0`]],
  [
    'backend visits from web',
    [`stick-table type string len 64 size 100k expire ${LIMIT_SECONDS * 2}s store http_req_rate(${LIMIT_SECONDS}s)`],
  ],
  ['backend tallies from web', ['stick-table type string len 32 size 10k expire 1d store gpc0']],
  ['backend crawlers from web', ['stick-table type string len 64 size 10k expire 10m store gpc0']],
  ['backend passes from web', [`stick-table type string len 96 size 100k expire ${PASS_MINUTES}m store gpc0`]],
]

const banned = (map: ShieldPlaces['map'], after: number) => [
  `{ src,map_ip(${map('bans')}) -m found }`,
  ...(after > 0 ? [`{ ${ADDRESS},table_gpc0(offenders) ge ${after} }`] : []),
]

export const closedDoors = ({ map }: ShieldPlaces, { banAfter }: Settings) =>
  banned(map, banAfter).map((condition) => `tcp-request connection reject if ${condition} !{ src,map_ip(${map('friends')}) -m found }`)

export const closedDoorsBehind = ({ map }: ShieldPlaces, { banAfter }: Settings) => [
  ...banned(map, banAfter).map(
    (condition) => `http-request set-var(txn.why) str(ban) if ${condition} !{ src,map_ip(${map('friends')}) -m found }`,
  ),
  ...settle(['ban'], 0),
  `http-request deny status 403 default-errorfiles if ${why('ban')}`,
]

function settle(reasons: string[], banAfter: number): string[] {
  const punished = reasons.filter((reason) => reason in STRIKES) as (keyof typeof STRIKES)[]
  const guilty = `${why(...punished)} !{ src ${PRIVATE} }`
  return [
    `http-request track-sc2 var(txn.why),concat(/,txn.id) table tallies if ${why(...reasons)}`,
    `http-request sc-inc-gpc0(2) if ${why(...reasons)}`,
    ...(punished.length > 0 && banAfter > 0
      ? [
          `http-request track-sc0 ${ADDRESS} table offenders if ${guilty}`,
          ...punished.map(
            (reason) =>
              `http-request sc-set-gpt0(0) ${CULPRIT},add(${STRIKES[reason]}) if ${guilty}${punished.length > 1 ? ` ${why(reason)}` : ''}`,
          ),
          `http-request sc-inc-gpc0(0) if ${guilty}`,
          `http-request reject if ${guilty} { sc0_get_gpc0 ge ${banAfter} }`,
        ]
      : []),
  ]
}

const reasonsOf = (uses: Uses) => ['attack', ...(uses.shield ? ['fake', 'ai', 'scraper', 'limit'] : [])]

export function judgeVisitors(places: ShieldPlaces, uses: Uses, attacks: string[]): string[] {
  const { map, page } = places
  const decide = (reason: string, condition: string) =>
    `http-request set-var(txn.why) str(${reason}) if ${UNDECIDED} !${FRIEND} ${condition}`
  const search = '{ var(txn.bot) -m beg search. }'
  return [
    `http-request set-var(txn.friend) bool(true) if { src,map_ip(${map('friends')}) -m found }`,
    ...(uses.pause
      ? [
          `http-request return status 503 content-type ${HTML} lf-file ${page('pause')} hdr cache-control no-store hdr retry-after 300 if ${has('pause')} !${FRIEND}`,
        ]
      : []),
    ...attacks.map((condition) => decide('attack', condition)),
    ...(uses.shield
      ? [
          `http-request set-var(txn.agent) req.fhdr(user-agent) if ${has('any')}`,
          `http-request set-var(txn.bot) var(txn.agent),lower,map_sub(${map('bots')}) if ${has('any')}`,
          `http-request set-var(txn.engine) src,map_ip(${map('crawlers')}) if ${search}`,
          `http-request track-sc3 src,concat(/,txn.bot) table crawlers if ${search} !{ var(txn.engine) -m found }`,
          decide('fake', '{ var(txn.engine) -m str fake }'),
          decide('ai', `{ var(txn.bot) -m str training } ${has('training')}`),
          decide('ai', `{ var(txn.bot) -m str training ai } ${has('robots')}`),
          decide('scraper', `{ var(txn.bot) -m str scraper } ${has('scrapers')}`),
          `http-request set-var(txn.limit) var(txn.id),map_str_int(${map('limits')}) if ${has('limit')}`,
          `http-request track-sc1 ${ADDRESS},concat(/,txn.id) table visits if ${has('limit')}`,
          decide('limit', `${has('limit')} { sc1_http_req_rate,sub(txn.limit) gt 0 }`),
        ]
      : []),
  ]
}

export function refuseVisitors(uses: Uses, { banAfter }: Settings): string[] {
  const reasons = reasonsOf(uses)
  return [
    ...settle(reasons, banAfter),
    ...(uses.shield ? [`http-request deny status 429 default-errorfiles if ${why('limit')}`] : []),
    `http-request deny status 403 default-errorfiles if ${why(...reasons.filter((reason) => reason !== 'limit'))}`,
  ]
}

export const wrongPassword = (condition: string, banAfter: number) => [
  `http-request set-var(txn.why) str(password) if ${condition} { req.hdr(authorization) -m found }`,
  ...settle(['password'], banAfter),
]

export function doubtVisitors({ map }: ShieldPlaces, secure: string, banAfter: number): string[] {
  const doubt = (condition: string) => `http-request set-var(txn.doubt) bool(true) if ${has('odd')} ${condition}`
  const believe = (condition: string) => `http-request set-var(txn.doubt) bool(false) if ${DOUBTED} ${condition}`
  const browser = '{ var(txn.agent) -m beg Mozilla/ }'
  return [
    `http-request set-var(txn.doubt) bool(true) if ${has('everyone')}`,
    doubt(ENDPOINT),
    doubt('!{ var(txn.agent) -m len ge 12 }'),
    doubt('{ var(txn.bot) -m str tool }'),
    doubt(`${browser} !{ var(txn.bot) -m found } !{ req.hdr(accept-language) -m found }`),
    doubt(
      `${browser} !{ var(txn.bot) -m found } ${secure} { req.hdr(accept) -m sub text/html } { var(txn.agent) -m sub Chrome/1 Firefox/1 } !{ req.hdr(sec-fetch-mode) -m found }`,
    ),
    ...(banAfter > 0 ? [doubt(`{ ${ADDRESS},table_gpc0(offenders) gt 0 }`)] : []),
    `http-request set-var(txn.pass) req.cook(${PASS_COOKIE}) if ${DOUBTED}`,
    `http-request set-var(txn.face) var(txn.agent),xxh64 if ${DOUBTED}`,
    believe(`{ var(txn.pass) -m found } !${ENDPOINT} { ${KNOWN_PASS},in_table(passes) }`),
    believe(FRIEND),
    believe('{ var(txn.bot) -m beg search. } !{ var(txn.engine) -m str fake }'),
    believe('{ path_beg /.well-known/ }'),
    `http-request set-var(txn.path) path if ${DOUBTED} ${has('free')}`,
    believe(`${has('free')} { var(txn.id),concat(,txn.path),map_beg(${map('free')}) -m found }`),
  ]
}

export function testVisitors({ page, key }: ShieldPlaces, secure: string): string[] {
  const passed = '{ var(txn.passed) -m bool }'
  const mark = (more: string) =>
    `http-request return status 204 hdr set-cookie "${PASS_COOKIE}=%[var(txn.pass)]; path=/; max-age=${PASS_SECONDS}; httponly; samesite=lax${more}" hdr cache-control no-store`
  return [
    `http-request set-var(txn.pass) url_param(p) if ${ENDPOINT}`,
    'http-request set-var(txn.stamp) var(txn.pass),field(1,-) if { var(txn.pass) -m found }',
    'http-request set-var(txn.nonce) var(txn.pass),field(2,-) if { var(txn.stamp) -m found }',
    `http-request set-var(txn.seed) ${PROOF},hmac(sha256,${key}),hex if { var(txn.nonce) -m found }`,
    `http-request set-var(txn.passed) bool(true) if { var(txn.seed),concat(-,txn.nonce),sha2(256),hex -m beg 0000 } { date,sub(txn.stamp) -m int 0:${PASS_SECONDS} }`,
    `http-request track-sc3 ${KNOWN_PASS} table passes if ${passed}`,
    `http-request set-var(txn.why) str(passed) if ${ENDPOINT} ${passed}`,
    `http-request set-var(txn.why) str(check) if !${passed} !${ENDPOINT}`,
    ...settle(['passed', 'check'], 0),
    `${mark('; secure')} if ${why('passed')} ${secure}`,
    `${mark('')} if ${why('passed')}`,
    `http-request return status 403 hdr cache-control no-store if ${ENDPOINT}`,
    `http-request return status 403 content-type "text/plain; charset=utf-8" string "Hier prüft Fairway erst deinen Browser. Öffne die Seite einmal darin." hdr cache-control no-store if ${why('check')} !{ req.hdr(accept) -m sub text/html }`,
    `http-request set-var(txn.stamp) date if ${why('check')}`,
    `http-request set-var(txn.seed) ${PROOF},hmac(sha256,${key}),hex if ${why('check')}`,
    `http-request return status 403 content-type ${HTML} lf-file ${page('check')} hdr cache-control no-store if ${why('check')}`,
  ]
}

export function watchAnswers({ page }: ShieldPlaces, uses: Uses, { banAfter }: Settings): string[] {
  const robots = '{ var(txn.robots) -m str'
  return [
    ...(uses.harden
      ? [
          `http-response set-header x-content-type-options nosniff if ${has('harden')} !{ res.hdr(x-content-type-options) -m found }`,
          `http-response set-header referrer-policy strict-origin-when-cross-origin if ${has('harden')} !{ res.hdr(referrer-policy) -m found }`,
          `http-response set-header x-frame-options SAMEORIGIN if ${has('harden')} !{ res.hdr(x-frame-options) -m found } !{ res.hdr(content-security-policy) -m sub frame-ancestors }`,
          `http-response del-header server if ${has('harden')}`,
          `http-response del-header x-powered-by if ${has('harden')}`,
        ]
      : []),
    'http-response allow if !{ status 404 500:504 }',
    ...(banAfter > 0
      ? [
          `http-response set-var(txn.why) str(scan) if { status 404 } { var(txn.trap) -m bool } !${FRIEND}`,
          `http-response track-sc2 var(txn.why),concat(/,txn.id) table tallies if ${why('scan')}`,
          `http-response sc-inc-gpc0(2) if ${why('scan')}`,
          `http-response track-sc0 ${ADDRESS} table offenders if ${why('scan')} !{ src ${PRIVATE} }`,
          `http-response sc-set-gpt0(0) ${CULPRIT},add(${STRIKES.scan}) if ${why('scan')} !{ src ${PRIVATE} }`,
          `http-response sc-inc-gpc0(0) if ${why('scan')} !{ src ${PRIVATE} }`,
        ]
      : []),
    ...(uses.shield
      ? ['training', 'all'].map(
          (kind) =>
            `http-response return status 200 content-type "text/plain; charset=utf-8" file ${page(`robots-${kind}`)} hdr cache-control "public, max-age=3600" if { status 404 } ${robots} ${kind} }`,
        )
      : []),
    ...(uses.ownErrors
      ? [500, 502, 503, 504].map(
          (code) => `http-response return status ${code} default-errorfiles if { status ${code} } { var(txn.reader) -m bool }`,
        )
      : []),
  ]
}

export const prepareAnswers = (uses: Uses, banAfter: number): string[] => [
  ...(banAfter > 0
    ? [`http-request set-var(txn.trap) bool(true) if { var(txn.flags) -m sub x } { path -m reg -i "${TRAPS.replaceAll('\\', '\\\\')}" }`]
    : []),
  ...(uses.shield
    ? [
        `http-request set-var(txn.robots) str(training) if { path /robots.txt } ${has('training')}`,
        `http-request set-var(txn.robots) str(all) if { path /robots.txt } ${has('robots')}`,
      ]
    : []),
  ...(uses.ownErrors ? [`http-request set-var(txn.reader) bool(true) if ${has('ownErrors')} { req.hdr(accept) -m sub text/html }`] : []),
]
