import assert from 'node:assert/strict'
import { createServer, type IncomingMessage } from 'node:http'
import type { AddressInfo } from 'node:net'
import { test, type TestContext } from 'node:test'
import { deflateRawSync } from 'node:zlib'
import { AcmeError } from '../server/acme.ts'
import { allowedNetworks } from '../server/import/allowed.ts'
import { unzip } from '../server/import/archive.ts'
import { statementsIn, weigh } from '../server/import/lines.ts'
import type { AccessView, CertificateView, HostView, ImportDone, ImportDraft, Saved, StreamView } from '../shared/types.ts'
import { oldDatabase, oldProxy, pair, tarOf } from './altbestand.ts'
import { freePort, NEEDS_PROXY, openWorld, proxyHost, service } from './welt.ts'

const later = async () => {
  throw new AcmeError('Port 80 gehört noch dem alten Proxy', 'dns')
}

async function openOld(t: TestContext) {
  const world = await openWorld(t, { order: later, known: { shop: '127.0.0.1' } })
  await world.setUp()
  const upload = async (bytes: Buffer) => {
    const { status, body } = await world.ask('POST', 'import/file', bytes, { 'content-type': 'application/octet-stream' })
    return { status, draft: body as ImportDraft, error: (body as { error?: string }).error }
  }
  const take = async (draft: ImportDraft, skip: string[] = []) => {
    const { status, body } = await world.ask('POST', `import/${draft.id}`, { skip })
    return { status, done: (body as Saved<ImportDone>).item, error: (body as { error?: string }).error }
  }
  const verdicts = (draft: ImportDraft) => Object.fromEntries(draft.items.map(({ name, verdict }) => [name, verdict]))
  return { ...world, upload, take, verdicts }
}

test('Hosts, Listen, Streams und Zertifikate kommen mit und laufen sofort', NEEDS_PROXY, async (t) => {
  const { ask, visit, upload, take } = await openOld(t)
  const app = await service((path, headers) => `${path} ${headers.authorization ?? 'ohne'}`)
  t.after(() => app.server.close())
  const own = pair(['*.intern.example.com'])
  const free = pair(['shop.example.com', 'www.shop.example.com'])
  const streamPort = await freePort()
  const database = oldDatabase({
    proxy_host: [
      oldProxy(['shop.example.com', 'www.shop.example.com'], 'shop', app.port, {
        certificate_id: 2,
        block_exploits: 1,
        caching_enabled: 1,
        locations: JSON.stringify([{ path: '/api', forward_scheme: 'http', forward_host: '127.0.0.1', forward_port: app.port }]),
      }),
      oldProxy(['wiki.intern.example.com'], '127.0.0.1', app.port, { certificate_id: 1, access_list_id: 1 }),
      oldProxy(['weg.example.com'], '127.0.0.1', app.port, { is_deleted: 1 }),
      oldProxy(['aus.example.com'], '127.0.0.1', app.port, { enabled: 0 }),
    ],
    redirection_host: [
      { domain_names: '["alt.example.com"]', forward_domain_name: 'shop.example.com', preserve_path: 1, forward_http_code: 301 },
    ],
    dead_host: [{ domain_names: '["zu.example.com"]' }],
    stream: [{ incoming_port: streamPort, forwarding_host: '127.0.0.1', forwarding_port: app.port, tcp_forwarding: 1 }],
    access_list: [{ name: 'Familie', satisfy_any: 0, pass_auth: 0 }],
    access_list_auth: [{ access_list_id: 1, username: 'mia', password: 'altes:passwort' }],
    certificate: [
      {
        provider: 'other',
        domain_names: '["*.intern.example.com"]',
        meta: JSON.stringify({ certificate: own.chain, certificate_key: own.key }),
      },
      { provider: 'letsencrypt', domain_names: '["shop.example.com","www.shop.example.com"]', meta: '{}' },
    ],
    setting: [{ id: 'default-site', value: 'redirect', meta: '{"redirect":"https://www.example.com"}' }],
  })
  const archive = tarOf([
    { name: 'npm/data/logs/proxy.log', content: 'x'.repeat(3000) },
    { name: 'npm/data/database.sqlite', content: database },
    { name: 'npm/letsencrypt/archive/npm-2/privkey3.pem', content: free.key },
    { name: 'npm/letsencrypt/archive/npm-2/fullchain3.pem', content: free.chain },
    { name: 'npm/letsencrypt/live/npm-2/fullchain.pem', link: '../../archive/npm-2/fullchain3.pem' },
    { name: 'npm/letsencrypt/live/npm-2/privkey.pem', hard: 'npm/letsencrypt/archive/npm-2/privkey3.pem' },
  ])
  const { status, draft } = await upload(archive)
  assert.equal(status, 200)
  assert.deepEqual([draft.lists, draft.certificates, draft.fallback, draft.ports], [['Familie'], 2, 'redirect', [streamPort]])
  assert.doesNotMatch(JSON.stringify(draft), /altes:passwort|PRIVATE KEY/)

  const { status: taken, done } = await take(draft)
  assert.equal(taken, 201)
  assert.deepEqual(done, { hosts: 5, streams: 1, lists: 1, certificates: 2 })
  assert.equal((await visit('shop.example.com', '/api/x')).body, '/api/x ohne')
  assert.equal((await visit('alt.example.com', '/a?b=1')).headers.location, 'http://shop.example.com/a?b=1')
  assert.equal((await visit('wiki.intern.example.com')).status, 401)
  const login = { authorization: `Basic ${Buffer.from('mia:altes:passwort').toString('base64')}` }
  assert.equal((await visit('wiki.intern.example.com', '/', login)).body, '/ ohne')
  assert.equal((await visit('fremd.example.org')).headers.location, 'https://www.example.com/')

  const hosts = (await ask('GET', 'hosts')).body as HostView[]
  const shop = hosts.find(({ domains }) => domains[0] === 'shop.example.com')!
  assert.deepEqual([shop.https, shop.secure.title, shop.cache, shop.blockAttacks], ['auto', 'HTTPS', true, true])
  assert.equal(hosts.find(({ domains }) => domains[0] === 'aus.example.com')?.enabled, false)
  assert.deepEqual(
    ((await ask('GET', 'streams')).body as StreamView[]).map(({ name, port }) => [name, port]),
    [[`Port ${streamPort}`, streamPort]],
  )
  assert.deepEqual(
    ((await ask('GET', 'certificates')).body as CertificateView[]).map(({ kind, state }) => [kind, state.title]).toSorted(),
    [
      ['auto', 'Gültig'],
      ['own', 'Gültig'],
    ],
  )
  assert.equal((await take(draft)).status, 404)
})

