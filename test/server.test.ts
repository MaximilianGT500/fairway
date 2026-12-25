import assert from 'node:assert/strict'
import { request } from 'node:http'
import type { Socket } from 'node:net'
import { test } from 'node:test'
import { setTimeout as pause } from 'node:timers/promises'
import { createMachine, readMemory, readTicks, readTraffic, type MachineSource } from '../server/machine.ts'
import { openStore } from '../server/store.ts'
import { READY } from '../shared/templates.ts'
import type { HostTemplate, HostView, LivePoint, MachineBucket, Overview, Saved, Settings } from '../shared/types.ts'
import { hostInput } from '../server/rules.ts'
import { NEEDS_PROXY, openWorld, proxyHost, service } from './welt.ts'

const TRAFFIC = `Inter-|   Receive                                                |  Transmit
 face |bytes    packets errs drop fifo frame compressed multicast|bytes    packets errs drop fifo colls carrier compressed
    lo: 999 1 0 0 0 0 0 0 999 1 0 0 0 0 0 0
  eth0:RECEIVED 1 0 0 0 0 0 0 SENT 1 0 0 0 0 0 0
docker0: 555 1 0 0 0 0 0 0 555 1 0 0 0 0 0 0`

test('Werte des Servers kommen richtig aus /proc', () => {
  assert.deepEqual(readTicks('cpu  100 0 50 800 50 0 0 0 0 0\ncpu0 1 2 3 4'), { whole: 1000, busy: 150 })
  assert.deepEqual(readMemory('MemTotal: 1000 kB\nMemFree: 100 kB\nMemAvailable: 400 kB\nSwapTotal: 0 kB\nSwapFree: 0 kB'), {
    memory: { total: 1024000, used: 614400 },
    swap: null,
  })
  assert.deepEqual(readTraffic(TRAFFIC.replace('RECEIVED', ' 1200').replace('SENT', '300')), { received: 1200, sent: 300 })
  assert.equal(readTicks(''), null)
})

test('Auslastung und Durchsatz zählen vom letzten Blick an und landen im Verlauf', async () => {
  let at = 1_800_000_000_000
  let round = 0
  const source: MachineSource = {
    read: () => {
      round += 1
      return {
        stat: `cpu ${round * 25} 0 0 ${round * 75} 0 0 0 0`,
        memory: 'MemTotal: 1000 kB\nMemAvailable: 250 kB',
        traffic: TRAFFIC.replace('RECEIVED', String(round * 5000)).replace('SENT', String(round * 1000)),
        load: '0.42 0.3 0.2 1/100 1',
        uptime: '5000.5 1',
      }
    },
    disk: () => Promise.resolve({ used: 90, total: 100 }),
    heat: () => 51,
  }
  const machine = createMachine(openStore(':memory:'), source, () => at)
  at += 5000
  assert.deepEqual([(await machine.look())?.cpu, machine.now()?.received], [0.25, 1000], 'Schon der erste Blick zeigt echte Werte')
  at += 5000
  const seen = await machine.look()
  assert.deepEqual([seen?.cpu, seen?.received, seen?.sent, seen?.load, seen?.heat], [0.25, 1000, 200, 0.42, 51])
  machine.book(5)
  at += 5000
  await machine.look()
  machine.book(5)
  const last = machine.rows('hour').at(-1) as MachineBucket
  assert.deepEqual([last.cpu, last.memory, last.disk, last.received, last.sent], [0.25, 0.75, 0.9, 10_000, 2000])
  assert.equal(machine.rows('week').length, 84)
})

test('Warnungen erscheinen, sobald ein Wert über der Grenze liegt', async (t) => {
  const { ask, setUp, fairway } = await openWorld(t, { start: false })
  await setUp()
  await fairway.machine.look()
  const titles = async (warnMemory: number) => {
    fairway.store.saveSettings({ ...fairway.store.settings(), warnCpu: 0, warnDisk: 0, warnMemory })
    return ((await ask('GET', 'overview')).body as Overview).notes.map(({ title }) => title)
  }
  assert.ok((await titles(1)).includes('Der Arbeitsspeicher ist fast voll'))
  assert.ok(!(await titles(0)).includes('Der Arbeitsspeicher ist fast voll'))
})

