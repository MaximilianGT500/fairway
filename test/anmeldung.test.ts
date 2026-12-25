import assert from 'node:assert/strict'
import { createHash, generateKeyPairSync, randomBytes, sign, type KeyObject } from 'node:crypto'
import { createServer, type IncomingMessage } from 'node:http'
import type { AddressInfo } from 'node:net'
import { test, type TestContext } from 'node:test'
import type { Endpoints } from '../server/login/providers.ts'
import { addressOf, base32, codeAt, fromBase32, matchingStep } from '../server/login/second.ts'
import type { Account, Session } from '../shared/types.ts'
import { openWorld } from './welt.ts'

const ORIGIN = 'http://localhost'
const STEP = () => Math.floor(Date.now() / 30_000)
type World = Awaited<ReturnType<typeof openWorld>>
type Failure = { error: string; fields: Record<string, string> }

function cbor(value: unknown): Buffer {
  const head = (kind: number, size: number) =>
    size < 24
      ? Buffer.from([(kind << 5) | size])
      : size < 256
        ? Buffer.from([(kind << 5) | 24, size])
        : Buffer.from([(kind << 5) | 25, size >> 8, size & 255])
  if (typeof value === 'number') return value >= 0 ? head(0, value) : head(1, -1 - value)
  if (typeof value === 'string') return Buffer.concat([head(3, Buffer.byteLength(value)), Buffer.from(value)])
  if (value instanceof Uint8Array) return Buffer.concat([head(2, value.length), value])
  const entries = value instanceof Map ? [...value] : Object.entries(value as object)
  return Buffer.concat([head(5, entries.length), ...entries.flatMap(([key, entry]) => [cbor(key), cbor(entry)])])
}

const hash = (value: string | Uint8Array) => createHash('sha256').update(value).digest()

function createKey(domain = 'localhost', origin = ORIGIN) {
  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' })
  const { x, y } = publicKey.export({ format: 'jwk' })
  const id = randomBytes(32)
  let counter = 0
  const client = (type: string, challenge: string) => Buffer.from(JSON.stringify({ type, challenge, origin, crossOrigin: false }))
  const data = (flags: number, more: Buffer = Buffer.alloc(0)) => {
    const count = Buffer.alloc(4)
    count.writeUInt32BE(++counter)
    return Buffer.concat([hash(domain), Buffer.from([flags]), count, more])
  }
  const wrap = (response: object) => ({
    id: id.toString('base64url'),
    rawId: id.toString('base64url'),
    type: 'public-key',
    clientExtensionResults: {},
    response,
  })
  return {
    id: id.toString('base64url'),
    make(challenge: string, flags = 0x45) {
      const cose = cbor(
        new Map<number, unknown>([
          [1, 2],
          [3, -7],
          [-1, 1],
          [-2, Buffer.from(x!, 'base64url')],
          [-3, Buffer.from(y!, 'base64url')],
        ]),
      )
      const size = Buffer.from([0, id.length])
      const authData = data(flags, Buffer.concat([Buffer.alloc(16), size, id, cose]))
      return wrap({
        clientDataJSON: client('webauthn.create', challenge).toString('base64url'),
        attestationObject: cbor({ fmt: 'none', attStmt: {}, authData }).toString('base64url'),
        transports: ['internal'],
      })
    },
    use(challenge: string, flags = 0x05) {
      const clientData = client('webauthn.get', challenge)
      const authenticatorData = data(flags)
      return wrap({
        clientDataJSON: clientData.toString('base64url'),
        authenticatorData: authenticatorData.toString('base64url'),
        signature: sign('sha256', Buffer.concat([authenticatorData, hash(clientData)]), privateKey).toString('base64url'),
      })
    },
  }
}

const passkeyOptions = async ({ ask }: World, path: string) =>
  (await ask('POST', path)).body as { ticket: string; options: { challenge: string } }

