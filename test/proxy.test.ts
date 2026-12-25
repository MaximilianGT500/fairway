import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { Agent, get } from 'node:http'
import { createServer as createSecure } from 'node:https'
import { connect, createServer as createTcp, type AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { setTimeout as pause } from 'node:timers/promises'
import { connect as connectTls } from 'node:tls'
import { gunzipSync } from 'node:zlib'
import { AcmeError } from '../server/acme.ts'
import { selfSigned } from '../server/der.ts'
import { createFairway } from '../server/fairway.ts'
import type { CertificateView, HostView, Live, Saved, Settings } from '../shared/types.ts'
import { NEEDS_PROXY, PROGRAM, freePort, openWorld, proxyHost, service } from './welt.ts'

const split = (pem: string) => {
  const [chain = '', key = ''] = pem.split(/(?=-----BEGIN PRIVATE KEY-----)/)
  return { chain, key }
}
const until = async (check: () => Promise<boolean> | boolean) => {
  for (let round = 0; round < 100; round++) {
    if (await check()) return
    await pause(50)
  }
  throw new Error('Das hat zu lange gedauert')
}

test('ein Host ist sofort erreichbar, geändert und wieder weg, ohne Neuladen', NEEDS_PROXY, async (t) => {
  const { ask, setUp, visit } = await openWorld(t)
  const [one, two] = [
    await service((_, headers) => `eins ${headers.host} ${headers['x-forwarded-for']} ${headers['x-forwarded-proto']}`),
    await service(() => 'zwei'),
  ]
  t.after(() => (one.server.close(), two.server.close()))
  await setUp()
  assert.equal((await visit('a.example.com')).status, 404)

  const created = await ask('POST', 'hosts', proxyHost(['A.example.com'], one.port))
  assert.equal(created.status, 201)
  const { item, live } = created.body as Saved<HostView>
  assert.equal(live.reloaded, false)
  assert.equal(
    (await visit('a.example.com:8000', '/', { 'x-forwarded-for': '198.51.100.1', 'x-forwarded-proto': 'https' })).body,
    'eins a.example.com:8000 127.0.0.1 http',
  )

  const changed = (await ask('PUT', `hosts/${item.id}`, proxyHost(['a.example.com'], two.port))).body as Saved<HostView>
  assert.equal(changed.live.reloaded, false)
  assert.equal((await visit('a.example.com')).body, 'zwei')

  assert.equal(((await ask('POST', `hosts/${item.id}/switch`)).body as Saved<HostView>).item.state.title, 'Ausgeschaltet')
  assert.equal((await visit('a.example.com')).status, 404)
  assert.equal(((await ask('DELETE', `hosts/${item.id}`)).body as { live: Live }).live.reloaded, false)
})

test('läuft der Proxy, ist auch die Gesundheitsprüfung zufrieden', NEEDS_PROXY, async (t) => {
  const { fairway } = await openWorld(t)
  assert.equal((await fairway.app.request('/healthz')).status, 200)
})

test('dieselbe Domain gibt es nur einmal', NEEDS_PROXY, async (t) => {
  const { ask, setUp } = await openWorld(t)
  await setUp()
  await ask('POST', 'hosts', proxyHost(['a.example.com', 'b.example.com'], 80))
  const again = (await ask('POST', 'hosts', proxyHost(['c.example.com', 'b.example.com'], 80))).body as { fields: Record<string, string> }
  assert.equal(again.fields['domains.1'], 'b.example.com gehört schon zu einem anderen Host')
})

test('unter Last geht beim Umschalten keine Anfrage verloren', NEEDS_PROXY, async (t) => {
  const { ask, setUp, httpPort } = await openWorld(t)
  const [one, two] = [await service(() => 'eins'), await service(() => 'zwei')]
  t.after(() => (one.server.close(), two.server.close()))
  await setUp()
  const { id } = ((await ask('POST', 'hosts', proxyHost(['a.example.com'], one.port))).body as Saved<HostView>).item
  const agent = new Agent({ keepAlive: true, maxSockets: 64 })
  t.after(() => agent.destroy())
  const answers: Record<string, number> = {}
  let running = true
  const load = Promise.all(
    Array.from({ length: 64 }, async (_, index) => {
      while (running) {
        const answer = await new Promise<string>((resolve) => {
          get({ host: '127.0.0.1', port: httpPort, agent, headers: { host: 'a.example.com' } }, (response) => {
            let text = ''
            response.on('data', (part) => (text += String(part)))
            response.on('end', () => resolve(`${response.statusCode} ${text}`))
          }).on('error', (error) => resolve(error.message))
        })
        answers[answer] = (answers[answer] ?? 0) + 1
        if (index % 2) await pause(Math.random() * 6)
      }
    }),
  )
  for (let round = 0; round < 30; round++) {
    const { live } = (await ask('PUT', `hosts/${id}`, proxyHost(['a.example.com'], round % 2 ? one.port : two.port)))
      .body as Saved<HostView>
    assert.equal(live.reloaded, false)
  }
  for (let round = 0; round < 25; round++) {
    const port = await freePort()
    const stream = (await ask('POST', 'streams', { name: 'Neu', port, host: '127.0.0.1', targetPort: one.port })).body as Saved<unknown>
    assert.equal(stream.live.reloaded, true)
    await pause(60)
  }
  running = false
  await load
  assert.deepEqual(Object.keys(answers).toSorted(), ['200 eins', '200 zwei'])
})

test('Umleitungen, gesperrte Domains, Platzhalter und Pfade', NEEDS_PROXY, async (t) => {
  const { ask, setUp, visit } = await openWorld(t)
  const [web, api] = [await service((path) => `web ${path}`), await service((path) => `api ${path}`)]
  t.after(() => (web.server.close(), api.server.close()))
  await setUp()
  const none = { target: null, paths: [] }
  await ask(
    'POST',
    'hosts',
    proxyHost(['alt.example.com'], 80, {
      ...none,
      kind: 'redirect',
      redirect: { url: 'https://neu.example.com/', code: 301, keepPath: true },
    }),
  )
  await ask(
    'POST',
    'hosts',
    proxyHost(['kurz.example.com'], 80, {
      ...none,
      kind: 'redirect',
      redirect: { url: 'https://neu.example.com/start', code: 307, keepPath: false },
    }),
  )
  await ask('POST', 'hosts', proxyHost(['zu.example.com'], 80, { ...none, kind: 'closed' }))
  await ask(
    'POST',
    'hosts',
    proxyHost(['*.mia.example.com'], web.port, {
      paths: [{ path: '/api', scheme: 'http', host: '127.0.0.1', port: api.port, verify: false }],
    }),
  )

  const old = await visit('alt.example.com', '/a/b?c=1')
  assert.deepEqual([old.status, old.headers.location], [301, 'https://neu.example.com/a/b?c=1'])
  const short = await visit('kurz.example.com', '/a')
  assert.deepEqual([short.status, short.headers.location], [307, 'https://neu.example.com/start'])
  const closed = await visit('zu.example.com')
  assert.deepEqual([closed.status, /Hier gibt es nichts/.test(closed.body)], [404, true])
  assert.equal((await visit('shop.mia.example.com', '/x')).body, 'web /x')
  assert.equal((await visit('shop.mia.example.com', '/api/v1')).body, 'api /api/v1')
  assert.equal((await visit('mia.example.com')).status, 404)
})

test('Zugriffslisten prüfen Netz und Passwort', NEEDS_PROXY, async (t) => {
  const { ask, setUp, visit } = await openWorld(t)
  const web = await service((_, headers) => `drin ${headers.authorization ?? 'ohne'}`)
  t.after(() => web.server.close())
  await setUp()
  const mia = { authorization: `Basic ${Buffer.from('mia:geheim').toString('base64')}` }
  const list = async (name: string, body: object) =>
    ((await ask('POST', 'access', { name, ...body })).body as Saved<{ id: number }>).item.id
  const users = [{ name: 'mia', password: 'geheim' }]
  const [near, far] = [['127.0.0.0/8'], ['203.0.113.0/24']]
  const cases = {
    'nah.example.com': await list('nah', { mode: 'all', networks: near }),
    'fern.example.com': await list('fern', { mode: 'all', networks: far }),
    'login.example.com': await list('login', { mode: 'all', users }),
    'beides.example.com': await list('beides', { mode: 'all', networks: far, users }),
    'eins.example.com': await list('eins', { mode: 'any', networks: far, users }),
    'reicht.example.com': await list('reicht', { mode: 'any', networks: near, users }),
    'weiter.example.com': await list('weiter', { mode: 'all', users, forwardLogin: true }),
  }
  for (const [domain, accessId] of Object.entries(cases)) await ask('POST', 'hosts', proxyHost([domain], web.port, { accessId }))
  const statuses = async (headers: Record<string, string>) =>
    Object.fromEntries(
      await Promise.all(Object.keys(cases).map(async (domain) => [domain.split('.')[0], (await visit(domain, '/', headers)).status])),
    )
  assert.deepEqual(await statuses({}), { nah: 200, fern: 403, login: 401, beides: 403, eins: 401, reicht: 200, weiter: 401 })
  assert.deepEqual(await statuses(mia), { nah: 200, fern: 403, login: 200, beides: 403, eins: 200, reicht: 200, weiter: 200 })
  assert.equal(
    (await visit('login.example.com', '/', { authorization: `Basic ${Buffer.from('mia:falsch').toString('base64')}` })).status,
    401,
  )
  assert.equal((await visit('login.example.com', '/', mia)).body, 'drin ohne')
  assert.equal((await visit('weiter.example.com', '/', mia)).body, `drin ${mia.authorization}`)

  const used = await ask('DELETE', `access/${cases['nah.example.com']}`)
  assert.match((used.body as { error: string }).error, /schützt noch nah\.example\.com/)
  const kept = await ask('PUT', `access/${cases['login.example.com']}`, {
    name: 'login',
    mode: 'all',
    users: [{ name: 'mia' }, { name: 'lea' }],
  })
  assert.equal((kept.body as { error: string }).error, 'lea braucht ein Passwort')
  await ask('PUT', `access/${cases['login.example.com']}`, { name: 'login', mode: 'all', users: [{ name: 'mia' }] })
  assert.equal((await visit('login.example.com', '/', mia)).status, 200)
})

test('bekannte Angriffe werden nur dort abgewiesen, wo es eingeschaltet ist', NEEDS_PROXY, async (t) => {
  const { ask, setUp, visit } = await openWorld(t)
  const web = await service(() => 'ok')
  t.after(() => web.server.close())
  await setUp()
  await ask('POST', 'hosts', proxyHost(['sicher.example.com'], web.port, { blockAttacks: true }))
  await ask('POST', 'hosts', proxyHost(['offen.example.com'], web.port))
  const attacks: [string, Record<string, string>][] = [
    ['/.env', {}],
    ['/app/.git/config', {}],
    ['/?id=1%20UNION%20ALL%20SELECT%20passwort', {}],
    ['/?q=%3Cscript%3Ealert(1)', {}],
    ['/', { 'user-agent': 'sqlmap/1.8' }],
  ]
  for (const [path, headers] of attacks) {
    assert.equal((await visit('sicher.example.com', path, headers)).status, 403, path)
    assert.equal((await visit('offen.example.com', path, headers)).status, 200, path)
  }
  for (const path of ['/', '/mia/projekt.git/info/refs', '/suche?q=union+und+auswahl', '/environment', '/.well-known/security.txt'])
    assert.equal((await visit('sicher.example.com', path)).status, 200, path)
})

test('der Zwischenspeicher fragt das Ziel nur einmal', NEEDS_PROXY, async (t) => {
  const { ask, setUp, visit } = await openWorld(t)
  const web = await service((path) => (path === '/privat.js' ? { status: 200, body: 'p', headers: { 'cache-control': 'private' } } : path))
  t.after(() => web.server.close())
  await setUp()
  await ask('POST', 'hosts', proxyHost(['a.example.com'], web.port, { cache: true }))
  const count = async (path: string) => {
    const before = web.calls()
    for (let round = 0; round < 4; round++) assert.equal((await visit('a.example.com', path)).status, 200)
    return web.calls() - before
  }
  assert.equal(await count('/app.js'), 1)
  assert.equal(await count('/seite'), 4)
  assert.equal(await count('/privat.js'), 4)
})

test('Ziele mit HTTPS bekommen den richtigen Namen, und geprüfte Zertifikate müssen stimmen', NEEDS_PROXY, async (t) => {
  const trusted = mkdtempSync(join(tmpdir(), 'fw-ca-'))
  const pem = selfSigned(['nas.example.net'], 30)
  writeFileSync(join(trusted, 'nas.pem'), split(pem).chain)
  process.env.SSL_CERT_DIR = trusted
  const world = await openWorld(t, { known: { 'nas.example.net': '127.0.0.1', 'falsch.example.net': '127.0.0.1' } })
  delete process.env.SSL_CERT_DIR
  const { ask, setUp, visit } = world
  let name = ''
  const secure = createSecure({ key: pem, cert: pem, SNICallback: (asked, done) => ((name = asked), done(null)) }, (incoming, outgoing) =>
    outgoing.end(`${name} ${incoming.headers.host}`),
  )
  await new Promise<void>((resolve) => secure.listen(0, '127.0.0.1', resolve))
  t.after(() => {
    secure.close()
    rmSync(trusted, { recursive: true, force: true })
  })
  await setUp()
  const { port } = secure.address() as AddressInfo
  const to = (host: string, verify: boolean) => ({ target: { scheme: 'https' as const, host, port, verify } })
  await ask('POST', 'hosts', proxyHost(['egal.example.com'], port, to('127.0.0.1', false)))
  await ask('POST', 'hosts', proxyHost(['passt.example.com'], port, to('nas.example.net', true)))
  await ask('POST', 'hosts', proxyHost(['fremd.example.com'], port, to('falsch.example.net', true)))
  assert.equal((await visit('egal.example.com')).body, 'egal.example.com egal.example.com')
  assert.equal((await visit('passt.example.com')).body, 'nas.example.net passt.example.com')
  assert.equal((await visit('fremd.example.com')).status, 503)
})

test('Texte werden komprimiert, wenn der Browser es kann', NEEDS_PROXY, async (t) => {
  const { ask, setUp, httpPort } = await openWorld(t)
  const web = await service(() => ({ status: 200, body: 'Hallo Emi. '.repeat(500), headers: { 'content-type': 'text/html' } }))
  t.after(() => web.server.close())
  await setUp()
  await ask('POST', 'hosts', proxyHost(['a.example.com'], web.port))
  const { encoding, body } = await new Promise<{ encoding: string | undefined; body: Buffer }>((resolve) =>
    get({ host: '127.0.0.1', port: httpPort, headers: { host: 'a.example.com', 'accept-encoding': 'gzip' } }, (response) => {
      const parts: Buffer[] = []
      response.on('data', (part: Buffer) => parts.push(part))
      response.on('end', () => resolve({ encoding: response.headers['content-encoding'], body: Buffer.concat(parts) }))
    }),
  )
  assert.equal(encoding, 'gzip')
  assert.ok(body.length < 500)
  assert.match(gunzipSync(body).toString(), /^Hallo Emi/)
})

test('eigene Zertifikate greifen ohne Neuladen, unbekannte Namen werden abgewiesen', NEEDS_PROXY, async (t) => {
  const { ask, setUp, visit, httpsPort } = await openWorld(t)
  const web = await service((_, headers) => `sicher ${headers['x-forwarded-proto']}`)
  t.after(() => web.server.close())
  await setUp()
  const early = await ask('POST', 'hosts', proxyHost(['mia.example.com'], web.port, { https: 'own' }))
  assert.match((early.body as { error: string }).error, /Kein hochgeladenes Zertifikat passt/)
  assert.equal(
    ((await ask('POST', 'certificates', split(selfSigned(['mia.example.com'], 30)))).body as Saved<unknown>).live.reloaded,
    false,
  )
  const { live } = (await ask('POST', 'hosts', proxyHost(['mia.example.com'], web.port, { https: 'own', forceHttps: true, hsts: 'all' })))
    .body as Saved<HostView>
  assert.equal(live.reloaded, false)

  const secure = (servername: string) =>
    new Promise<string>((resolve) => {
      const socket = connectTls(
        { host: '127.0.0.1', port: httpsPort, servername, rejectUnauthorized: false, ALPNProtocols: ['http/1.1'] },
        () => socket.write(`GET / HTTP/1.1\r\nhost: ${servername}\r\nconnection: close\r\n\r\n`),
      )
      let text = ''
      socket.on('data', (part) => (text += String(part)))
      socket.on('end', () => resolve(text))
      socket.on('error', (error: NodeJS.ErrnoException) => resolve(`Fehler ${error.code}`))
    })
  const answer = await secure('mia.example.com')
  assert.match(answer, /sicher https/)
  assert.match(answer, /strict-transport-security: max-age=63072000; includeSubDomains/i)
  assert.match(await secure('lea.example.com'), /^Fehler/)
  const plain = await visit('mia.example.com', '/x?y=1')
  assert.deepEqual([plain.status, plain.headers.location], [308, `https://mia.example.com:${httpsPort}/x?y=1`])
})

test('Zertifikate kommen von selbst, und die Prüfung läuft über den Proxy', NEEDS_PROXY, async (t) => {
  const seen: string[] = []
  const world = await openWorld(t, {
    order: async ({ domains, publish, retract }) => {
      await publish('zeichen', 'zeichen.abdruck')
      seen.push((await world.visit(domains[0]!, '/.well-known/acme-challenge/zeichen')).body)
      await retract('zeichen')
      seen.push(String((await world.visit(domains[0]!, '/.well-known/acme-challenge/zeichen')).status))
      if (domains[0] === 'fehlt.example.com') throw new AcmeError('Der Grund')
      return split(selfSigned(domains, 90))
    },
  })
  const { ask, setUp } = world
  const web = await service(() => ({ status: 418, body: '' }))
  t.after(() => web.server.close())
  await setUp()
  await ask('POST', 'hosts', proxyHost(['geht.example.com'], web.port, { https: 'auto' }))
  await ask('POST', 'hosts', proxyHost(['fehlt.example.com'], web.port, { https: 'auto' }))
  const list = async () => (await ask('GET', 'certificates')).body as CertificateView[]
  await until(async () => (await list()).length === 2 && (await list()).every(({ state }) => state.title !== 'Wird geholt'))
  assert.deepEqual(
    (await list()).map(({ domains, state }) => [domains[0], state.title, state.detail]),
    [
      ['geht.example.com', 'Gültig', undefined],
      ['fehlt.example.com', 'Nicht ausgestellt', 'Der Grund'],
    ],
  )
  assert.deepEqual(seen, ['zeichen.abdruck', '418', 'zeichen.abdruck', '418'])
})

test('Streams leiten einen ganzen Port weiter, belegte Ports werden erkannt', NEEDS_PROXY, async (t) => {
  const { ask, setUp, httpPort } = await openWorld(t)
  const echo = createTcp((socket) => socket.pipe(socket))
  await new Promise<void>((resolve) => echo.listen(0, '127.0.0.1', resolve))
  const blocked = createTcp()
  await new Promise<void>((resolve) => blocked.listen(0, resolve))
  t.after(() => (echo.close(), blocked.close()))
  await setUp()
  const port = await freePort()
  const targetPort = (echo.address() as AddressInfo).port
  assert.equal((await ask('POST', 'streams', { name: 'Echo', port, host: '127.0.0.1', targetPort })).status, 201)
  const answer = await new Promise<string>((resolve, reject) => {
    const socket = connect(port, '127.0.0.1', () => socket.write('hallo'))
    socket.on('data', (part) => (resolve(String(part)), socket.destroy()))
    socket.on('error', reject)
  })
  assert.equal(answer, 'hallo')
  const own = await ask('POST', 'streams', { name: 'Eigen', port: httpPort, host: '127.0.0.1', targetPort })
  assert.equal((own.body as { error: string }).error, `Port ${httpPort} nutzt Fairway schon selbst`)
  const taken = (blocked.address() as AddressInfo).port
  const refused = await ask('POST', 'streams', { name: 'Belegt', port: taken, host: '127.0.0.1', targetPort })
  assert.deepEqual(
    [refused.status, (refused.body as { error: string }).error],
    [409, `Port ${taken} ist schon von einem anderen Programm belegt`],
  )
  assert.equal(((await ask('GET', 'streams')).body as unknown[]).length, 1)
})

test('ein gescheiterter Wechsel lässt alles, wie es war', NEEDS_PROXY, async (t) => {
  const { fairway, ask, setUp, visit } = await openWorld(t)
  const web = await service(() => 'noch da')
  t.after(() => web.server.close())
  await setUp()
  await ask('POST', 'hosts', proxyHost(['a.example.com'], web.port))
  await assert.rejects(
    fairway.control.change(() => {
      fairway.store.run('delete from hosts')
      throw new Error('mittendrin')
    }),
  )
  assert.equal((await visit('a.example.com')).body, 'noch da')
  assert.equal(((await ask('GET', 'hosts')).body as unknown[]).length, 1)
})

test('stirbt HAProxy, startet Fairway ihn mit allen Hosts neu', NEEDS_PROXY, async (t) => {
  const { fairway, ask, setUp, visit } = await openWorld(t)
  const web = await service(() => 'wieder da')
  t.after(() => web.server.close())
  await setUp()
  await ask('POST', 'hosts', proxyHost(['a.example.com'], web.port))
  process.kill(Number(/^Pid: (\d+)$/m.exec(await fairway.engine.ask('show info'))![1]), 'SIGKILL')
  await until(() =>
    visit('a.example.com').then(
      ({ body }) => body === 'wieder da',
      () => false,
    ),
  )
})

test('Namen werden aufgelöst, unbekannte melden sich in der Oberfläche', NEEDS_PROXY, async (t) => {
  const { ask, setUp, visit } = await openWorld(t, { known: { web: '127.0.0.1' } })
  const web = await service(() => 'gefunden')
  t.after(() => web.server.close())
  await setUp()
  const to = (host: string) => ({ target: { scheme: 'http' as const, host, port: web.port, verify: false } })
  await ask('POST', 'hosts', proxyHost(['a.example.com'], web.port, to('web')))
  const { item } = (await ask('POST', 'hosts', proxyHost(['b.example.com'], web.port, to('fehlt')))).body as Saved<HostView>
  assert.equal((await visit('a.example.com')).body, 'gefunden')
  assert.equal(item.state.detail, 'Der Name fehlt lässt sich nicht auflösen')
  const lost = await visit('b.example.com')
  assert.deepEqual([lost.status, /nicht erreichbar/.test(lost.body)], [503, true])
})

for (const contained of [true, false])
  test(`0.0.0.0 meint den Server, ${contained ? 'in Docker' : 'ohne Docker'}`, NEEDS_PROXY, async (t) => {
    const { ask, setUp, visit } = await openWorld(t, { contained, known: contained ? { 'host.docker.internal': '127.0.0.1' } : {} })
    const web = await service((path) => `web ${path}`)
    t.after(() => web.server.close())
    await setUp()
    const there = { scheme: 'http' as const, host: '0.0.0.0', port: web.port, verify: false }
    const { status } = await ask(
      'POST',
      'hosts',
      proxyHost(['app.example.com'], 80, { target: there, paths: [{ ...there, path: '/api', host: '::' }] }),
    )
    assert.equal(status, 201)
    assert.equal((await visit('app.example.com')).body, 'web /')
    assert.equal((await visit('app.example.com', '/api')).body, 'web /api')
    const port = await freePort()
    await ask('POST', 'streams', { name: 'Web', port, host: '0.0.0.0', targetPort: web.port })
    assert.equal(await (await fetch(`http://127.0.0.1:${port}/direkt`)).text(), 'web /direkt')
  })

test('antwortet unter 0.0.0.0 niemand, steht der Grund dabei', NEEDS_PROXY, async (t) => {
  const { ask, setUp } = await openWorld(t, { contained: true, known: { 'host.docker.internal': '127.0.0.1' } })
  await setUp()
  await ask(
    'POST',
    'hosts',
    proxyHost(['app.example.com'], await freePort(), {
      target: { scheme: 'http', host: '0.0.0.0', port: await freePort(), verify: false },
    }),
  )
  let detail = ''
  for (let turn = 0; turn < 120 && !detail; turn += 1) {
    await pause(250)
    detail = ((await ask('GET', 'hosts')).body as HostView[])[0]?.state.detail ?? ''
  }
  assert.match(detail, /auf allen Adressen lauschen/)
})

test('nur vorgeschaltete Proxys dürfen die Adresse des Besuchers nennen', NEEDS_PROXY, async (t) => {
  const { ask, setUp, visit } = await openWorld(t)
  const web = await service((_, headers) => `${headers['x-forwarded-for']} ${headers['x-forwarded-proto']}`)
  t.after(() => web.server.close())
  await setUp()
  await ask('POST', 'hosts', proxyHost(['a.example.com'], web.port))
  const fake = { 'x-forwarded-for': '198.51.100.7, 203.0.113.9', 'x-forwarded-proto': 'https' }
  assert.equal((await visit('a.example.com', '/', fake)).body, '127.0.0.1 http')
  const settings = (await ask('GET', 'settings')).body as Settings
  await ask('PUT', 'settings', { ...settings, trusted: ['127.0.0.0/8'] })
  assert.equal((await visit('a.example.com', '/', fake)).body, '203.0.113.9 https')
})

test('unbekannte Domains lassen sich umleiten oder trennen', NEEDS_PROXY, async (t) => {
  const { ask, setUp, visit } = await openWorld(t)
  await setUp()
  const settings = (await ask('GET', 'settings')).body as Settings
  assert.match((await visit('nix.example.com')).body, /noch nichts eingerichtet/)
  await ask('PUT', 'settings', { ...settings, fallback: 'redirect', fallbackUrl: 'https://www.example.com' })
  assert.equal((await visit('nix.example.com', '/a')).headers.location, 'https://www.example.com/')
  await ask('PUT', 'settings', { ...settings, fallback: 'close' })
  await assert.rejects(visit('nix.example.com'))
})

test('WebSockets laufen von selbst und überleben eine Änderung am Host', NEEDS_PROXY, async (t) => {
  const { ask, setUp, httpPort } = await openWorld(t)
  const [web, other] = [await service(() => 'kein Socket'), await service(() => 'neu')]
  web.server.on('upgrade', (incoming, socket) => {
    const accept = createHash('sha1')
      .update(`${incoming.headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`)
      .digest('base64')
    socket.write(`HTTP/1.1 101 Switching Protocols
upgrade: websocket
connection: upgrade
sec-websocket-accept: ${accept}

`)
    socket.pipe(socket)
  })
  t.after(() => (web.server.close(), other.server.close()))
  await setUp()
  const { id } = ((await ask('POST', 'hosts', proxyHost(['a.example.com'], web.port))).body as Saved<HostView>).item
  const socket = connect(httpPort, '127.0.0.1', () =>
    socket.write(
      'GET /ws HTTP/1.1\r\nhost: a.example.com\r\nupgrade: websocket\r\nconnection: upgrade\r\nsec-websocket-key: ZmFpcndheS10ZXN0LTE2Yg==\r\nsec-websocket-version: 13\r\n\r\n',
    ),
  )
  t.after(() => socket.destroy())
  let heard = ''
  socket.on('data', (part) => (heard += String(part)))
  await until(() => heard.includes('101 Switching'))
  await ask('PUT', `hosts/${id}`, proxyHost(['a.example.com'], other.port))
  socket.write('noch verbunden')
  await until(() => heard.endsWith('noch verbunden'))
})

test('startet nur die Oberfläche neu, läuft der Verkehr ohne Pause weiter', NEEDS_PROXY, async (t) => {
  const data = mkdtempSync(join(tmpdir(), 'fw-'))
  const [httpPort, httpsPort, port] = await Promise.all([freePort(), freePort(), freePort()])
  const options = { data, webRoot: 'gibt-es-nicht', version: '0.0.0', program: PROGRAM, httpPort, httpsPort, port, quiet: true }
  const web = await service(() => 'läuft')
  const visit = () =>
    new Promise<string>((resolve) =>
      get({ host: '127.0.0.1', port: httpPort, headers: { host: 'a.example.com' }, agent: false }, (response) => {
        response.on('data', (part) => resolve(String(part)))
      }).on('error', (error) => resolve(error.message)),
    )
  const first = await createFairway(options)
  await first.start()
  await first.control.change(() => first.control.saveHost(proxyHost(['a.example.com'], web.port)))
  const master = readFileSync(join(data, 'haproxy/haproxy.pid'), 'utf8')
  await first.stop({ proxy: false })
  assert.equal(await visit(), 'läuft')
  const second = await createFairway(options)
  t.after(async () => {
    await second.stop()
    web.server.close()
    rmSync(data, { recursive: true, force: true })
  })
  await second.start()
  assert.equal(await visit(), 'läuft')
  assert.equal(readFileSync(join(data, 'haproxy/haproxy.pid'), 'utf8'), master)
})
