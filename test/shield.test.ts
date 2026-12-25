import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { test, type TestContext } from 'node:test'
import type { Ban, HostInput, ShieldView } from '../shared/types.ts'
import { BOTS, botMap, robotsText } from '../server/shield/bots.ts'
import { genuine, networkOf, readTable, type Lookups } from '../server/shield/watch.ts'
import { NEEDS_PROXY, openWorld, proxyHost, service } from './welt.ts'

const CHROME = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36'
const BROWSER = { 'user-agent': CHROME, accept: 'text/html,*/*', 'accept-language': 'de', 'sec-fetch-mode': 'navigate' }

const HOMES: Record<string, string[]> = { '66.249.66.1': ['crawl-66-249-66-1.googlebot.com'], '203.0.113.50': ['kunde.example.net'] }
const lookups: Lookups = {
  reverse: async (address) => HOMES[address] ?? Promise.reject(Object.assign(new Error('fehlt'), { code: 'ENOTFOUND' })),
  forward: async (name) => (name === 'crawl-66-249-66-1.googlebot.com' ? ['66.249.66.1'] : []),
}

async function openShield(t: TestContext, more: Partial<HostInput>) {
  const world = await openWorld(t, { lookups })
  const app = await service((path) =>
    path.startsWith('/kaputt')
      ? { status: 500, body: 'eigener Fehler' }
      : path === '/robots.txt' || path.startsWith('/wp-')
        ? { status: 404, body: 'gibt es nicht' }
        : { status: 200, body: 'drin', headers: { 'x-powered-by': 'Beispiel' } },
  )
  t.after(() => app.server.close())
  await world.setUp()
  const settings = (await world.ask('GET', 'settings')).body as object
  assert.equal((await world.ask('PUT', 'settings', { ...settings, trusted: ['127.0.0.0/8'] })).status, 200)
  const saved = await world.ask('POST', 'hosts', proxyHost(['a.example.com'], app.port, more))
  assert.equal(saved.status, 201)
  const from = (address: string, path = '/', headers: Record<string, string> = {}, method = 'GET') =>
    world.visit('a.example.com', path, { 'x-forwarded-for': address, ...headers }, method)
  const shield = async () => (await world.ask('GET', 'shield')).body as ShieldView
  return { ...world, from, shield, port: app.port, calls: app.calls }
}

const solve = (html: string) => {
  const [, seed = ''] = /data-seed="([\dA-F]{64})"/.exec(html) ?? []
  const [, stamp = ''] = /data-stamp="(\d+)"/.exec(html) ?? []
  for (let nonce = 0; ; nonce++)
    if (createHash('sha256').update(`${seed}-${nonce}`).digest('hex').startsWith('0000')) return `${stamp}-${nonce}`
}

test('die Prüfung lässt nur Browser weiter, die ihre Aufgabe lösen', NEEDS_PROXY, async (t) => {
  const { from, shield, fairway } = await openShield(t, { check: 'all', free: ['/api'] })
  const page = await from('203.0.113.1', '/', BROWSER)
  assert.equal(page.status, 403)
  assert.match(page.body, /Dein Browser wird geprüft/)
  assert.equal(
    (await from('203.0.113.1', '/', { 'user-agent': CHROME, accept: 'application/json' })).headers['content-type'],
    'text/plain; charset=utf-8',
  )
  assert.equal((await from('203.0.113.1', '/api/liste', BROWSER)).body, 'drin')

  assert.equal((await from('203.0.113.1', '/.fairway/check?p=1-1', BROWSER)).status, 403)
  const pass = solve(page.body)
  const done = await from('203.0.113.1', `/.fairway/check?p=${pass}`, { 'user-agent': CHROME })
  assert.equal(done.status, 204)
  assert.match(String(done.headers['set-cookie']), new RegExp(`^fairway_ok=${pass}; path=/; max-age=43200; httponly; samesite=lax$`))

  const cookie = `fairway_ok=${pass}`
  assert.equal((await from('203.0.113.1', '/', { ...BROWSER, cookie })).body, 'drin')
  assert.equal((await from('203.0.113.2', '/', { ...BROWSER, cookie })).status, 403)
  assert.equal((await from('203.0.113.1', '/', { ...BROWSER, cookie, 'user-agent': `${CHROME} Edg/143` })).status, 403)
  assert.equal((await from('203.0.113.1', '/', { ...BROWSER, cookie: `fairway_ok=1000-${pass.split('-')[1]}` })).status, 403)

  await fairway.shield.look()
  const { sums } = await shield()
  assert.deepEqual([sums.passed, sums.check], [1, 5])
})