async function addKey(world: World, key = createKey()) {
  const { ticket, options } = await passkeyOptions(world, 'me/passkeys/options')
  return { key, saved: await world.ask('POST', 'me/passkeys', { ticket, name: 'Emis Handy', response: key.make(options.challenge) }) }
}

test('Anmelden mit Passkey, ohne E-Mail und Passwort', async (t) => {
  const world = await openWorld(t, { start: false })
  const { ask, setUp, signOut } = world
  await setUp()
  const { key, saved } = await addKey(world)
  assert.equal(saved.status, 201)
  assert.equal((await addKey(world, key)).saved.status, 409)
  signOut()

  const { ticket, options } = await passkeyOptions(world, 'login/passkey/options')
  const response = key.use(options.challenge)
  const entered = await ask('POST', 'login/passkey', { ticket, response })
  assert.equal(entered.status, 200)
  assert.equal((entered.body as Session).user?.name, 'Emi')
  const { passkeys, devices } = (await ask('GET', 'me')).body as Account
  assert.deepEqual([passkeys[0]?.name, passkeys[0]?.usedAt !== null], ['Emis Handy', true])
  assert.equal(devices.find(({ current }) => current)?.way, 'Passkey')

  signOut()
  assert.equal((await ask('POST', 'login/passkey', { ticket, response })).status, 401)
  const again = await passkeyOptions(world, 'login/passkey/options')
  const forged = createKey()
  assert.equal((await ask('POST', 'login/passkey', { ticket: again.ticket, response: forged.use(again.options.challenge) })).status, 401)
})

test('ein Passkey gilt nur für die eigene Domain und nur mit Entsperren', async (t) => {
  const world = await openWorld(t, { start: false })
  await world.setUp()
  assert.equal((await addKey(world, createKey('localhost', 'http://falsch.example.com'))).saved.status, 401)
  assert.equal((await addKey(world, createKey('falsch.example.com'))).saved.status, 401)
  const { key } = await addKey(world)
  world.signOut()
  const { ticket, options } = await passkeyOptions(world, 'login/passkey/options')
  assert.equal((await world.ask('POST', 'login/passkey', { ticket, response: key.use(options.challenge, 0x01) })).status, 401)
})

