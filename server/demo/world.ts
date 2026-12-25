import { DEMO_LOGIN } from '../../shared/demo.ts'
import { OPEN, type HostInput, type Reason } from '../../shared/types.ts'
import { AcmeError } from '../acme.ts'
import { hashPassword, loginHash } from '../auth.ts'
import type { CertificateWorld } from '../certificates.ts'
import type { Control } from '../control.ts'
import { selfSigned } from '../der.ts'
import { demoCpu, demoFlow, demoMemory } from './machine.ts'
import type { Store } from '../store.ts'

const HOUR = 3600
const DAY = 24 * HOUR
export const AGENT = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36'

export const SERVICES: Record<string, { port: number; delay: number; trouble: number }> = {
  shop: { port: 4101, delay: 9, trouble: 0.004 },
  blog: { port: 4102, delay: 24, trouble: 0.001 },
  api: { port: 4103, delay: 4, trouble: 0.021 },
  wolke: { port: 4104, delay: 38, trouble: 0 },
  statistik: { port: 4105, delay: 61, trouble: 0 },
}
export const SILENT = 4199

export const PATHS = [
  '/',
  '/preise',
  '/anmelden',
  '/konto',
  '/suche?q=tasse',
  '/assets/app.js',
  '/assets/app.css',
  '/bilder/titel.webp',
  '/v1/artikel/4711',
  '/gibt-es-nicht',
]

export const GUESTS: [agent: string, path: string][] = [
  ['Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; GPTBot/1.3; +https://openai.com/gptbot)', '/'],
  ['Mozilla/5.0 (compatible; Bytespider; spider-feedback@example.com)', '/preise'],
  ['Mozilla/5.0 (compatible; AhrefsBot/7.0; +http://ahrefs.com/robot/)', '/suche?q=tasse'],
  ['python-requests/2.32.3', '/'],
  [AGENT, '/.env'],
  [AGENT, '/wp-login.php'],
]

const host = (domains: string[], target: string, port: number, more: Partial<HostInput> = {}): HostInput => ({
  ...OPEN,
  kind: 'proxy',
  domains,
  target: { scheme: 'http', host: target, port, verify: false },
  paths: [],
  redirect: null,
  https: 'auto',
  forceHttps: false,
  hsts: 'off',
  blockAttacks: false,
  cache: false,
  accessId: null,
  enabled: true,
  ...more,
})

export const HOSTS: { input: HostInput; load: number }[] = [
  {
    load: 19_700,
    input: host(['shop.example.com', 'www.shop.example.com'], 'shop', 4101, {
      cloudflare: 'on',
      cache: true,
      blockAttacks: true,
      ai: 'training',
      scrapers: true,
      check: 'suspicious',
      free: ['/api'],
      harden: true,
      ownErrors: true,
      paths: [{ path: '/api', scheme: 'http', host: 'api', port: 4103, verify: false }],
    }),
  },
  { load: 12_400, input: host(['api.example.com'], 'api', 4103, { limit: 200, blockAttacks: true }) },
  { load: 4_400, input: host(['blog.example.com'], 'blog', 4102, { cache: true, ai: 'all', scrapers: true, log: 'short' }) },
  { load: 2_000, input: host(['wolke.example.com'], 'wolke', 4104, { accessId: 1, blockAttacks: true }) },
  { load: 320, input: host(['statistik.intern.example'], 'statistik', 4105, { https: 'off', accessId: 2 }) },
  { load: 850, input: host(['spiele.example.com'], '127.0.0.1', SILENT) },
  {
    load: 0,
    input: host(['alt.example.com'], '', 0, {
      kind: 'redirect',
      target: null,
      redirect: { url: 'https://shop.example.com', code: 301, keepPath: true },
    }),
  },
  { load: 0, input: host(['neu.example.org'], 'blog', 4102) },
  { load: 0, input: host(['werkstatt.example.com'], 'wolke', 4104, { https: 'off', pause: true }) },
]

export const REFUSED: Partial<Record<Reason, [hostId: number, perHour: number][]>> = {
  ai: [
    [1, 574],
    [3, 322],
  ],
  scraper: [
    [1, 238],
    [3, 84],
  ],
  attack: [
    [1, 98],
    [2, 56],
    [4, 28],
  ],
  scan: [[1, 126]],
  password: [[4, 14]],
  fake: [[1, 14]],
  limit: [[2, 168]],
  check: [[1, 266]],
  passed: [[1, 182]],
  ban: [[0, 112]],
}

