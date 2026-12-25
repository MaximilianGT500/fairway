import assert from 'node:assert/strict'
import { connect } from 'node:http2'
import { request } from 'node:https'
import { test, type TestContext } from 'node:test'
import { setTimeout as pause } from 'node:timers/promises'
import { AcmeError } from '../server/acme.ts'
import { CLOUDFLARE, cloudStates, readList } from '../server/cloud.ts'
import { selfSigned } from '../server/der.ts'
import { parseNetwork } from '../server/proxy/networks.ts'
import type { CertificateView, HostInput, Overview, RequestLine, Settings, ShieldView } from '../shared/types.ts'
import { NEEDS_PROXY, openWorld, proxyHost, service } from './welt.ts'

const EDGE = '198.51.100.7'
const LOCAL = ['127.0.0.0/8']
const CROWD = { family: 'ipv4', least: 5, broadest: 11 } as const

async function openEdge(t: TestContext, more: Partial<HostInput>, clouds = LOCAL, trusted: string[] = []) {
  const world = await openWorld(t, { clouds })
  const app = await service((path, headers) => ({
    status: 200,
    body: path === '/alles' ? JSON.stringify(headers) : `${headers['x-forwarded-for']} ${headers['x-forwarded-proto']}`,
  }))
  t.after(() => app.server.close())
  await world.setUp()
  if (trusted.length > 0) await world.ask('PUT', 'settings', { ...((await world.ask('GET', 'settings')).body as Settings), trusted })
  const saved = await world.ask('POST', 'hosts', proxyHost(['a.example.com'], app.port, more))
  assert.equal(saved.status, 201)
  const through = (address: string, path = '/', headers: Record<string, string> = {}) =>
    world.visit('a.example.com', path, {
      'cf-connecting-ip': address,
      'x-forwarded-for': `10.1.1.1, ${address}`,
      'x-forwarded-proto': 'https',
      ...headers,
    })
  const shield = async () => (await world.ask('GET', 'shield')).body as ShieldView
  return { ...world, through, shield, app }
}

test('über Cloudflare zählt die echte Adresse, für den Dienst und für die Anfragen', NEEDS_PROXY, async (t) => {
  const { through, visit, ask } = await openEdge(t, { cloudflare: 'on' })
  assert.equal((await through('203.0.113.9')).body, '203.0.113.9 https')
  assert.equal((await through('2001:db8::7')).body, '2001:db8::7 https')
  const seen = JSON.parse((await through('203.0.113.9', '/alles', { 'cf-ipcountry': 'DE' })).body) as Record<string, string>
  assert.deepEqual([seen['x-real-ip'], seen['cf-ipcountry'], seen['cf-connecting-ip']], ['203.0.113.9', 'DE', '203.0.113.9'])
  assert.equal((await visit('a.example.com')).body, '127.0.0.1 http')
  const lines = (await ask('GET', 'requests')).body as RequestLine[]
  assert.deepEqual(
    lines.map(({ client }) => client),
    ['127.0.0.1', '203.0.113.9', '2001:db8::7', '203.0.113.9'],
  )
})

test('fehlt die Angabe oder ist sie ersetzt, nimmt Fairway die nächstbeste', NEEDS_PROXY, async (t) => {
  const { through, visit } = await openEdge(t, { cloudflare: 'on' })
  assert.equal((await visit('a.example.com', '/', { 'x-forwarded-for': '198.51.100.1, 203.0.113.9' })).body, '203.0.113.9 http')
  assert.equal((await through('244.16.0.1', '/', { 'cf-connecting-ipv6': '2001:db8::7' })).body, '2001:db8::7 https')
  assert.equal((await through('203.0.113.9', '/', { 'cf-connecting-ipv6': '2001:db8::7' })).body, '203.0.113.9 https')
  assert.equal((await through('192.168.1.5')).body, '127.0.0.1 https')
  assert.equal((await through('kein.name')).body, '127.0.0.1 https')
})

test('von anderswo glaubt Fairway solche Angaben nicht und reicht sie nicht weiter', NEEDS_PROXY, async (t) => {
  const { through } = await openEdge(t, { cloudflare: 'on' }, ['198.51.100.0/24'])
  const seen = JSON.parse(
    (await through('203.0.113.9', '/alles', { 'cf-ipcountry': 'DE', 'true-client-ip': '203.0.113.9' })).body,
  ) as object
  assert.equal((seen as Record<string, string>)['x-forwarded-for'], '127.0.0.1')
  assert.deepEqual(
    Object.keys(seen).filter((name) => /^(cf-|true-)/.test(name)),
    [],
  )
})