test('Einmalcodes entsprechen RFC 6238', () => {
  const secret = base32(Buffer.from('12345678901234567890'))
  assert.equal(secret, 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ')
  assert.equal(fromBase32(secret).toString(), '12345678901234567890')
  assert.deepEqual(
    [59, 1111111109, 1111111111, 1234567890, 2000000000].map((at) => codeAt(secret, Math.floor(at / 30))),
    ['287082', '081804', '050471', '005924', '279037'],
  )
  const at = 1111111109_000
  const step = Math.floor(at / 30_000)
  assert.equal(matchingStep(secret, '081 804', 0, at), step)
  assert.equal(matchingStep(secret, '081804', step, at), null)
  assert.equal(matchingStep(secret, codeAt(secret, step - 2), 0, at), null)
  assert.match(addressOf(secret, 'emi@example.com'), /^otpauth:\/\/totp\/Fairway%3Aemi%40example\.com\?secret=GEZD/)
})

async function turnOn({ ask }: World) {
  const { secret } = (await ask('POST', 'me/second/plan')).body as { secret: string }
  const { codes } = (await ask('POST', 'me/second', { code: codeAt(secret, STEP()) })).body as { codes: string[] }
  return { secret, codes }
}

test('mit zweitem Faktor reicht das Passwort allein nicht', async (t) => {
  const world = await openWorld(t, { start: false })
  const { ask, setUp, signOut } = world
  await setUp()
  const plan = (await ask('POST', 'me/second/plan')).body as { secret: string }
  assert.equal(((await ask('POST', 'me/second', { code: '000000' })).body as Failure).fields.code !== undefined, true)
  assert.ok(plan.secret)
  const { secret, codes } = await turnOn(world)
  assert.equal(codes.length, 8)
  signOut()

  const login = () => ask('POST', 'login', { email: 'emi@example.com', password: 'lang-genug-1' })
  const half = (await login()).body as Session
  assert.deepEqual([half.user, half.code], [null, true])
  assert.equal((await ask('GET', 'users')).status, 401)
  assert.equal(((await ask('GET', 'session')).body as Session).code, true)
  assert.equal((await ask('POST', 'login/code', { code: codeAt(secret, STEP()) })).status, 400)
  assert.equal((await ask('POST', 'login/code', { code: codeAt(secret, STEP() + 1) })).status, 200)
  assert.equal((await ask('GET', 'users')).status, 200)

  signOut()
  await login()
  assert.equal((await ask('POST', 'login/code', { code: codes[0]!.toUpperCase() })).status, 200)
  assert.equal(((await ask('GET', 'me')).body as Account).codes, 7)
  signOut()
  await login()
  assert.equal((await ask('POST', 'login/code', { code: codes[0] })).status, 400)
})

test('nach fünf falschen Codes beginnt die Anmeldung von vorn', async (t) => {
  const world = await openWorld(t, { start: false })
  await world.setUp()
  await turnOn(world)
  world.signOut()
  await world.ask('POST', 'login', { email: 'emi@example.com', password: 'lang-genug-1' })
  const answers: number[] = []
  for (let round = 0; round < 6; round++) answers.push((await world.ask('POST', 'login/code', { code: '000000' })).status)
  assert.deepEqual(answers, [400, 400, 400, 400, 401, 401])
})

test('Heikles braucht eine frische Bestätigung', async (t) => {
  const world = await openWorld(t, { start: false })
  const { ask, setUp, fairway } = world
  await setUp()
  fairway.store.run('update sessions set confirmed_at = 0')
  for (const path of ['me/passkeys/options', 'me/second/plan']) {
    const { status, body } = await ask('POST', path)
    assert.deepEqual([status, 'confirm' in (body as Failure).fields], [403, true], path)
  }
  assert.equal((await ask('POST', 'me/confirm', { password: 'falsch' })).status, 400)
  assert.equal((await ask('POST', 'me/confirm', { password: 'lang-genug-1' })).status, 200)
  assert.equal((await ask('POST', 'me/second/plan')).status, 200)
})

test('angemeldete Geräte lassen sich einzeln abmelden', async (t) => {
  const { ask, setUp, signOut } = await openWorld(t, { start: false })
  await setUp()
  signOut()
  await ask('POST', 'login', { email: 'emi@example.com', password: 'lang-genug-1' })
  const before = ((await ask('GET', 'me')).body as Account).devices
  assert.equal(before.length, 2)
  const other = before.find(({ current }) => !current)!
  assert.equal((await ask('DELETE', `me/devices/${other.id}`)).status, 200)
  assert.equal((await ask('DELETE', `me/devices/${other.id}`)).status, 404)
  assert.equal(((await ask('GET', 'me')).body as Account).devices.length, 1)
})

const readBody = async (incoming: IncomingMessage) => {
  let text = ''
  for await (const part of incoming) text += String(part)
  return new URLSearchParams(text)
}

async function openProvider(t: TestContext) {
  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' })
  const person = { id: 4711, sub: 'person-1', login: 'emi-berg', email: 'emi@example.com', verified: true }
  const roads = new Map<string, URLSearchParams>()
  let base = ''
  const token = (key: KeyObject, claims: object) => {
    const part = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url')
    const text = `${part({ alg: 'ES256' })}.${part(claims)}`
    return `${text}.${sign('sha256', Buffer.from(text), { key, dsaEncoding: 'ieee-p1363' }).toString('base64url')}`
  }
  const server = createServer(async (incoming, outgoing) => {
    const url = new URL(incoming.url ?? '/', base)
    const reply = (value: object, status = 200) =>
      outgoing.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(value))
    const bearer = incoming.headers.authorization === 'Bearer zugang'
    if (url.pathname === '/.well-known/openid-configuration')
      return reply({
        issuer: base,
        authorization_endpoint: `${base}/authorize`,
        token_endpoint: `${base}/token`,
        userinfo_endpoint: `${base}/userinfo`,
        jwks_uri: `${base}/keys`,
        id_token_signing_alg_values_supported: ['ES256'],
      })
    if (url.pathname === '/keys') return reply({ keys: [publicKey.export({ format: 'jwk' })] })
    if (url.pathname.endsWith('/token') || url.pathname.endsWith('/access_token')) {
      const body = await readBody(incoming)
      const road = roads.get(body.get('code') ?? '')
      const proven =
        createHash('sha256')
          .update(body.get('code_verifier') ?? '')
          .digest('base64url') === road?.get('code_challenge')
      if (!road || !proven || body.get('client_secret') !== 'geheim' || body.get('redirect_uri') !== road.get('redirect_uri'))
        return reply({ error: 'invalid_grant' }, 400)
      const now = Math.floor(Date.now() / 1000)
      const nonce = road.get('nonce')
      return reply({
        access_token: 'zugang',
        token_type: 'bearer',
        ...(nonce
          ? { id_token: token(privateKey, { iss: base, aud: 'fairway-app', sub: person.sub, iat: now, exp: now + 60, nonce }) }
          : {}),
      })
    }
    if (!bearer) return reply({ message: 'Requires authentication' }, 401)
    if (url.pathname === '/userinfo')
      return reply({ sub: person.sub, email: person.email, email_verified: person.verified, preferred_username: person.login })
    if (url.pathname === '/user') return reply({ id: person.id, login: person.login })
    if (url.pathname === '/user/emails') return reply([{ email: person.email, primary: true, verified: person.verified }])
    if (url.pathname === '/api/users/@me')
      return reply({ id: String(person.id), username: person.login, email: person.email, verified: person.verified })
    return reply({}, 404)
  })
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  t.after(() => server.close())
  const allow = (address: string) => {
    const query = new URL(address).searchParams
    const code = randomBytes(8).toString('hex')
    roads.set(code, query)
    return `${query.get('redirect_uri')}?code=${code}&state=${query.get('state')}`
  }
  return { base, person, allow, endpoints: { github: { site: base, api: base }, discord: base, google: base } satisfies Endpoints }
}

