import assert from 'node:assert/strict'
import { test } from 'node:test'
import { openWorld, proxyHost } from './welt.ts'

test('ohne Anmeldung kommt niemand an die Daten', async (t) => {
  const { ask } = await openWorld(t, { start: false })
  assert.deepEqual((await ask('GET', 'session')).body, {
    user: null,
    setup: true,
    version: '0.0.0',
    demo: false,
    code: false,
    ways: [],
  })
  for (const path of [
    'overview',
    'me',
    'live',
    'machine',
    'providers',
    'templates',
    'hosts',
    'settings',
    'users',
    'config',
    'requests',
    'gibt-es-nicht',
  ])
    assert.equal((await ask('GET', path)).status, 401, path)
  assert.equal((await ask('POST', 'hosts', proxyHost(['a.example.com'], 80))).status, 401)
})

test('eingerichtet wird nur mit dem Code aus dem Protokoll, und nur einmal', async (t) => {
  const { ask, setUp, signOut } = await openWorld(t, { start: false })
  const wrong = await ask('POST', 'setup', { code: 'FALSCH', name: 'Lea', email: 'lea@example.com', password: 'lang-genug-1' })
  assert.deepEqual(
    [wrong.status, (wrong.body as { fields: { code: string } }).fields.code],
    [400, 'Der Code stimmt nicht. Er steht im Protokoll von Fairway'],
  )
  assert.equal((await setUp()).status, 200)
  signOut()
  assert.equal((await setUp()).status, 409)
})

test('Anmelden, falsches Passwort und Abmelden', async (t) => {
  const { ask, setUp, signOut } = await openWorld(t, { start: false })
  await setUp()
  signOut()
  assert.equal((await ask('POST', 'login', { email: 'emi@example.com', password: 'falsch' })).status, 401)
  assert.equal((await ask('POST', 'login', { email: 'emi@example.com', password: 'lang-genug-1' })).status, 200)
  assert.equal((await ask('GET', 'users')).status, 200)
  await ask('POST', 'logout')
  assert.equal((await ask('GET', 'users')).status, 401)
})

test('Anfragen von fremden Seiten werden abgewiesen', async (t) => {
  const { ask, setUp } = await openWorld(t, { start: false })
  await setUp()
  assert.equal((await ask('DELETE', 'users/1', undefined, { 'sec-fetch-site': 'cross-site' })).status, 403)
  assert.equal((await ask('GET', 'users', undefined, { 'sec-fetch-site': 'cross-site' })).status, 200)
})

test('wer nur ansehen darf, kann nichts ändern', async (t) => {
  const { ask, setUp, signOut } = await openWorld(t, { start: false })
  await setUp()
  await ask('POST', 'users', { name: 'Lea', email: 'lea@example.com', password: 'lang-genug-1', role: 'viewer' })
  signOut()
  await ask('POST', 'login', { email: 'lea@example.com', password: 'lang-genug-1' })
  assert.equal((await ask('GET', 'hosts')).status, 200)
  assert.equal((await ask('GET', 'config')).status, 403)
  assert.equal((await ask('POST', 'hosts', proxyHost(['a.example.com'], 80))).status, 403)
  assert.equal((await ask('PUT', 'password', { current: 'lang-genug-1', next: 'noch-laenger-2' })).status, 200)
})

test('der letzte Zugang zum Verwalten bleibt erhalten', async (t) => {
  const { ask, setUp } = await openWorld(t, { start: false })
  await setUp()
  const change = await ask('PUT', 'users/1', { name: 'Emi', email: 'emi@example.com', role: 'viewer', password: '' })
  assert.equal((change.body as { error: string }).error, 'Mindestens ein Zugang muss verwalten dürfen')
  assert.equal((await ask('DELETE', 'users/1')).status, 409)
})

test('die Gesundheitsprüfung meldet, wenn kein Proxy läuft', async (t) => {
  const { fairway } = await openWorld(t, { start: false })
  const response = await fairway.app.request('/healthz')
  assert.deepEqual([response.status, await response.json()], [503, { ok: false }])
  assert.equal(response.headers.get('x-powered-by'), 'Fairway')
})

test('hinter dem eigenen Proxy zählt beim Anmelden die Adresse des Besuchers', async (t) => {
  const { fairway, setUp } = await openWorld(t, { start: false })
  await setUp()
  const login = async (address: string, client: string, email: string) => {
    const response = await fairway.app.request(
      '/api/login',
      {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-real-ip': client },
        body: JSON.stringify({ email, password: 'falsch' }),
      },
      { incoming: { socket: { remoteAddress: address } } },
    )
    return response.status
  }
  for (let round = 0; round < 5; round++) assert.equal(await login('127.0.0.1', '203.0.113.9', `mia${round}@example.com`), 401)
  assert.equal(await login('127.0.0.1', '203.0.113.9', 'lea@example.com'), 429)
  assert.equal(await login('127.0.0.1', '203.0.113.10', 'lea@example.com'), 401)
  for (let round = 0; round < 5; round++) await login('198.51.100.4', `203.0.113.${round}`, `emily${round}@example.com`)
  assert.equal(await login('198.51.100.4', '203.0.113.77', 'emily@example.com'), 429)
})

test('unlesbares JSON ist ein Fehler der Anfrage', async (t) => {
  const { ask } = await openWorld(t, { start: false })
  assert.equal((await ask('POST', 'login', '{')).status, 400)
})

test('ohne gebaute Oberfläche sagt der Server, was fehlt', async (t) => {
  const { fairway } = await openWorld(t, { start: false })
  const response = await fairway.app.request('/')
  assert.equal(response.status, 503)
  assert.match(await response.text(), /npm run build/)
})