test('ohne den Schalter bleibt alles wie vorher', NEEDS_PROXY, async (t) => {
  const { through } = await openEdge(t, {})
  assert.equal((await through('203.0.113.9')).body, '127.0.0.1 http')
})

test('„Immer HTTPS“ leitet Besucher nicht im Kreis, wenn Cloudflare selbst über HTTP kommt', NEEDS_PROXY, async (t) => {
  const { ask, through, visit, app } = await openEdge(t, { cloudflare: 'on' })
  const [chain = '', key = ''] = selfSigned(['a.example.com'], 30).split(/(?=-----BEGIN PRIVATE KEY-----)/)
  assert.equal((await ask('POST', 'certificates', { chain, key })).status, 201)
  await ask('PUT', 'hosts/1', proxyHost(['a.example.com'], app.port, { cloudflare: 'on', https: 'own', forceHttps: true }))
  assert.equal((await through('203.0.113.9')).body, '203.0.113.9 https')
  assert.equal((await through('203.0.113.9', '/', { 'x-forwarded-proto': 'http' })).status, 308)
  assert.equal((await visit('a.example.com')).status, 308)
})

test('nur über Cloudflare heißt: direkt kommt niemand hinein, außer den Ausnahmen', NEEDS_PROXY, async (t) => {
  const { ask, through, visit, shield, fairway } = await openEdge(t, { cloudflare: 'only' }, ['198.51.100.0/24'])
  const refused = await visit('a.example.com', '/', { accept: 'text/html' })
  assert.equal(refused.status, 403)
  assert.match(refused.body, /data-why="direct"/)
  assert.equal((await through('203.0.113.9')).status, 403)
  assert.equal(((await ask('GET', 'requests')).body as RequestLine[])[0]?.reason, 'direct')
  await fairway.shield.look()
  assert.equal((await shield()).sums.direct, 2)

  await ask('PUT', 'shield', { ...(await shield()).settings, friends: LOCAL })
  assert.equal((await visit('a.example.com')).body, '127.0.0.1 http')
  await ask('PUT', 'shield', { ...(await shield()).settings, friends: [] })
  const settings = (await ask('GET', 'settings')).body as Settings
  await ask('PUT', 'settings', { ...settings, trusted: LOCAL })
  assert.equal((await visit('a.example.com', '/', { 'x-forwarded-for': '203.0.113.9' })).body, '203.0.113.9 http')
})

test('steht zwischen Cloudflare und Fairway noch ein eigener Proxy, zählt trotzdem der Besucher', NEEDS_PROXY, async (t) => {
  const { visit, ask, app } = await openEdge(t, { cloudflare: 'only' }, ['198.51.100.0/24'], LOCAL)
  const chain = { 'cf-connecting-ip': '203.0.113.9', 'x-forwarded-for': `203.0.113.9, ${EDGE}`, 'x-forwarded-proto': 'https' }
  assert.equal((await visit('a.example.com', '/', chain)).body, '203.0.113.9 https')
  await ask('POST', 'hosts', proxyHost(['b.example.com'], app.port))
  assert.equal((await visit('b.example.com', '/', chain)).body, `${EDGE} https`)
})

test('Sperren und Grenzen treffen den Besucher und nie Cloudflare', NEEDS_PROXY, async (t) => {
  const { through, ask, shield, fairway } = await openEdge(t, { cloudflare: 'on', limit: 5, blockAttacks: true })
  const states = []
  for (let round = 0; round < 6; round++) states.push((await through('203.0.113.1')).status)
  assert.deepEqual(states, [200, 200, 200, 200, 200, 429])
  assert.equal((await through('203.0.113.2')).status, 200)

  await ask('POST', 'shield/bans', { network: '203.0.113.3', minutes: null })
  assert.equal((await through('203.0.113.3')).status, 403)
  await ask('PUT', 'shield', { ...(await shield()).settings, banAfter: 3 })
  for (let round = 0; round < 3; round++) await through('203.0.113.4', '/.env').catch(() => undefined)
  assert.equal((await through('203.0.113.4')).status, 403)
  await fairway.shield.look()
  assert.deepEqual((await shield()).bans.map(({ network }) => network).toSorted(), ['203.0.113.3/32', '203.0.113.4/32'])
})