test('was anders wäre, kommt ausgeschaltet oder gar nicht, mit Begründung', NEEDS_PROXY, async (t) => {
  const { ask, upload, take, verdicts } = await openOld(t)
  await ask('POST', 'hosts', proxyHost(['da.example.com'], 80))
  const { draft } = await upload(
    oldDatabase({
      proxy_host: [
        oldProxy(['konto.example.com'], 'konto', 9000, { advanced_config: 'auth_request /pruefen;\nclient_max_body_size 0;' }),
        oldProxy(['da.example.com'], 'da', 80),
        oldProxy(['mail.*'], 'mail', 80),
        oldProxy(['liste.example.com'], 'liste', 80, { access_list_id: 9 }),
        oldProxy(['pfad.example.com'], 'pfad', 80, {
          locations: JSON.stringify([
            { path: '/', forward_scheme: 'https', forward_host: 'start', forward_port: 8443 },
            { path: '/alt', forward_scheme: 'http', forward_host: 'neu/alt', forward_port: 80 },
            { path: '/um', forward_scheme: 'http', forward_host: 'neu/anders', forward_port: 80 },
          ]),
        }),
        oldProxy(['*.platz.example.com'], 'platz', 80, { certificate_id: 1 }),
        oldProxy(['npm.example.com'], '127.0.0.1', 81),
      ],
      stream: [
        { incoming_port: 5353, forwarding_host: 'dns', forwarding_port: 53, udp_forwarding: 1 },
        { incoming_port: 8883, forwarding_host: 'mqtt', forwarding_port: 1883, tcp_forwarding: 1, certificate_id: 1 },
      ],
      certificate: [{ provider: 'letsencrypt', domain_names: '["*.platz.example.com"]', meta: '{"dns_challenge":true}' }],
    }),
  )
  assert.deepEqual(verdicts(draft), {
    'konto.example.com': 'check',
    'da.example.com': 'known',
    'mail.*': 'never',
    'liste.example.com': 'check',
    'pfad.example.com': 'ready',
    '*.platz.example.com': 'ready',
    'npm.example.com': 'ready',
    'Port 5353': 'never',
    'Port 8883': 'never',
  })
  const notes = Object.fromEntries(draft.items.map((item) => [item.name, item.notes.join(' ')]))
  assert.match(notes['konto.example.com']!, /auth_request \/pruefen$/)
  assert.match(notes['*.platz.example.com']!, /brauchst du ein eigenes Zertifikat/)
  assert.match(notes['npm.example.com']!, /Jetzt ist es die von Fairway/)

  const skip = draft.items.find(({ name }) => name === 'npm.example.com')!.key
  assert.deepEqual((await take(draft, [skip])).done, { hosts: 4, streams: 0, lists: 0, certificates: 0 })
  const hosts = new Map(((await ask('GET', 'hosts')).body as HostView[]).map((host) => [host.domains[0], host]))
  assert.deepEqual(
    [hosts.get('konto.example.com')?.enabled, hosts.get('liste.example.com')?.enabled, hosts.has('npm.example.com')],
    [false, false, false],
  )
  const path = hosts.get('pfad.example.com')!
  assert.deepEqual([path.target?.host, path.target?.scheme, path.paths.map((entry) => entry.path)], ['start', 'https', ['/alt']])
})

