import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseCsv, portions } from '../server/proxy/socket.ts'
import { createSampler, serverState } from '../server/sampler.ts'
import { openStore } from '../server/store.ts'
import { parseRequests } from '../server/requests.ts'

const HEAD = '# pxname,svname,scur,stot,bin,bout,status,check_status,last_chk,hrsp_1xx,hrsp_2xx,hrsp_3xx,hrsp_4xx,hrsp_5xx,hrsp_other,ttime'
const row = (proxy: string, server: string, good: number, refused: number, failed: number, bytes = 0, state = 'UP,L4OK,') =>
  `${proxy},${server},0,0,0,${bytes},${state},0,${good},0,${refused},${failed},0,12`

function stage() {
  const store = openStore(':memory:')
  let lines: string[] = []
  const sampler = createSampler(
    store,
    { inLine: async (work) => work() },
    async (command) => {
      if (command.startsWith('show info')) return 'Idle_pct: 97\nPid: 1'
      const only = /show stat (\w+)/.exec(command)?.[1]
      return [HEAD, ...lines.filter((line) => !only || line.startsWith(`${only},`))].join('\n')
    },
    () => 1_800_000_000_000,
  )
  const counted = (hostId: number) =>
    store.one<{ good: number; failed: number }>('select good, failed from traffic where span = 3600 and host_id = ?', hostId) ?? {
      good: 0,
      failed: 0,
    }
  return { sampler, show: (...next: string[]) => (lines = next), counted }
}

test('gezählt wird nur, was seit dem letzten Blick dazukam', async () => {
  const { sampler, show, counted } = stage()
  show(row('entry', 'FRONTEND', 100, 0, 0, 1000), row('targets', 'p1..0.aa', 100, 0, 0))
  await sampler.look({ tick: true })
  assert.deepEqual({ ...counted(1) }, { good: 0, failed: 0 })
  show(
    row('entry', 'FRONTEND', 130, 0, 2, 5000).replace(',0,0,0,5000', ',4,0,0,5000'),
    row('targets', 'p1..0.aa', 110, 0, 0),
    row('guarded', 'g1.x.0.bb', 20, 0, 2),
    row('stream-1', 'FRONTEND', 0, 0, 0).replace(',0,0,0,0', ',3,0,0,0'),
  )
  await sampler.look({ tick: true })
  assert.deepEqual({ ...counted(1) }, { good: 30, failed: 2 })
  assert.deepEqual({ ...counted(0) }, { good: 30, failed: 2 })
  assert.equal(sampler.pulses().at(-1)?.requests, 32)
  assert.equal(sampler.pulses().at(-1)?.bits, 4000 * 8)
  assert.equal(sampler.pulses().at(-1)?.connections, 7)
})

test('nach einem Neuladen beginnen die Zähler bei null, ohne dass etwas verloren geht', async () => {
  const { sampler, show, counted } = stage()
  show(row('entry', 'FRONTEND', 500, 0, 0, 9000), row('targets', 'p1..0.aa', 500, 0, 0))
  await sampler.look()
  show(row('entry', 'FRONTEND', 7, 0, 0, 100), row('targets', 'p1..0.aa', 7, 0, 0))
  await sampler.look()
  assert.equal(counted(1).good, 7)
  assert.equal(counted(0).good, 7)
})

test('die eingebaute Messung zählt nicht als Verkehr', async () => {
  const { sampler, show, counted } = stage()
  show(row('entry', 'FRONTEND', 0, 0, 0), row('targets', 'q0..0.probe', 0, 0, 0, 0, 'no check,,'))
  await sampler.look()
  show(row('entry', 'FRONTEND', 90_010, 0, 0, 10), row('targets', 'q0..0.probe', 90_000, 0, 0, 0, 'no check,,'))
  await sampler.look({ tick: true })
  assert.equal(counted(0).good, 10)
  assert.equal(sampler.pulses().at(-1)?.bits, null)
})

test('Zustände der Ziele sind verständlich', () => {
  assert.equal(serverState({ status: 'UP', check_status: 'L4OK' }).title, 'Erreichbar')
  assert.equal(serverState({ status: 'UP', check_status: 'INI' }).title, 'Wird geprüft')
  assert.equal(serverState({ status: 'DOWN', check_status: 'L4CON' }).detail, 'Das Ziel lehnt die Verbindung ab. Läuft der Dienst?')
})

test('mitgeschriebene Anfragen werden gelesen, Unlesbares übersprungen', () => {
  const lines = parseRequests(
    [
      '1798146326279 200 12 673 203.0.113.9 HTTP/2.0 GET g12.x.0.aa a.example.com attack https://a.example.com/x?y=1',
      '1798146326280 404 0 0 203.0.113.9 HTTP/1.1 GET d0..0.0 - - /wo bin ich',
      'quatsch',
      '',
    ].join('\n'),
  )
  assert.equal(lines.length, 2)
  assert.deepEqual(lines[1], {
    at: 1798146326279,
    status: 200,
    ms: 12,
    bytes: 673,
    client: '203.0.113.9',
    protocol: 'HTTP/2.0',
    method: 'GET',
    host: 'a.example.com',
    path: '/x?y=1',
    hostId: 12,
    reason: 'attack',
  })
  assert.equal(lines[0]?.hostId, null)
  assert.equal(lines[0]?.path, '/wo bin ich')
  assert.equal(lines[0]?.reason, null)
})

test('große Karten werden in Portionen übertragen', () => {
  const parts = portions(
    Array.from({ length: 1000 }, (_, index) => `dienst-${index}.example.com p${index}..0.aa`),
    4096,
  )
  assert.ok(parts.length > 5)
  assert.ok(parts.every((part) => part.length <= 4096))
  assert.equal(parts.join('').split('\n').filter(Boolean).length, 1000)
  assert.deepEqual(parseCsv('# a,b\n1,2\n'), [{ a: '1', b: '2' }])
})
