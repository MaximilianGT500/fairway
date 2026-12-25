import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { connect } from 'node:net'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { setTimeout as pause } from 'node:timers/promises'
import { networkStart, parseRequests } from '../server/requests.ts'
import type { HostInput, Live, LogRule, RequestLine, Settings } from '../shared/types.ts'
import { NEEDS_PROXY, openWorld, proxyHost, service } from './welt.ts'

const VISITOR = '203.0.113.77'

async function openQuiet(t: TestContext, usual: LogRule, hosts: Record<string, HostInput['log']>) {
  const world = await openWorld(t)
  const app = await service((_, headers) => String(headers['x-forwarded-for']))
  t.after(() => app.server.close())
  await world.setUp()
  const rule = async (log: LogRule) => {
    const settings = (await world.ask('GET', 'settings')).body as Settings
    const saved = await world.ask('PUT', 'settings', { ...settings, log, trusted: ['127.0.0.0/8'] })
    assert.equal(saved.status, 200)
    return (saved.body as { live: Live }).live
  }
  await rule(usual)
  for (const [name, log] of Object.entries(hosts))
    assert.equal((await world.ask('POST', 'hosts', proxyHost([`${name}.example.com`], app.port, { log }))).status, 201)
  const come = async (name: string, path = '/suche?q=geheim', address = VISITOR) => {
    const { status, body } = await world.visit(`${name}.example.com`, path, { 'x-forwarded-for': address })
    assert.deepEqual([status, body], [200, address])
  }
  const seen = async () =>
    ((await world.ask('GET', 'requests')).body as RequestLine[]).map(({ host, client, path }) => [host.split('.')[0], client, path])
  const raw = () => world.fairway.engine.ask('show events requests')
  return { ...world, port: app.port, rule, come, seen, raw }
}

test('zensiert bleibt von Adresse und Pfad nur, was niemanden verrät', NEEDS_PROXY, async (t) => {
  const { come, seen, raw } = await openQuiet(t, 'short', { a: 'same' })
  await come('a')
  await come('a', '/zugang/9f8a7b6c5d4e3f2a1b0c9d8e/neu')
  await come('a', '/leute/emi@example.com/bild.png')
  await come('a', '/leute/emi%40example.com?x=1')
  await come('a', '/', '2001:db8:1:2:3:4:5:6')
  assert.deepEqual(await seen(), [
    ['a', '2001:db8:1::x', '/'],
    ['a', '203.0.113.x', '/leute/***'],
    ['a', '203.0.113.x', '/leute/***/bild.png'],
    ['a', '203.0.113.x', '/zugang/***/neu'],
    ['a', '203.0.113.x', '/suche'],
  ])
  assert.doesNotMatch(await raw(), /203\.0\.113\.77|1:2:3|geheim|9f8a7b|emi/)
})

test('aus heißt aus: HAProxy legt gar nichts an, Zähler laufen weiter', NEEDS_PROXY, async (t) => {
  const { come, seen, data, fairway, ask } = await openQuiet(t, 'off', { a: 'same' })
  await come('a')
  assert.deepEqual(await seen(), [])
  assert.doesNotMatch(readFileSync(join(data, 'haproxy/haproxy.cfg'), 'utf8'), /^ring |log-format|ring@/m)
  await fairway.look()
  assert.equal(((await ask('GET', 'hosts/1')).body as { requests: number }).requests, 1)
})

test('jeder Host kann es anders halten als die Einstellungen', NEEDS_PROXY, async (t) => {
  const { come, seen, raw, rule, httpPort } = await openQuiet(t, 'full', { a: 'same', b: 'short', c: 'off' })
  const all = async () => {
    for (const name of ['a', 'b', 'c']) await come(name)
  }
  await all()
  assert.deepEqual(await seen(), [
    ['b', '203.0.113.x', '/suche'],
    ['a', VISITOR, '/suche?q=geheim'],
  ])

  assert.equal((await rule('short')).reloaded, true)
  await all()
  assert.deepEqual(await seen(), [
    ['b', '203.0.113.x', '/suche'],
    ['a', '203.0.113.x', '/suche'],
  ])

  await rule('off')
  await all()
  await new Promise<void>((resolve) => {
    const socket = connect(httpPort, '127.0.0.1', () => socket.write('GET / HTTP/1.1\r\nkaputt\r\n\r\n'))
    socket.on('data', () => socket.destroy()).on('close', () => resolve())
  })
  assert.deepEqual(await seen(), [['b', '203.0.113.x', '/suche']])
  assert.doesNotMatch(await raw(), /203\.0\.113\.77|geheim/)
})

test('ist das Mitschreiben aus, lässt es sich für einen einzigen Host einschalten', NEEDS_PROXY, async (t) => {
  const { come, seen } = await openQuiet(t, 'off', { a: 'same', b: 'full' })
  await come('a')
  await come('b')
  assert.deepEqual(await seen(), [['b', VISITOR, '/suche?q=geheim']])
})

test('wird ein Host strenger, verschwindet, was von ihm schon dastand', NEEDS_PROXY, async (t) => {
  const { come, seen, raw, ask, port } = await openQuiet(t, 'short', { a: 'full', b: 'full' })
  await come('a')
  assert.deepEqual(await seen(), [['a', VISITOR, '/suche?q=geheim']])
  const { live } = (await ask('PUT', 'hosts/1', proxyHost(['a.example.com'], port, { log: 'same' }))).body as { live: Live }
  assert.equal(live.reloaded, true)
  await pause(50)
  assert.doesNotMatch(await raw(), /geheim/)
  await come('a')
  assert.deepEqual(await seen(), [['a', '203.0.113.x', '/suche']])
})

test('auch Umleitungen und gesperrte Domains halten sich daran', NEEDS_PROXY, async (t) => {
  const { visit, ask, seen } = await openQuiet(t, 'full', {})
  const more = { kind: 'redirect', target: null, redirect: { url: 'https://www.example.com', code: 301, keepPath: false } } as const
  await ask('POST', 'hosts', proxyHost(['a.example.com'], 80, { ...more, log: 'short' }))
  await ask('POST', 'hosts', proxyHost(['b.example.com'], 80, { kind: 'closed', target: null, log: 'off' }))
  for (const name of ['a', 'b']) await visit(`${name}.example.com`, '/?q=geheim', { 'x-forwarded-for': VISITOR })
  assert.deepEqual(await seen(), [['a', '203.0.113.x', '/']])
})

test('gekürzte Adressen sind als gekürzt zu erkennen', () => {
  const read = (client: string) => parseRequests(`1798210565629 200 1 2 ${client} HTTP/2.0 GET p1..0.0 a.example.com - /`)[0]!.client
  assert.deepEqual(['~203.0.113.0', '~10.0.0.0', '~2001:db8:1::', '~2001:db8::', '~::', '203.0.113.0', '-'].map(read), [
    '203.0.113.x',
    '10.0.0.x',
    '2001:db8:1::x',
    '2001:db8::x',
    '::x',
    '203.0.113.0',
    '',
  ])
  assert.deepEqual(['203.0.113.x', '2001:db8:1::x', '203.0.113.7'].map(networkStart), ['203.0.113.0', '2001:db8:1::', '203.0.113.7'])
})