test('wird jemand gesperrt, bleibt die gemeinsame Verbindung für die anderen offen', NEEDS_PROXY, async (t) => {
  const { ask, shield, app, httpPort } = await openEdge(t, { cloudflare: 'on', blockAttacks: true })
  await ask('PUT', 'shield', { ...(await shield()).settings, banAfter: 3 })
  const [listener] = app.server.listeners('request') as ((...parts: unknown[]) => void)[]
  app.server.removeAllListeners('request').on('request', (...parts) => void pause(500).then(() => listener!(...parts)))
  const edge = connect(`http://127.0.0.1:${httpPort}`)
  t.after(() => edge.close())
  const through = (address: string, path: string) =>
    new Promise<number>((resolve) => {
      const stream = edge.request({ ':path': path, ':authority': 'a.example.com', 'cf-connecting-ip': address })
      stream.on('response', (headers) => resolve(Number(headers[':status']))).on('error', () => resolve(0))
      stream.on('close', () => resolve(0)).resume()
    })
  const patient = through('203.0.113.1', '/')
  await pause(100)
  const states = []
  for (let round = 0; round < 4; round++) states.push(await through('203.0.113.4', '/.env'))
  assert.deepEqual([...states, await patient], [403, 403, 403, 403, 200])
})

test('auch ohne den Schalter sperrt Fairway keine Adresse von Cloudflare von selbst', NEEDS_PROXY, async (t) => {
  const { visit, ask, shield, fairway } = await openEdge(t, { blockAttacks: true }, ['198.51.100.0/24'], LOCAL)
  await ask('PUT', 'shield', { ...(await shield()).settings, banAfter: 2 })
  for (let round = 0; round < 5; round++) assert.equal((await visit('a.example.com', '/.env', { 'x-forwarded-for': EDGE })).status, 403)
  await fairway.shield.look()
  assert.deepEqual((await shield()).bans, [])
  assert.equal((await visit('a.example.com', '/', { 'x-forwarded-for': EDGE })).status, 200)
})

test('Let’s Encrypt bekommt seine Antwort auch über HTTPS', NEEDS_PROXY, async (t) => {
  const { ask, setUp, fairway, httpsPort } = await openWorld(t, {
    order: async ({ domains, publish }) => {
      await publish('merke', 'merke.antwort')
      const [chain = '', key = ''] = selfSigned(domains, 90).split(/(?=-----BEGIN PRIVATE KEY-----)/)
      return { chain, key }
    },
  })
  const app = await service(() => 'Dienst')
  t.after(() => app.server.close())
  await setUp()
  await ask('POST', 'hosts', proxyHost(['a.example.com'], app.port, { https: 'auto' }))
  await fairway.control.certificates.care()
  const body = await new Promise<string>((resolve, reject) =>
    request(
      {
        host: '127.0.0.1',
        port: httpsPort,
        path: '/.well-known/acme-challenge/merke',
        servername: 'a.example.com',
        headers: { host: 'a.example.com' },
        rejectUnauthorized: false,
        agent: false,
      },
      (answer) => answer.setEncoding('utf8').on('data', resolve),
    )
      .on('error', reject)
      .end(),
  )
  assert.equal(body, 'merke.antwort')
})

test('scheitert das Zertifikat hinter Cloudflare, steht dabei, was hilft', NEEDS_PROXY, async (t) => {
  const { ask, setUp, fairway } = await openWorld(t, {
    order: async ({ domains }) => {
      throw new AcmeError(`Unter ${domains[0]} antwortet ein anderer Server`, 'unauthorized')
    },
  })
  await setUp()
  await ask('POST', 'hosts', proxyHost(['a.example.com'], 80, { https: 'auto', cloudflare: 'on' }))
  await ask('POST', 'hosts', proxyHost(['b.example.com'], 80, { https: 'auto' }))
  await fairway.control.certificates.care()
  const details = ((await ask('GET', 'certificates')).body as CertificateView[]).map(({ state }) => state.detail)
  assert.match(details[0]!, /Always Use HTTPS/)
  assert.equal(details[1], 'Unter b.example.com antwortet ein anderer Server')
})