test('bei „Verdächtige“ kommen normale Browser ohne Prüfung durch', NEEDS_PROXY, async (t) => {
  const { from } = await openShield(t, { check: 'suspicious' })
  assert.equal((await from('203.0.113.1', '/', BROWSER)).body, 'drin')
  assert.equal((await from('203.0.113.1', '/', { 'user-agent': 'Nextcloud-android/3.30', accept: '*/*' })).body, 'drin')
  assert.equal((await from('203.0.113.1', '/', { 'user-agent': 'curl/8.9.1' })).status, 403)
  assert.equal((await from('203.0.113.1', '/')).status, 403)
  assert.equal((await from('203.0.113.1', '/', { 'user-agent': CHROME, accept: '*/*' })).status, 403)
  const page = await from('203.0.113.1', '/', { 'user-agent': CHROME, accept: 'text/html' })
  assert.match(page.body, /data-seed/)
  assert.equal((await from('203.0.113.1', `/.fairway/check?p=${solve(page.body)}`, { ...BROWSER, accept: '*/*' })).status, 204)
})

test('KI-Crawler und Datensammler bleiben draußen, je nach Einstellung', NEEDS_PROXY, async (t) => {
  const { from, ask, shield, fairway, port } = await openShield(t, { ai: 'training', scrapers: true })
  const as = async (agent: string) => (await from('203.0.113.1', '/', { 'user-agent': agent })).status
  assert.deepEqual(
    [await as('Mozilla/5.0; compatible; GPTBot/1.3'), await as('ChatGPT-User/1.0'), await as('AhrefsBot/7.0'), await as(CHROME)],
    [403, 200, 403, 200],
  )
  assert.match((await from('203.0.113.1', '/robots.txt', { 'user-agent': CHROME })).body, /^User-agent: GPTBot\n/)

  await ask('PUT', 'hosts/1', proxyHost(['a.example.com'], port, { ai: 'all' }))
  assert.deepEqual([await as('ChatGPT-User/1.0'), await as('AhrefsBot/7.0')], [403, 200])

  await ask('PUT', 'shield', { ...(await shield()).settings, bots: ['MiaSammler'] })
  await ask('PUT', 'hosts/1', proxyHost(['a.example.com'], port, { scrapers: true }))
  assert.equal(await as('miasammler/2'), 403)

  await fairway.shield.look()
  const view = await shield()
  assert.deepEqual([view.sums.ai, view.sums.scraper, view.hosts[0]!.refused], [2, 2, 4])
})

test('falsche Suchmaschinen fallen auf, echte kommen ohne Prüfung durch', NEEDS_PROXY, async (t) => {
  const { from, shield, fairway } = await openShield(t, { check: 'all' })
  const google = { 'user-agent': 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)' }
  assert.equal((await from('66.249.66.1', '/', google)).body, 'drin')
  assert.equal((await from('203.0.113.50', '/', google)).body, 'drin')
  await fairway.shield.look()
  assert.equal((await from('66.249.66.1', '/', google)).body, 'drin')
  assert.equal((await from('203.0.113.50', '/', google)).status, 403)
  assert.deepEqual((await shield()).crawlers, [{ name: 'Google', real: 1, fake: 1 }])
})

test('wer zu viel auf einmal will, muss warten', NEEDS_PROXY, async (t) => {
  const { from } = await openShield(t, { limit: 5 })
  const states = []
  for (let round = 0; round < 7; round++) states.push((await from('203.0.113.1', '/', BROWSER)).status)
  assert.deepEqual(states, [200, 200, 200, 200, 200, 429, 429])
  assert.equal((await from('203.0.113.2', '/', BROWSER)).status, 200)
  assert.equal((await from('203.0.113.1', '/', BROWSER)).headers['retry-after'], '10')
})

