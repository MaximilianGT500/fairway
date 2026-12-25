import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { createHash, createHmac } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { connect } from 'node:net'
import { availableParallelism, cpus, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as pause } from 'node:timers/promises'
import { CLOUDFLARE } from '../server/cloud.ts'
import { selfSigned } from '../server/der.ts'
import { busyTime, readWrk, RESOLVE_LOCALLY } from '../server/measure.ts'
import { Engine, hotMemory, proxyVersion, recentEnough } from '../server/proxy/engine.ts'
import { PASS_COOKIE } from '../server/proxy/pages.ts'
import { planFor } from '../server/proxy/plan.ts'
import { DEFAULT_SETTINGS } from '../server/store.ts'
import { OPEN, type Host } from '../shared/types.ts'
import { bareHaproxy, managerNginx, tunedNginx, type Ports } from './gegner.ts'

const DOMAIN = 'app.example.com'
const PORTS: Ports = { target: 19000, http: 18080, https: 18443 }
const PROXY_CORE = 0
const LOAD_CORE = 1
const HAPROXY = process.env.HAPROXY_BIN ?? 'haproxy'
const NGINX = process.env.NGINX_BIN ?? 'nginx'

const PASS_KEY = Buffer.from('nur für die Messung').toString('base64')
const BROWSER = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36'
const ROBOT = 'Mozilla/5.0 (compatible; GPTBot/1.3; +https://openai.com/gptbot)'
const GUARDED = ['Fairway', 'Fairway mit Angriffsschutz', 'Fairway mit vollem Schutz']

function passFor(address: string, agent: string): string {
  const stamp = Math.floor(Date.now() / 1000)
  const seed = createHmac('sha256', Buffer.from(PASS_KEY, 'base64')).update(`${address}/${stamp}/${agent}`).digest('hex').toUpperCase()
  for (let nonce = 0; ; nonce++)
    if (createHash('sha256').update(`${seed}-${nonce}`).digest('hex').startsWith('0000')) return `${stamp}-${nonce}`
}

const headers = (values: Record<string, string>) => Object.entries(values).flatMap(([name, value]) => ['-H', `${name}: ${value}`])

interface Case {
  title: string
  secure: boolean
  path: string
  options: string[]
  only?: string[]
  refused?: boolean
}

const CASES: Case[] = [
  { title: 'HTTP, 13 Byte, 64 Verbindungen', secure: false, path: '/0', options: ['-c64'] },
  { title: 'HTTPS, 1 KB, 64 Verbindungen', secure: true, path: '/1', options: ['-c64'] },
  { title: 'HTTPS, 1 MB, 16 Verbindungen', secure: true, path: '/4', options: ['-c16'] },
  { title: 'HTTPS, jede Anfrage mit neuer Verbindung', secure: true, path: '/0', options: ['-c32', '-H', 'Connection: close'] },
  {
    title: 'HTTPS, 1 KB, Browser mit bestandener Prüfung',
    secure: true,
    path: '/1',
    options: [
      '-c64',
      ...headers({
        'User-Agent': BROWSER,
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'de-DE,de;q=0.9,en;q=0.8',
        'Sec-Fetch-Mode': 'navigate',
        Cookie: `${PASS_COOKIE}=${passFor('127.0.0.1', BROWSER)}`,
      }),
    ],
    only: GUARDED,
  },
  {
    title: 'HTTPS, abgewiesener KI-Crawler',
    secure: true,
    path: '/1',
    options: ['-c64', ...headers({ 'User-Agent': ROBOT, Accept: '*/*' })],
    only: ['Fairway mit vollem Schutz'],
    refused: true,
  },
]

interface Candidate {
  name: string
  command: string[]
}

const works = (program: string, ...options: string[]) => spawnSync(program, options).error === undefined
const need = (fine: boolean, message: string) => {
  if (fine) return
  console.error(message)
  process.exit(1)
}