test('die Übersicht merkt, wenn der Schalter fehlt oder niemand über Cloudflare kommt', NEEDS_PROXY, async (t) => {
  const { ask, visit, fairway, app } = await openEdge(t, {})
  await ask('POST', 'hosts', proxyHost(['b.example.com'], app.port, { cloudflare: 'only' }))
  await fairway.store.keep('clouds', JSON.stringify({ at: Date.now(), networks: LOCAL }))
  for (let round = 0; round < 5; round++) await visit('a.example.com')
  const notes = async () => ((await ask('GET', 'overview')).body as Overview).notes.map(({ title, detail }) => `${title}: ${detail}`)
  assert.match((await notes())[0]!, /^a\.example\.com: Die Besucher kommen über Cloudflare/)
  await ask('PUT', 'hosts/1', proxyHost(['a.example.com'], app.port, { cloudflare: 'on' }))
  assert.deepEqual(await notes(), [])
})

test('die Netze von Cloudflare bleiben aktuell, ohne dass HAProxy neu lädt', NEEDS_PROXY, async (t) => {
  let answer = (url: string): string =>
    url.endsWith('v4')
      ? '127.0.0.0/11 192.0.2.0/24 192.0.3.0/24 192.0.4.0/24 192.0.5.0/24'
      : '2400:cb00::/32\n2606:4700::/32\n2a06:98c0::/29\n'
  const asked: string[] = []
  const { ask, setUp, fairway, visit } = await openWorld(t, {
    fetchClouds: async (url) => {
      asked.push(String(url))
      return new Response(answer(String(url)))
    },
  })
  const app = await service((_, headers) => String(headers['x-forwarded-for']))
  t.after(() => app.server.close())
  await setUp()
  const [now, day] = [Date.now(), 25 * 3600 * 1000]
  await fairway.clouds.care(now)
  assert.deepEqual(asked, [])

  await ask('POST', 'hosts', proxyHost(['a.example.com'], app.port, { cloudflare: 'on' }))
  const visitor = { 'cf-connecting-ip': '203.0.113.9' }
  assert.equal((await visit('a.example.com', '/', visitor)).body, '127.0.0.1')
  await fairway.clouds.care(now)
  assert.deepEqual(asked.toSorted(), ['https://www.cloudflare.com/ips-v4', 'https://www.cloudflare.com/ips-v6'])
  assert.equal(fairway.control.last()?.reloaded, false)
  assert.equal((await visit('a.example.com', '/', visitor)).body, '203.0.113.9')

  await fairway.clouds.care(now + 1000)
  assert.equal(asked.length, 2)
  answer = () => '<!doctype html><title>Wartung</title>'
  t.mock.method(console, 'error', () => undefined)
  await fairway.clouds.care(now + day)
  await fairway.clouds.care(now + day + 1000)
  assert.equal(asked.length, 4)
  assert.equal((await visit('a.example.com', '/', visitor)).body, '203.0.113.9')
})

test('die mitgelieferte Liste stimmt in sich, eine kaputte nimmt Fairway nicht an', () => {
  assert.equal(CLOUDFLARE.length, 22)
  assert.ok(CLOUDFLARE.every((text) => parseNetwork(text)?.text === text))
  const five = '192.0.2.0/24\n192.0.3.0/24\n192.0.4.0/24\n192.0.5.0/24\n'
  assert.equal(readList(`${five}192.0.6.0/24\n`, CROWD).length, 5)
  for (const wrong of [five, `${five}0.0.0.0/0`, `${five}2400:cb00::/32`, `${five}Hinweis`, '']) assert.throws(() => readList(wrong, CROWD))
})

test('gekürzte Adressen reichen, um Cloudflare zu erkennen', () => {
  const lines = (client: string, reason: RequestLine['reason'] = null) =>
    Array.from({ length: 5 }, () => ({ hostId: 1, client, reason }) as RequestLine)
  const state = (cloudflare: HostInput['cloudflare'], seen: RequestLine[]) => cloudStates(seen, [{ id: 1, cloudflare }], CLOUDFLARE).get(1)
  assert.equal(state('off', lines('172.70.1.x')), 'missed')
  assert.equal(state('off', lines('2606:4700:10::x')), 'missed')
  assert.equal(state('off', lines('104.28.1.9')), undefined)
  assert.equal(state('off', lines('172.70.1.x').slice(1)), undefined)
  assert.equal(state('only', lines('203.0.113.x', 'direct')), 'bypassed')
  assert.equal(state('only', [...lines('203.0.113.x', 'direct'), ...lines('203.0.113.x')]), undefined)
  assert.equal(state('on', lines('172.70.1.x')), undefined)
})