test('Angreifer werden gesperrt, freigegeben und private Netze nie', NEEDS_PROXY, async (t) => {
  const { from, ask, shield, fairway } = await openShield(t, { blockAttacks: true })
  await ask('PUT', 'shield', { ...(await shield()).settings, banAfter: 3, banMinutes: 60 })
  const attack = (address: string) => from(address, '/.env').catch(() => ({ status: 0 }))
  for (let round = 0; round < 3; round++) await attack('203.0.113.9')
  assert.equal((await from('203.0.113.9')).status, 403)
  assert.equal((await from('203.0.113.8')).body, 'drin')

  await fairway.shield.look()
  const [ban] = (await shield()).bans
  assert.deepEqual([ban?.network, ban?.reason, ban?.detail], ['203.0.113.9/32', 'attack', 'a.example.com'])
  assert.equal(Math.round((ban!.until! - ban!.since) / 60_000), 60)
  assert.equal((await ask('DELETE', `shield/bans/${encodeURIComponent('203.0.113.9/32')}`)).status, 200)
  assert.equal((await from('203.0.113.9')).body, 'drin')

  for (let round = 0; round < 5; round++) await attack('192.168.1.20')
  assert.equal((await from('192.168.1.20')).body, 'drin')

  for (let round = 0; round < 3; round++) assert.equal((await from('203.0.113.77', '/wp-login.php')).status, 404)
  assert.equal((await from('203.0.113.77')).status, 403)
  await fairway.shield.look()
  assert.equal((await shield()).bans[0]?.reason, 'scan')
})

test('von Hand gesperrte Netze enden pünktlich, eigene Netze sind ausgenommen', NEEDS_PROXY, async (t) => {
  const { from, ask, shield, fairway } = await openShield(t, { check: 'all', limit: 5, ai: 'all' })
  const made = await ask('POST', 'shield/bans', { network: '203.0.113.0/24', minutes: 10, detail: 'Störer' })
  assert.equal((made.body as { item: Ban }).item.reason, 'own')
  assert.match((await from('203.0.113.200', '/', BROWSER)).body, /data-why="ban"/)
  assert.equal((await ask('POST', 'shield/bans', { network: 'quatsch', minutes: null })).status, 400)

  await ask('PUT', 'shield', { ...(await shield()).settings, friends: ['203.0.113.200'] })
  for (let round = 0; round < 8; round++) assert.equal((await from('203.0.113.200', '/', { 'user-agent': 'GPTBot' })).body, 'drin')

  fairway.store.run('update bans set until = 1')
  await fairway.shield.look()
  assert.deepEqual((await shield()).bans, [])
  assert.match((await from('203.0.113.3', '/', BROWSER)).body, /data-seed/)
})

test('falsche Passwörter zählen als Angriff', NEEDS_PROXY, async (t) => {
  const { from, ask, shield, port } = await openShield(t, {})
  await ask('PUT', 'shield', { ...(await shield()).settings, banAfter: 4 })
  const list = await ask('POST', 'access', {
    name: 'Team',
    mode: 'all',
    networks: [],
    users: [{ name: 'lea', password: 'richtig-1' }],
    forwardLogin: false,
  })
  await ask('PUT', 'hosts/1', proxyHost(['a.example.com'], port, { accessId: (list.body as { item: { id: number } }).item.id }))
  const login = (address: string, password?: string) =>
    from(address, '/', password ? { authorization: `Basic ${Buffer.from(`lea:${password}`).toString('base64')}` } : {}).then(
      ({ status }) => status,
      () => 0,
    )
  for (let round = 0; round < 6; round++) assert.equal(await login('203.0.113.4'), 401)
  assert.equal(await login('203.0.113.4', 'richtig-1'), 200)
  for (let round = 0; round < 3; round++) assert.equal(await login('203.0.113.4', 'falsch'), 401)
  await login('203.0.113.4', 'falsch')
  assert.equal(await login('203.0.113.4', 'richtig-1'), 403)
})