test('zweimal übernehmen legt nichts doppelt an', NEEDS_PROXY, async (t) => {
  const { ask, upload, take } = await openOld(t)
  const lists = {
    access_list: [{ name: 'Büro' }],
    access_list_client: [{ access_list_id: 1, address: '198.51.100.0/24', directive: 'allow' }],
  }
  const first = await upload(oldDatabase({ ...lists, proxy_host: [oldProxy(['a.example.com'], 'a', 80, { access_list_id: 1 })] }))
  await take(first.draft)
  const second = await upload(
    oldDatabase({
      ...lists,
      proxy_host: [oldProxy(['a.example.com'], 'a', 80), oldProxy(['b.example.com'], 'b', 80, { access_list_id: 1 })],
    }),
  )
  assert.deepEqual(
    second.draft.items.map(({ verdict }) => verdict),
    ['known', 'ready'],
  )
  await take(second.draft)
  await ask('PUT', 'access/1', { name: 'Büro', mode: 'all', networks: ['203.0.113.0/24'], users: [], forwardLogin: true })
  const third = await upload(oldDatabase({ ...lists, proxy_host: [oldProxy(['c.example.com'], 'c', 80, { access_list_id: 1 })] }))
  await take(third.draft)
  const access = (await ask('GET', 'access')).body as AccessView[]
  assert.deepEqual(
    access.map(({ name, hosts }) => [name, hosts]),
    [
      ['Büro', ['a.example.com', 'b.example.com']],
      ['Büro (NginxProxyManager)', ['c.example.com']],
    ],
  )
})

test('fremde und kaputte Dateien werden verständlich abgelehnt', async (t) => {
  const { ask, setUp } = await openWorld(t, { start: false })
  const send = async (bytes: Buffer) =>
    (await ask('POST', 'import/file', bytes, { 'content-type': 'application/octet-stream' })) as { status: number; body: { error: string } }
  assert.equal((await send(Buffer.from('x'))).status, 401)
  await setUp()
  assert.match((await send(Buffer.from('irgendetwas'))).body.error, /^Damit kann Fairway nichts anfangen/)
  assert.match((await send(tarOf([{ name: 'a.txt', content: 'a' }]))).body.error, /keine database\.sqlite/)
  assert.match((await send(tarOf([{ name: 'data/database.sqlite', content: 'SQLite format 3\0 kaputt' }]))).body.error, /nicht lesbar/)
  assert.match((await send(tarOf([{ name: 'a', content: 'a' }]).subarray(0, 40))).body.error, /beschädigt/)
})

test('über die Adresse kommt alles außer Passwörtern und eigenen Schlüsseln', NEEDS_PROXY, async (t) => {
  const { ask, take } = await openOld(t)
  const free = pair(['shop.example.com'])
  const zip = zipOf({ 'cert1.pem': free.chain, 'fullchain1.pem': free.chain, 'privkey1.pem': free.key })
  const old = createServer(async (request, response) => {
    const reply = (value: unknown, status = 200) =>
      response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(value))
    const body = await textOf(request)
    const path = request.url!.split('?')[0]
    if (path === '/api/') return reply({ status: 'OK', version: { major: 2 } })
    if (path === '/api/tokens')
      return JSON.parse(body).secret === 'altes-passwort'
        ? reply({ requires_2fa: true, challenge_token: 'frage' })
        : reply({ error: {} }, 401)
    if (path === '/api/tokens/2fa') return JSON.parse(body).code === '123456' ? reply({ token: 'schein' }) : reply({ error: {} }, 401)
    if (request.headers.authorization !== 'Bearer schein') return reply({}, 401)
    if (path === '/api/nginx/proxy-hosts')
      return reply([
        {
          id: 1,
          domain_names: ['shop.example.com'],
          forward_scheme: 'http',
          forward_host: 'shop',
          forward_port: 80,
          certificate_id: 1,
          ssl_forced: true,
          access_list_id: 1,
          enabled: true,
          locations: null,
        },
      ])
    if (path === '/api/nginx/access-lists')
      return reply([
        {
          id: 1,
          name: 'Team',
          satisfy_any: false,
          pass_auth: false,
          items: [{ username: 'lea', password: '', hint: 'g*******' }],
          clients: [],
        },
      ])
    if (path === '/api/nginx/certificates') return reply([{ id: 1, provider: 'letsencrypt', domain_names: ['shop.example.com'], meta: {} }])
    if (path === '/api/nginx/certificates/1/download') return response.writeHead(200).end(zip)
    if (path === '/api/settings') return reply({ error: {} }, 403)
    return reply([])
  }).listen(0, '127.0.0.1')
  await new Promise((resolve) => old.once('listening', resolve))
  t.after(() => old.close())
  const address = `127.0.0.1:${(old.address() as AddressInfo).port}`
  const login = { address, email: 'emi@example.com', password: 'altes-passwort' }

  assert.equal((await ask('POST', 'import/address', { ...login, password: 'falsch' })).status, 400)
  assert.deepEqual((await ask('POST', 'import/address', login)).body, { code: true })
  assert.deepEqual(((await ask('POST', 'import/address', { ...login, code: '000000' })).body as { fields: object }).fields, {
    code: 'Der Code stimmt nicht',
  })
  const draft = (await ask('POST', 'import/address', { ...login, code: '123456' })).body as ImportDraft
  assert.deepEqual([draft.certificates, draft.items[0]?.notes], [1, ['Setz für lea in der Zugriffsliste Team neue Passwörter']])
  assert.equal((await take(draft)).done.lists, 1)
  assert.equal((await ask('POST', 'import/address', { ...login, address: '127.0.0.1:1' })).status, 400)
})