need(process.platform === 'linux' && availableParallelism() > 1, 'Die Messung braucht Linux und mindestens zwei Kerne')
need(recentEnough(proxyVersion(HAPROXY)), 'Dafür fehlt HAProxy 3.4 oder neuer. Den Pfad setzt du mit HAPROXY_BIN')
for (const tool of ['wrk', 'cc', 'taskset']) need(works(tool, '--version'), `Dafür fehlt das Programm ${tool}`)

const options = new Map(process.argv.slice(2).map((option) => option.split('=') as [string, string]))
const rounds = Number(options.get('runden') ?? 3)
const seconds = Number(options.get('sekunden') ?? 4)

const folder = mkdtempSync(join(tmpdir(), 'fairway-leistung-'))
const file = (name: string, text: string) => {
  writeFileSync(join(folder, name), text)
  return join(folder, name)
}
const pem = selfSigned([DOMAIN], 30)
file('certificate.pem', pem)
const script = file('resolve.lua', RESOLVE_LOCALLY)

const host = (id: number, domain: string, more: Partial<Host> = {}): Host => ({
  ...OPEN,
  id,
  kind: 'proxy',
  domains: [domain],
  target: { scheme: 'http', host: '127.0.0.1', port: PORTS.target, verify: false },
  paths: [],
  redirect: null,
  https: 'own',
  forceHttps: false,
  hsts: 'off',
  blockAttacks: false,
  cache: false,
  accessId: null,
  enabled: true,
  createdAt: 0,
  changedAt: 0,
  ...more,
})

function fairway(name: string, hosts: Host[]): Candidate {
  const engine = new Engine({ folder: join(folder, name.replace(/\W+/g, '-')), program: HAPROXY })
  engine.save(
    planFor(
      {
        hosts,
        streams: [],
        access: [],
        certificates: new Map([['1.pem', { pem, names: [DOMAIN] }]]),
        challenges: new Map(),
        settings: DEFAULT_SETTINGS,
        bans: [],
        clouds: CLOUDFLARE,
        crawlers: new Map(),
        passKey: PASS_KEY,
        loginKey: Buffer.alloc(32, 7).toString('base64'),
        probeName: 'probe.fairway.internal',
      },
      {
        folder: engine.folder,
        httpPort: PORTS.http,
        httpsPort: PORTS.https,
        ipv6: false,
        hotMemory: hotMemory(),
        resolve: (address) => address,
      },
    ),
  )
  return { name, command: [HAPROXY, '-db', '-f', engine.at('haproxy.cfg')] }
}

const others = Array.from({ length: 999 }, (_, index) => host(index + 2, `dienst-${index}.example.com`, { https: 'off' }))
const candidates: Candidate[] = [
  fairway('Fairway', [host(1, DOMAIN)]),
  fairway('Fairway mit 1.000 Hosts', [host(1, DOMAIN), ...others]),
  fairway('Fairway mit Angriffsschutz', [host(1, DOMAIN, { blockAttacks: true })]),
  fairway('Fairway mit vollem Schutz', [
    host(1, DOMAIN, { blockAttacks: true, ai: 'all', scrapers: true, check: 'all', limit: 1_000_000_000, harden: true, ownErrors: true }),
  ]),
  { name: 'HAProxy ohne Extras', command: [HAPROXY, '-db', '-f', file('haproxy.cfg', bareHaproxy(folder, PORTS, hotMemory()))] },
  ...(works(NGINX, '-v')
    ? [
        { name: 'nginx, abgestimmt', command: [NGINX, '-c', file('tuned.conf', tunedNginx(folder, PORTS))] },
        { name: 'nginx wie im NginxProxyManager', command: [NGINX, '-c', file('manager.conf', managerNginx(folder, PORTS))] },
      ]
    : []),
]

const pinned = (core: number, command: string[]) => ['taskset', ['-c', String(core), ...command]] as const

const open = (port: number) =>
  new Promise<boolean>((done) => {
    const socket = connect(port, '127.0.0.1')
    socket.once('connect', () => (socket.destroy(), done(true)))
    socket.once('error', () => done(false))
  })