function createBrowser({ fairway }: World) {
  const jar = new Map<string, string>()
  return {
    jar,
    async go(method: string, address: string, body?: unknown) {
      const path = address.replace(ORIGIN, '')
      const response = await fairway.app.request(`${ORIGIN}${path}`, {
        method,
        headers: { 'content-type': 'application/json', cookie: [...jar].map(([name, value]) => `${name}=${value}`).join('; ') },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      })
      for (const line of response.headers.getSetCookie()) {
        const [, name, value] = /^([^=]+)=([^;]*)/.exec(line)!
        if (/max-age=0/i.test(line)) jar.delete(name!)
        else jar.set(name!, value!)
      }
      const text = await response.text()
      return {
        status: response.status,
        to: response.headers.get('location'),
        body: (text.startsWith('{') ? JSON.parse(text) : text) as never,
      }
    },
  }
}

for (const kind of ['github', 'discord', 'google', 'oidc'] as const)
  test(`Anmelden über ${kind}: verbinden, wiederkommen, Fremde bleiben draußen`, async (t) => {
    const provider = await openProvider(t)
    const world = await openWorld(t, { start: false, endpoints: provider.endpoints })
    await world.setUp()
    const input = {
      kind,
      name: 'Unser Login',
      issuer: kind === 'oidc' ? provider.base : '',
      clientId: 'fairway-app',
      clientSecret: 'geheim',
    }
    const made = await world.ask('POST', 'providers', input)
    assert.equal(made.status, 201)
    assert.ok(!JSON.stringify(made.body).includes('geheim'))

    const guest = createBrowser(world)
    const login = async (browser: ReturnType<typeof createBrowser>) => {
      const { url } = (await browser.go('POST', '/api/login/ueber/1')).body as { url: string }
      return browser.go('GET', provider.allow(url))
    }
    assert.equal((await login(guest)).to, '/?anmeldung=fremd')

    const own = createBrowser(world)
    await own.go('POST', '/api/login', { email: 'emi@example.com', password: 'lang-genug-1' })
    const { url } = (await own.go('POST', '/api/me/identities/1')).body as { url: string }
    assert.equal(new URL(url).searchParams.get('code_challenge_method'), 'S256')
    const session = own.jar.get('fairway')!
    own.jar.delete('fairway')
    assert.equal((await own.go('GET', provider.allow(url))).to, '/konto?anmeldung=verbunden')
    own.jar.set('fairway', session)
    assert.equal(((await own.go('GET', '/api/me')).body as Account).identities[0]?.label, 'emi-berg')

    assert.equal((await login(guest)).to, '/')
    assert.equal(((await guest.go('GET', '/api/session')).body as Session).user?.name, 'Emi')

    Object.assign(provider.person, { id: 1, sub: 'jemand-anderes' })
    assert.equal((await login(createBrowser(world))).to, '/?anmeldung=fremd')
  })