test('Netze behalten ihre Ausnahmen', () => {
  const rule = (address: string, allow = true) => ({ address, allow })
  assert.deepEqual(allowedNetworks([rule('203.0.113.0/24'), rule('203.0.113.9', false)]), ['203.0.113.0/24'])
  assert.deepEqual(allowedNetworks([rule('203.0.113.4', false), rule('203.0.113.0/29')]), [
    '203.0.113.0/30',
    '203.0.113.5/32',
    '203.0.113.6/31',
  ])
  assert.deepEqual(allowedNetworks([rule('203.0.113.0/24', false), rule('203.0.113.7')]), [])
  assert.deepEqual(allowedNetworks([rule('all')]), ['0.0.0.0/0', '::/0'])
  assert.deepEqual(allowedNetworks([rule('2001:db8::/126', false), rule('2001:db8::/125')]), ['2001:db8::4/126'])
  assert.equal(allowedNetworks([rule('198.51.100.1', false), rule('all')]).length, 33)
})

test('nginx-Zeilen werden zerlegt und eingeordnet', () => {
  assert.deepEqual(statementsIn('# nur ein Hinweis\nadd_header X "a; b"; location /x { deny all; return 403; }\nproxy_buffering off'), [
    'add_header X "a; b"',
    'location /x { deny all; return 403; }',
    'proxy_buffering off',
  ])
  const lines = weigh(
    'client_max_body_size 5g; proxy_set_header Host $host; proxy_set_header X-Mia 1; allow 203.0.113.1; proxy_read_timeout 10m;',
  )
  assert.deepEqual(lines, { headers: ['proxy_set_header X-Mia 1'], foreign: ['allow 203.0.113.1'], longest: 600 })
})

async function textOf(request: IncomingMessage) {
  let text = ''
  for await (const part of request) text += String(part)
  return text
}

function zipOf(files: Record<string, string>): Buffer {
  const bodies: Buffer[] = []
  const entries: Buffer[] = []
  let at = 0
  for (const [name, text] of Object.entries(files)) {
    const body = deflateRawSync(text)
    const local = Buffer.alloc(30)
    local.write('PK\x03\x04', 'latin1')
    local.writeUInt16LE(8, 8)
    local.writeUInt16LE(name.length, 26)
    const entry = Buffer.alloc(46)
    entry.write('PK\x01\x02', 'latin1')
    entry.writeUInt16LE(8, 10)
    entry.writeUInt32LE(body.length, 20)
    entry.writeUInt16LE(name.length, 28)
    entry.writeUInt32LE(at, 42)
    bodies.push(local, Buffer.from(name), body)
    entries.push(entry, Buffer.from(name))
    at += 30 + name.length + body.length
  }
  const end = Buffer.alloc(22)
  end.write('PK\x05\x06', 'latin1')
  end.writeUInt16LE(Object.keys(files).length, 10)
  end.writeUInt32LE(at, 16)
  return Buffer.concat([...bodies, ...entries, end])
}

test('ein ZIP mit Zertifikaten wird gelesen', () => {
  assert.deepEqual(
    [...unzip(zipOf({ 'a.pem': 'eins', 'b.pem': 'zwei' }))],
    [
      ['a.pem', 'eins'],
      ['b.pem', 'zwei'],
    ],
  )
  assert.equal(unzip(Buffer.from('kein ZIP')).size, 0)
})
