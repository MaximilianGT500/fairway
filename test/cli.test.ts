import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { test, type TestContext } from 'node:test'
import { serve } from '@hono/node-server'
import type { HostView, ShieldView } from '../shared/types.ts'
import { createSecond, freshSecret } from '../server/login/second.ts'
import { openStore } from '../server/store.ts'
import { oldDatabase, oldProxy, tarOf } from './altbestand.ts'
import { NEEDS_PROXY, openWorld, proxyHost, service } from './welt.ts'

const CLI = resolve(import.meta.dirname, '../server/cli.ts')

function shell(data: string, port: number, args: string[], input?: Buffer, language = 'de') {
  return new Promise<{ code: number; out: string; bytes: Buffer; problem: string }>((done) => {
    const child = spawn(process.execPath, [CLI, ...args], {
      env: { ...process.env, DATA_DIR: data, PORT: String(port), FAIRWAY_LANGUAGE: language },
    })
    const parts: Buffer[] = []
    let problem = ''
    child.stdout.on('data', (part: Buffer) => parts.push(part))
    child.stderr.setEncoding('utf8').on('data', (part: string) => (problem += part))
    child.on('close', (code) =>
      done({ code: code ?? -1, out: Buffer.concat(parts).toString('utf8').trim(), bytes: Buffer.concat(parts), problem: problem.trim() }),
    )
    child.stdin.on('error', () => undefined)
    child.stdin.end(input)
  })
}

async function openShell(t: TestContext) {
  const world = await openWorld(t, { known: { shop: '127.0.0.1' } })
  const server = serve({ fetch: world.fairway.app.fetch, port: 0, hostname: '127.0.0.1' })
  await new Promise((done) => server.once('listening', done))
  const { port } = server.address() as AddressInfo
  const close = () =>
    new Promise<void>((done) => {
      server.close(() => done())
      if ('closeAllConnections' in server) server.closeAllConnections()
    })
  t.after(close)
  return { ...world, close, run: (args: string[], input?: Buffer, language?: string) => shell(world.data, port, args, input, language) }
}

test('Code, Zugänge und Passwort gehen ohne Browser', NEEDS_PROXY, async (t) => {
  const { run, ask, setUp, fairway } = await openShell(t)
  const { code, out } = await run(['code'])
  assert.equal(code, 0)
  assert.equal(out, fairway.auth.setupCode())
  assert.match((await run(['users'])).out, /noch keinen Zugang/)
  assert.equal((await setUp()).status, 200)
  assert.equal(fairway.store.one("select 1 as known from settings where name = 'setupCode'"), null)

  const late = await run(['code'])
  assert.equal(late.code, 1)
  assert.match(late.problem, /schon eingerichtet/)
  assert.match((await run(['users'])).out, /^emi@example\.com {2}Emi {2}Verwalten/)
  assert.match((await run(['users'], undefined, 'en')).out, /Manage/)

  assert.match((await run(['password', 'lea@example.com'])).problem, /gibt es nicht/)
  const reset = await run(['password', 'EMI@example.com'])
  const password = /: (\S+)$/m.exec(reset.out)?.[1] ?? ''
  assert.match(password, /^(?:\w{5}-){3}\w{5}$/)
  assert.equal((await ask('GET', 'overview')).status, 401)
  assert.equal((await ask('POST', 'login', { email: 'emi@example.com', password: 'lang-genug-1' })).status, 401)
  assert.equal((await ask('POST', 'login', { email: 'emi@example.com', password })).status, 200)
})

test('Der zweite Faktor lässt sich auf dem Server ausschalten, das neue Passwort erinnert an ihn', NEEDS_PROXY, async (t) => {
  const { run, ask, setUp, signOut, fairway } = await openShell(t)
  await setUp()
  assert.doesNotMatch((await run(['password', 'emi@example.com'])).out, /Passkeys|zweite Faktor/)
  createSecond(fairway.store).turnOn(1, freshSecret(), 0)
  fairway.store.run(
    "insert into passkeys (id, user_id, name, key, counter, transports, created_at) values ('schluessel', 1, 'Laptop', '', 0, '[]', 0)",
  )
  const reset = await run(['password', 'emi@example.com'])
  assert.match(reset.out, /Passkeys und verbundene Dienste gelten weiter/)
  assert.match(reset.out, /Der zweite Faktor bleibt an.*fairway second emi@example\.com/)
  assert.match((await run(['password', 'emi@example.com'], undefined, 'en')).out, /The second factor stays on/)

  assert.match((await run(['second'])).problem, /Nenne die E-Mail/)
  assert.match((await run(['second', 'lea@example.com'])).problem, /Nenne die E-Mail/)
  assert.match((await run(['second', 'emi@example.com'])).out, /^Emi meldet sich wieder ohne Code an/)
  assert.equal(fairway.store.one<{ second: string | null }>('select second from users where id = 1')?.second, null)
  const password = /: (\S+)$/m.exec((await run(['password', 'emi@example.com'])).out)?.[1]
  signOut()
  assert.equal((await ask('POST', 'login', { email: 'emi@example.com', password })).status, 200)
  assert.equal((await ask('GET', 'overview')).status, 200)
})

test('Der Schlüssel der Kommandozeile öffnet die Schnittstelle, ein falscher nicht', NEEDS_PROXY, async (t) => {
  const { ask, setUp, signOut, fairway } = await openShell(t)
  await setUp()
  signOut()
  assert.equal((await ask('GET', 'hosts')).status, 401)
  assert.equal((await ask('GET', 'hosts', undefined, { authorization: 'Bearer falsch' })).status, 401)
  assert.equal((await ask('GET', 'hosts', undefined, { authorization: `Bearer ${fairway.store.cliKey}` })).status, 200)
})