async function start(command: string[], port: number, core: number): Promise<ChildProcess> {
  const child = spawn(...pinned(core, command), { stdio: ['ignore', 'ignore', 'pipe'] })
  let messages = ''
  child.stderr.on('data', (part) => (messages += String(part)))
  for (let round = 0; round < 100; round++) {
    if (await open(port)) return child
    await pause(50)
  }
  child.kill('SIGKILL')
  throw new Error(`${command[0]} startet nicht\n${messages}`)
}

async function stop(child: ChildProcess) {
  const ended = new Promise((done) => child.once('exit', done))
  child.kill('SIGTERM')
  await Promise.race([ended, pause(2000).then(() => child.kill('SIGKILL'))])
}

const family = (id: number): number[] => [
  id,
  ...readFileSync(`/proc/${id}/task/${id}/children`, 'utf8').split(' ').filter(Boolean).map(Number).flatMap(family),
]
const busy = (id: number) => family(id).reduce((sum, member) => sum + busyTime(member), 0)

const load = (command: string[]) =>
  new Promise<string>((done) => {
    let text = ''
    const tool = spawn(...pinned(LOAD_CORE, command))
    tool.stdout.on('data', (part) => (text += String(part)))
    tool.on('close', () => done(text))
  })

interface Sample {
  rate: number
  cost: number
  p99: number
  errors: number
}

const casesFor = (name: string) => CASES.filter(({ only }) => only?.includes(name) ?? name !== 'Fairway mit vollem Schutz')
const median = (values: number[]) => values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)]!
const samples = new Map<string, Sample[]>()
const origin = join(folder, 'ziel')
need(
  spawnSync('cc', ['-O2', '-o', origin, resolve(import.meta.dirname, 'ziel.c')], { stdio: 'inherit' }).status === 0,
  'Das Ziel lässt sich nicht übersetzen',
)
const target = await start([origin, String(PORTS.target)], PORTS.target, LOAD_CORE)

try {
  for (let round = 1; round <= rounds; round++) {
    for (const { name, command } of candidates) {
      const proxy = await start(command, PORTS.http, PROXY_CORE)
      for (const { title, secure, path, options: extra, refused } of casesFor(name)) {
        const address = secure ? `https://${DOMAIN}:${PORTS.https}${path}` : `http://${DOMAIN}:${PORTS.http}${path}`
        const request = (time: number) => ['wrk', '-t1', `-d${time}s`, '--latency', '-s', script, ...extra, address]
        await load(request(1))
        const before = busy(proxy.pid!)
        const { requests, rate, p99, errors: failures } = readWrk(await load(request(seconds)))
        const errors = refused ? requests - failures : failures
        const cost = (busy(proxy.pid!) - before) / requests
        samples.set(`${title} ${name}`, [...(samples.get(`${title} ${name}`) ?? []), { rate, cost, p99, errors }])
      }
      await stop(proxy)
    }
    console.error(`Runde ${round} von ${rounds}`)
  }
} finally {
  await stop(target)
  rmSync(folder, { recursive: true, force: true })
}

const figure = (value: number, digits = 0) =>
  value.toLocaleString('de-DE', { minimumFractionDigits: digits, maximumFractionDigits: digits })
console.log(
  `HAProxy ${proxyVersion(HAPROXY)} auf ${cpus()[0]?.model ?? 'unbekannter CPU'}, ein Kern für den Proxy, Median aus ${rounds} Runden`,
)
for (const { title, only } of CASES) {
  console.log(`\n| ${title} | Anfragen /s | Rechenzeit je Anfrage | p99 | Fehler |\n| --- | ---: | ---: | ---: | ---: |`)
  for (const { name } of candidates.filter((candidate) => only?.includes(candidate.name) ?? samples.has(`${title} ${candidate.name}`))) {
    const found = samples.get(`${title} ${name}`)!
    const middle = (key: keyof Sample) => median(found.map((sample) => sample[key]))
    const failures = found.reduce((sum, { errors }) => sum + errors, 0)
    console.log(
      `| ${name} | ${figure(middle('rate'))} | ${figure(middle('cost'), 1)} µs | ${figure(middle('p99'), 1)} ms | ${figure(failures)} |`,
    )
  }
}