test('Die Grenzen für Warnungen lassen sich speichern', NEEDS_PROXY, async (t) => {
  const { ask, setUp } = await openWorld(t)
  await setUp()
  const settings = (await ask('GET', 'settings')).body as object
  assert.equal((await ask('PUT', 'settings', { ...settings, warnCpu: 70, warnMemory: 80, warnDisk: 0 })).status, 200)
  const { warnCpu, warnMemory, warnDisk } = (await ask('GET', 'settings')).body as Settings
  assert.deepEqual([warnCpu, warnMemory, warnDisk], [70, 80, 0])
  assert.equal((await ask('PUT', 'settings', { ...settings, warnCpu: 101 })).status, 400)
})

test('Messwerte für Prometheus gibt es nur mit Schlüssel', async (t) => {
  const { ask, setUp, fairway } = await openWorld(t, { start: false })
  await setUp()
  const read = (key?: string) => fairway.app.request('/metrics', key ? { headers: { authorization: `Bearer ${key}` } } : {})
  assert.equal((await read()).status, 404)
  const { key } = (await ask('POST', 'metrics-key')).body as { key: string }
  assert.equal((await read()).status, 401)
  assert.equal((await read('falsch')).status, 401)
  await ask('POST', 'hosts', proxyHost(['a.example.com'], 80)).catch(() => undefined)
  const text = await (await read(key)).text()
  assert.match(text, /^fairway_info\{version="0\.0\.0"\} 1$/m)
  for (const line of text.trim().split('\n')) assert.match(line, /^(?:# (?:HELP|TYPE) \S+ .+|[a-z_0-9]+(?:\{.*\})? -?[\d.e+-]+)$/)
  await ask('DELETE', 'metrics-key')
  assert.equal((await read(key)).status, 404)
})

test('jede fertige Vorlage ergibt einen gültigen Host', () => {
  assert.equal(new Set(READY.map(({ key }) => key)).size, READY.length)
  for (const { key, host, port, scheme, set } of READY) {
    const input = proxyHost(['a.example.com'], port ?? 80, {
      ...set,
      target: { scheme: scheme ?? 'http', host: host ?? 'app', port: port ?? 80, verify: false },
    })
    assert.ok(hostInput.safeParse(input).success, key)
  }
})

test('eigene Vorlagen merken sich alles außer den Domains', NEEDS_PROXY, async (t) => {
  const { ask, setUp } = await openWorld(t)
  await setUp()
  const { item } = (await ask('POST', 'hosts', proxyHost(['a.example.com'], 4000, { ai: 'all', idle: 600 }))).body as Saved<HostView>
  assert.equal((await ask('POST', 'templates', { name: 'Intern', hostId: item.id })).status, 201)
  assert.equal((await ask('POST', 'templates', { name: 'intern', hostId: item.id })).status, 400)
  const [template] = (await ask('GET', 'templates')).body as HostTemplate[]
  assert.deepEqual(
    [template?.data.ai, template?.data.idle, template?.data.target?.port, 'domains' in template!.data],
    ['all', 600, 4000, false],
  )
  assert.equal((await ask('DELETE', `templates/${template!.id}`)).status, 200)
  assert.equal(((await ask('GET', 'templates')).body as unknown[]).length, 0)
})

async function echo() {
  const { server, port } = await service(() => 'nur http')
  server.on('upgrade', (incoming, socket: Socket) => {
    socket.write(
      'HTTP/1.1 101 Switching Protocols\r\nupgrade: websocket\r\nconnection: Upgrade\r\nsec-websocket-accept: s3pPLMBiTxaQ9kYGzzhZRbK+xOo=\r\n\r\n',
    )
    socket.on('data', (part) => socket.write(part)).on('error', () => undefined)
    socket.on('end', () => socket.end())
  })
  return { server, port }
}

const dial = (port: number, host: string) =>
  new Promise<{ status: number; socket: Socket | null }>((resolve, reject) => {
    const headers = {
      host,
      connection: 'Upgrade',
      upgrade: 'websocket',
      'sec-websocket-version': '13',
      'sec-websocket-key': 'dGhlIHNhbXBsZSBub25jZQ==',
    }
    request({ host: '127.0.0.1', port, headers, agent: false })
      .on('upgrade', ({ statusCode }, socket: Socket) => resolve({ status: statusCode!, socket: socket.on('error', () => undefined) }))
      .on('response', (response) => (response.resume(), resolve({ status: response.statusCode!, socket: null })))
      .on('error', reject)
      .end()
  })

test('WebSockets lassen sich je Host sperren, zählen und nach einer Pause trennen', NEEDS_PROXY, async (t) => {
  const { ask, setUp, fairway, httpPort, visit } = await openWorld(t)
  const web = await echo()
  t.after(() => web.server.close())
  await setUp()
  const { item } = (await ask('POST', 'hosts', proxyHost(['a.example.com'], web.port))).body as Saved<HostView>
  await ask('POST', 'hosts', proxyHost(['zu.example.com'], web.port, { sockets: false }))
  const count = async () => {
    await fairway.look()
    return ((await ask('GET', `hosts/${item.id}`)).body as HostView).openSockets
  }

  assert.equal((await dial(httpPort, 'zu.example.com')).status, 403)
  assert.equal((await visit('zu.example.com')).body, 'nur http')
  const one = await dial(httpPort, 'a.example.com')
  const two = await dial(httpPort, 'a.example.com')
  assert.deepEqual([one.status, two.status], [101, 101])
  assert.equal(await count(), 2)

  const { live } = (await ask('PUT', 'settings', { ...((await ask('GET', 'settings')).body as object), compress: false }))
    .body as Saved<unknown>
  assert.equal(live.reloaded, true)
  assert.equal(await count(), 2)
  const three = await dial(httpPort, 'a.example.com')
  assert.equal(await count(), 3)
  for (const { socket } of [one, two, three]) socket?.destroy()
  for (let round = 0; round < 60 && (await count()) > 0; round++) await pause(250)
  assert.equal(await count(), 0)
})

test('die Pause für stille Verbindungen kommt je Host beim Proxy an', NEEDS_PROXY, async (t) => {
  const { ask, setUp, fairway } = await openWorld(t)
  await setUp()
  const { item } = (await ask('POST', 'hosts', proxyHost(['a.example.com'], 4000, { idle: 1 }))).body as Saved<HostView>
  assert.match(await fairway.engine.ask(`show map ${fairway.engine.folder}/maps/idles.map`), new RegExp(`g${item.id} 60000`))
  assert.equal(
    ((await ask('POST', 'hosts', proxyHost(['b.example.com'], 4000, { idle: 0 }))).body as { error: string }).error,
    'Mindestens eine Minute',
  )
})

test('der Live-Strom zählt je Sekunde mit und endet mit der Anmeldung', NEEDS_PROXY, async (t) => {
  const { fairway, setUp, ask, visit } = await openWorld(t)
  const web = await service(() => 'eins')
  t.after(() => web.server.close())
  await setUp()
  await ask('POST', 'hosts', proxyHost(['a.example.com'], web.port))
  await pause(1500)
  const { token } = fairway.auth.open({ id: 1 })
  const leave = new AbortController()
  const response = await fairway.app.request('/api/live', { headers: { cookie: `fairway=${token}` }, signal: leave.signal })
  const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader()
  for (let round = 0; round < 25; round++) await visit('a.example.com')
  await visit('fehlt.example.com')
  const points: LivePoint[] = []
  const good = () => points.reduce((sum, point) => sum + point.good, 0)
  for (let round = 0; round < 6 && good() < 25; round++) {
    const { value = '' } = await reader.read()
    points.push(
      ...value
        .split('\n')
        .filter(Boolean)
        .map((line) => JSON.parse(line) as LivePoint),
    )
  }
  assert.deepEqual([good(), points.reduce((sum, { refused }) => sum + refused, 0)], [25, 1])
  assert.ok(points.at(-1)!.machine!.memory.total > 0)
  leave.abort()
  await reader.cancel().catch(() => undefined)
})