test('der Alarm prüft jeden Besucher auf allen Hosts', NEEDS_PROXY, async (t) => {
  const { from, ask, shield } = await openShield(t, {})
  assert.equal((await from('203.0.113.1', '/', BROWSER)).body, 'drin')
  await ask('PUT', 'shield', { ...(await shield()).settings, alarm: true })
  assert.match((await from('203.0.113.1', '/', BROWSER)).body, /data-seed/)
  const { notes } = (await ask('GET', 'overview')).body as { notes: { title: string }[] }
  assert.equal(notes[0]?.title, 'Alarm ist an')
  await ask('PUT', 'shield', { ...(await shield()).settings, alarm: false })
  assert.equal((await from('203.0.113.1', '/', BROWSER)).body, 'drin')
})

test('Wartung, eigene Fehlerseiten und Sicherheits-Header', NEEDS_PROXY, async (t) => {
  const { from, ask, visit, port } = await openShield(t, { ownErrors: true, harden: true })
  const page = await from('203.0.113.1', '/', BROWSER)
  assert.deepEqual(
    [page.headers['x-content-type-options'], page.headers['x-frame-options'], page.headers['x-powered-by']],
    ['nosniff', 'SAMEORIGIN', 'Fairway'],
  )
  const broken = await from('203.0.113.1', '/kaputt', BROWSER)
  assert.deepEqual([broken.status, broken.headers['x-powered-by']], [500, 'Fairway'])
  assert.match(broken.body, /Etwas ist schiefgegangen/)
  assert.equal((await from('203.0.113.1', '/kaputt', { accept: 'application/json' })).body, 'eigener Fehler')
  assert.equal((await visit('unbekannt.example.com', '/')).headers['x-powered-by'], 'Fairway')
  await ask('PUT', 'hosts/1', proxyHost(['a.example.com'], port, {}))
  assert.equal((await from('203.0.113.1', '/', BROWSER)).headers['x-powered-by'], 'Fairway')

  await ask('PUT', 'hosts/1', proxyHost(['a.example.com'], port, { pause: true }))
  const paused = await from('203.0.113.1', '/', BROWSER)
  assert.deepEqual([paused.status, paused.headers['retry-after']], [503, '300'])
  assert.match(paused.body, /Hier wird gerade gearbeitet/)
})

test('ein Crawler ist nur echt, wenn sein Name hin und zurück passt', async () => {
  assert.equal(await genuine('66.249.66.1', 'google', lookups), true)
  assert.equal(await genuine('66.249.66.1', 'bing', lookups), false)
  assert.equal(await genuine('203.0.113.50', 'google', lookups), false)
  assert.equal(await genuine('203.0.113.51', 'google', lookups), false)
  assert.equal(
    await genuine('203.0.113.52', 'google', { ...lookups, forward: async () => [], reverse: async () => ['x.googlebot.com'] }),
    false,
  )
  const slow = async () => Promise.reject(Object.assign(new Error('zu langsam'), { code: 'ETIMEOUT' }))
  assert.equal(await genuine('203.0.113.52', 'google', { reverse: slow, forward: slow }), null)
})

test('Tabellen von HAProxy, Netze und Bot-Namen', () => {
  const [entry] = readTable(
    '# table: offenders, type: ipv6, size:102400, used:1\n0x7f: key=::ffff:203.0.113.9 use=0 exp=599 shard=0 gpt0=121 gpc0=7\n',
  )
  assert.deepEqual([entry?.key, entry?.gpc0, entry?.gpt0], ['::ffff:203.0.113.9', '7', '121'])
  assert.deepEqual([networkOf('::ffff:203.0.113.9'), networkOf('2001:db8:1:2::')], ['203.0.113.9/32', '2001:db8:1:2::/64'])
  const map = botMap(['EmiBot', 'GPTBot'])
  assert.deepEqual([map.get('emibot'), map.get('gptbot'), map.get('googlebot')], ['scraper', 'scraper', 'search.google'])
  assert.deepEqual(
    Object.values(BOTS)
      .flat()
      .filter((name) => /\s/.test(name)),
    [],
  )
  assert.match(robotsText(['training']), /User-agent: ClaudeBot\n[\s\S]*Disallow: \/\n\nUser-agent: \*\nAllow: \/\n$/)
})