test('Die Oberfläche bekommt eine Domain, und gesperrte Adressen kommen frei', NEEDS_PROXY, async (t) => {
  const { run, ask, setUp } = await openShell(t)
  await setUp()
  assert.match((await run(['domain'])).problem, /Nenne die Domain/)
  assert.match((await run(['domain', 'Fairway.example.com'])).out, /https:\/\/fairway\.example\.com$/)
  const [door] = (await ask('GET', 'hosts')).body as HostView[]
  assert.deepEqual([door?.domains, door?.target?.host, door?.https, door?.forceHttps], [['fairway.example.com'], '127.0.0.1', 'auto', true])
  const twice = await run(['domain', 'fairway.example.com'])
  assert.equal(twice.code, 1)
  assert.match(twice.problem, /gehört schon/)

  await ask('POST', 'shield/bans', { network: '198.51.100.23', minutes: 60, detail: '' })
  await ask('POST', 'shield/bans', { network: '192.0.2.0/28', minutes: null, detail: '' })
  assert.match(
    (await run(['unban'])).out,
    /192\.0\.2\.0\/28 +ohne Ende\n198\.51\.100\.23 +bis|198\.51\.100\.23 +bis .*\n192\.0\.2\.0\/28 +ohne Ende/,
  )
  assert.match((await run(['unban', '203.0.113.9'])).problem, /nicht gesperrt/)
  assert.match((await run(['unban', '198.51.100.23'])).out, /wieder frei/)
  assert.deepEqual(
    ((await ask('GET', 'shield')).body as ShieldView).bans.map(({ network }) => network),
    ['192.0.2.0/28'],
  )
})

test('Ein NginxProxyManager kommt über die Kommandozeile herein', NEEDS_PROXY, async (t) => {
  const { run, setUp, visit } = await openShell(t)
  await setUp()
  const app = await service((path) => `da ${path}`)
  t.after(() => app.server.close())
  const database = oldDatabase({
    proxy_host: [
      oldProxy(['shop.example.com', 'www.shop.example.com'], 'shop', app.port),
      oldProxy(['wiki.example.com'], 'wiki', 80, { advanced_config: 'mirror /kopie;' }),
    ],
    stream: [{ incoming_port: 2222, forwarding_host: '127.0.0.1', forwarding_port: app.port, tcp_forwarding: 1 }],
  })
  const looked = await run(['import'], tarOf([{ name: 'database.sqlite', content: database }]))
  assert.equal(looked.code, 0)
  assert.match(looked.problem, /✓ shop\.example\.com \+1/)
  assert.match(looked.problem, /! wiki\.example\.com .*kommt ausgeschaltet mit/)
  assert.match(looked.problem, /Bereit: 2 Hosts, 1 Stream, 0 Zugriffslisten, 0 Zertifikate/)
  assert.match(looked.problem, /kennt Fairway hier noch nicht: wiki/)
  assert.match(looked.out, /^id=\S+\nports=2222\nunknown=wiki$/)
  const id = /id=(\S+)/.exec(looked.out)![1]!
  assert.match((await run(['import', '--take', id])).out, /Übernommen: 2 Hosts, 1 Stream/)
  assert.equal((await visit('shop.example.com', '/hallo')).body, 'da /hallo')
  assert.equal((await run(['import', '--take', id])).code, 1)
  const broken = await run(['import'], Buffer.from('kein Archiv'))
  assert.equal(broken.code, 1)
  assert.match(broken.problem, /database\.sqlite/)
})

test('Eine Sicherung lässt sich zurückspielen, solange Fairway steht', NEEDS_PROXY, async (t) => {
  const { run, ask, setUp, close } = await openShell(t)
  await setUp()
  await ask('POST', 'hosts', proxyHost(['shop.example.com'], 9))
  const saved = await run(['backup'])
  assert.equal(saved.code, 0)
  assert.deepEqual([...saved.bytes.subarray(0, 2)], [0x1f, 0x8b])
  assert.match((await run(['restore'], saved.bytes)).problem, /zuerst an/)

  const folder = mkdtempSync(join(tmpdir(), 'fw-'))
  t.after(() => rmSync(folder, { recursive: true, force: true }))
  const before = openStore(join(folder, 'fairway.db'))
  before.note('Mia', 'Vorher', 'Vorher')
  before.close()
  await close()
  const away = 1
  const back = await shell(folder, away, ['restore'], saved.bytes)
  assert.equal(back.code, 0, back.problem)
  const store = openStore(join(folder, 'fairway.db'))
  assert.equal(store.one<{ name: string }>('select name from domains')?.name, 'shop.example.com')
  assert.equal(store.one<{ name: string }>('select name from users')?.name, 'Emi')
  store.close()
  const old = openStore(join(folder, 'fairway.db.vorher'))
  assert.equal(old.one<{ subject: string }>('select subject from events')?.subject, 'Vorher')
  old.close()

  const wrong = await shell(folder, away, ['restore'], tarOf([{ name: 'fairway.db', content: 'keine Datenbank' }]))
  assert.equal(wrong.code, 1)
  assert.match(wrong.problem, /keine Sicherung/)
  const kept = openStore(join(folder, 'fairway.db'))
  assert.equal(kept.one<{ name: string }>('select name from domains')?.name, 'shop.example.com')
  kept.close()
})