test('gleiche E-Mail verbindet nur, wenn es erlaubt und die Adresse bestätigt ist', async (t) => {
  const provider = await openProvider(t)
  const world = await openWorld(t, { start: false, endpoints: provider.endpoints })
  await world.setUp()
  await world.ask('POST', 'providers', { kind: 'github', clientId: 'fairway-app', clientSecret: 'geheim', byEmail: true })
  const login = async () => {
    const browser = createBrowser(world)
    const { url } = (await browser.go('POST', '/api/login/ueber/1')).body as { url: string }
    return (await browser.go('GET', provider.allow(url))).to
  }
  provider.person.verified = false
  assert.equal(await login(), '/?anmeldung=fremd')
  provider.person.verified = true
  assert.equal(await login(), '/')
})

test('die Rückkehr vom Anbieter gilt nur im selben Browser und nur einmal', async (t) => {
  const provider = await openProvider(t)
  const world = await openWorld(t, { start: false, endpoints: provider.endpoints })
  await world.setUp()
  await world.ask('POST', 'providers', { kind: 'github', clientId: 'fairway-app', clientSecret: 'geheim', byEmail: true })
  const browser = createBrowser(world)
  const { url } = (await browser.go('POST', '/api/login/ueber/1')).body as { url: string }
  const back = provider.allow(url)
  assert.equal((await createBrowser(world).go('GET', back)).to, '/?anmeldung=abgelaufen')
  const road = browser.jar.get('fairway-weg')!
  assert.equal((await browser.go('GET', back)).to, '/')
  browser.jar.set('fairway-weg', road)
  assert.equal((await browser.go('GET', back)).to, '/?anmeldung=abgelaufen')
})

test('auch über einen Anbieter wird der zweite Faktor verlangt', async (t) => {
  const provider = await openProvider(t)
  const world = await openWorld(t, { start: false, endpoints: provider.endpoints })
  await world.setUp()
  await world.ask('POST', 'providers', { kind: 'github', clientId: 'fairway-app', clientSecret: 'geheim', byEmail: true })
  const { codes } = await turnOn(world)
  const browser = createBrowser(world)
  const { url } = (await browser.go('POST', '/api/login/ueber/1')).body as { url: string }
  assert.equal((await browser.go('GET', provider.allow(url))).to, '/')
  const half = (await browser.go('GET', '/api/session')).body as Session
  assert.deepEqual([half.user, half.code], [null, true])
  assert.equal((await browser.go('POST', '/api/login/code', { code: codes[1] })).status, 200)
})