export const order: NonNullable<CertificateWorld['order']> = async ({ domains }) => {
  if (domains[0] === 'neu.example.org')
    throw new AcmeError(`Für ${domains[0]} gibt es noch keinen DNS-Eintrag, der auf diesen Server zeigt`, 'dns')
  const [chain = '', key = ''] = selfSigned(domains, 90).split(/(?=-----BEGIN PRIVATE KEY-----)/)
  return { chain, key }
}

export function wave(at: number): number {
  const time = new Date(at * 1000)
  const day = (time.getHours() + time.getMinutes() / 60) / 24
  return 0.28 + 0.72 * Math.max(0, Math.sin((day - 0.27) * Math.PI * 1.35)) ** 1.4
}

export async function fill({ store, control }: { store: Store; control: Control }) {
  const now = Math.floor(Date.now() / 1000)

  for (const [name, email, role] of [
    ['Emi Berg', DEMO_LOGIN.email, 'admin'],
    ['Mia Lindner', 'mia@example.com', 'admin'],
    ['Lea Falk', 'lea@example.com', 'viewer'],
  ] as const)
    store.run(
      'insert into users (name, email, password, role, created_at, last_seen) values (?, ?, ?, ?, ?, ?)',
      name,
      email,
      await hashPassword(DEMO_LOGIN.password),
      role,
      (now - 40 * DAY) * 1000,
      name === 'Lea Falk' ? null : (now - 5 * HOUR) * 1000,
    )
  for (const [slot, name, mode, networks, people] of [
    [0, 'Team', 'any', ['203.0.113.0/24'], ['emi', 'mia', 'lea']],
    [1, 'Nur im Büro', 'all', ['203.0.113.0/26', '127.0.0.0/8'], []],
  ] as const) {
    const { id } = store.run(
      'insert into access (slot, name, mode, networks, forward_login, created_at) values (?, ?, ?, ?, 0, ?)',
      slot,
      name,
      mode,
      JSON.stringify(networks),
      (now - 30 * DAY) * 1000,
    )
    for (const person of people)
      store.run(
        'insert into logins (access_id, name, hash) values (?, ?, ?)',
        id,
        person,
        loginHash(store.loginKey, person, DEMO_LOGIN.password),
      )
  }
  store.saveSettings({ ...store.settings(), friends: ['203.0.113.0/26'], look: { ...store.settings().look, contact: 'hilfe@example.com' } })

  const book = (hostId: number, span: number, at: number, requests: number, share: number, ms: number) => {
    const failed = Math.round(requests * share)
    const refused = Math.round((requests - failed) * 0.017)
    store.run(
      'insert or replace into traffic (host_id, span, at, good, refused, failed, bytes, ms) values (?, ?, ?, ?, ?, ?, ?, ?)',
      hostId,
      span,
      at,
      requests - failed - refused,
      refused,
      failed,
      requests * 5200,
      Math.round(requests * ms),
    )
  }
  const noteAt = (days: number, user: string, action: string, subject: string, detail = '') => {
    store.note(user, action, subject, detail)
    store.run('update events set at = ? where id = (select max(id) from events)', (now - days * DAY) * 1000)
  }
  noteAt(40, 'Emi Berg', 'Fairway eingerichtet', 'Emi Berg')
  noteAt(39.9, 'Emi Berg', 'Zugang angelegt', 'Mia Lindner')
  noteAt(39.8, 'Emi Berg', 'Zugang angelegt', 'Lea Falk')
  HOSTS.forEach(({ input }, index) => {
    const id = control.saveHost(input)
    const days = 36 - index * 4
    store.run('update hosts set created_at = ? where id = ?', (now - days * DAY) * 1000, id)
    noteAt(days, index % 3 === 0 ? 'Mia Lindner' : 'Emi Berg', 'Host angelegt', input.domains[0]!)
  })
  noteAt(2.6, 'Mia Lindner', 'Schutz geändert', 'Schutz')
  noteAt(2, 'Mia Lindner', 'Adresse gesperrt', '192.0.2.0/28', 'Schickt seit Tagen Spam über das Kontaktformular')
  noteAt(1.2, 'Emi Berg', 'Fehlerseiten geändert', 'Fehlerseiten')
  for (const span of [300, HOUR])
    for (let step = 1; step <= (span === HOUR ? 7 * 24 : 24); step++) {
      const at = Math.floor(now / span) * span - step * span
      let total = 0
      HOSTS.forEach(({ input, load }, index) => {
        const requests = Math.round(((load * span) / HOUR) * wave(at) * (0.82 + Math.random() * 0.36))
        if (requests === 0) return
        total += requests
        const service = SERVICES[input.target?.host ?? '']
        const trouble = load === 850 ? 1 : (service?.trouble ?? 0) + (step === 9 && index === 1 ? 0.18 : 0)
        book(index + 1, span, at, requests, trouble, service?.delay ?? 5000)
      })
      book(0, span, at, total, step === 9 ? 0.06 : 0.027, 14)
    }
  for (let step = 1; step <= 30; step++) {
    const at = Math.floor(now / HOUR) * HOUR - step * HOUR
    for (const [reason, places] of Object.entries(REFUSED))
      for (const [hostId, perHour] of places) {
        const flood = step === 7 && reason === 'attack' ? 14 : 1
        const count = Math.round(perHour * (0.5 + Math.random()) * flood)
        if (count > 0) store.run('insert into refusals (at, host_id, reason, count) values (?, ?, ?, ?)', at, hostId, reason, count)
      }
  }
  for (const [network, reason, detail, ago, minutes] of [
    ['198.51.100.23/32', 'attack', 'shop.example.com', 12, 60],
    ['198.51.100.77/32', 'scan', 'shop.example.com', 31, 60],
    ['2001:db8:51:3::/64', 'password', 'wolke.example.com', 44, 60],
    ['192.0.2.0/28', 'own', 'Schickt seit Tagen Spam über das Kontaktformular', 2900, null],
  ] as const)
    store.run(
      'insert into bans (network, reason, detail, since, until) values (?, ?, ?, ?, ?)',
      network,
      reason,
      detail,
      (now - ago * 60) * 1000,
      minutes === null ? null : (now + (minutes - ago) * 60) * 1000,
    )
  for (const [engine, real, fake] of [
    ['google', 31, 4],
    ['bing', 12, 0],
    ['apple', 6, 1],
  ] as const)
    for (let index = 0; index < real + fake; index++)
      store.run(
        'insert into crawlers (address, engine, genuine, at) values (?, ?, ?, ?)',
        `2001:db8:${engine.charCodeAt(0).toString(16)}::${(index + 1).toString(16)}`,
        engine,
        index < real ? 1 : 0,
        (now - index * HOUR) * 1000,
      )
  for (const [span, rows] of [
    [60, 180],
    [900, 7 * 96],
  ] as const)
    for (let step = 1; step <= rows; step++) {
      const at = Math.floor(now / span) * span - step * span
      const cpu = demoCpu(at)
      store.run(
        'insert or replace into machine (span, at, samples, cpu, top, memory, disk, received, sent) values (?, ?, 1, ?, ?, ?, ?, ?, ?)',
        span,
        at,
        cpu,
        cpu * 1.4,
        demoMemory(at),
        0.38,
        Math.round(demoFlow(at) * span),
        Math.round(demoFlow(at) * 6 * span),
      )
    }
  store.run(
    "insert into providers (kind, name, issuer, client_id, client_secret, by_email, enabled, created_at) values ('github', 'GitHub', '', 'fairway-demo', 'demo', 0, 1, ?), ('oidc', 'Authentik', 'https://auth.example.com/application/o/fairway/', 'fairway', 'demo', 1, 1, ?)",
    (now - 9 * DAY) * 1000,
    (now - 3 * DAY) * 1000,
  )
  store.run(
    "insert into identities (provider_id, subject, user_id, label, created_at) values (1, '4711', 1, 'emi-berg', ?)",
    (now - 9 * DAY) * 1000,
  )
  store.run(
    "insert into passkeys (id, user_id, name, key, counter, transports, created_at, used_at) values ('demo-1', 1, 'Emis iPhone', '', 12, '[]', ?, ?), ('demo-2', 1, 'Mein Laptop', '', 4, '[]', ?, ?)",
    (now - 20 * DAY) * 1000,
    (now - 5 * HOUR) * 1000,
    (now - 8 * DAY) * 1000,
    (now - 2 * DAY) * 1000,
  )
  store.run("update users set second = 'JBSWY3DPEHPK3PXP' where id = 2")
  store.run(
    'insert into templates (name, data, created_at) values (?, ?, ?)',
    'Interne Apps',
    JSON.stringify(host([], 'wolke', 4104, { accessId: 2, ai: 'all', scrapers: true, blockAttacks: true })),
    (now - 14 * DAY) * 1000,
  )
  store.run(
    "insert into streams (name, port, host, target_port, enabled, created_at) values ('Spielserver', 25565, '127.0.0.1', 4101, 1, ?)",
    (now - 12 * DAY) * 1000,
  )
}
