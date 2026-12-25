import assert from 'node:assert/strict'
import { createHash, createPublicKey, createVerify, X509Certificate, type webcrypto } from 'node:crypto'
import { createServer, type IncomingMessage } from 'node:http'
import type { AddressInfo } from 'node:net'
import { test, type TestContext } from 'node:test'
import { AcmeError, orderCertificate, thumbprint } from '../server/acme.ts'
import { describe as describeCertificate, dueAt, type CertificateRow } from '../server/certificates.ts'
import { freshKey, integer, selfSigned } from '../server/der.ts'

const read = async (request: IncomingMessage) => {
  let text = ''
  for await (const part of request) text += String(part)
  return text
}
const decode = (text: string) => JSON.parse(Buffer.from(text, 'base64url').toString() || 'null') as Record<string, unknown>

async function office(
  t: TestContext,
  check: (token: string, domain: string) => string | null,
  problem?: { type: string; detail: string; status: number; headers?: Record<string, string> },
) {
  const calls: string[] = []
  let nonce = 0
  let account: webcrypto.JsonWebKey | null = null
  const order = { status: 'pending', domain: '' }
  const permit: { status: string; error?: object } = { status: 'pending' }
  const server = createServer(async (request, response) => {
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
    const path = request.url!
    calls.push(`${request.method} ${path}`)
    const reply = (status: number, body: unknown, headers: Record<string, string> = {}) => {
      nonce += 1
      response.writeHead(status, { 'replay-nonce': `n${nonce}`, ...headers })
      response.end(typeof body === 'string' ? body : JSON.stringify(body))
    }
    if (path === '/dir') return reply(200, { newNonce: `${base}/nonce`, newAccount: `${base}/account`, newOrder: `${base}/order` })
    if (path === '/nonce') return reply(200, '')
    const { protected: head, payload, signature } = JSON.parse(await read(request)) as Record<string, string>
    const {
      alg,
      nonce: used,
      url,
      jwk,
      kid,
    } = decode(head!) as { alg: string; nonce: string; url: string; jwk?: webcrypto.JsonWebKey; kid?: string }
    assert.equal(alg, 'ES256')
    assert.equal(url, base + path)
    assert.equal(Boolean(kid), path !== '/account')
    account = jwk ?? account
    const right = createVerify('sha256')
      .update(`${head}.${payload}`)
      .verify({ key: createPublicKey({ key: account!, format: 'jwk' }), dsaEncoding: 'ieee-p1363' }, Buffer.from(signature!, 'base64url'))
    assert.ok(right, 'Unterschrift')
    if (used !== `n${nonce}`) return reply(400, { type: 'urn:ietf:params:acme:error:badNonce' })
    if (path === '/account')
      return calls.filter((call) => call === 'POST /account').length === 1
        ? reply(400, { type: 'urn:ietf:params:acme:error:badNonce' })
        : reply(201, {}, { location: `${base}/account/1` })
    const body = decode(payload!)
    if (path === '/order' && problem) return reply(problem.status, problem, problem.headers)
    if (path === '/order') order.domain = (body as { identifiers: { value: string }[] }).identifiers[0]!.value
    if (path === '/challenge') {
      const { kty, crv, x, y } = account!
      const print = createHash('sha256').update(JSON.stringify({ crv, kty, x, y })).digest('base64url')
      const good = check('zeichen', order.domain) === `zeichen.${print}`
      permit.status = good ? 'valid' : 'invalid'
      if (!good) permit.error = { type: 'urn:ietf:params:acme:error:connection', detail: 'Timeout' }
      order.status = good ? 'ready' : 'invalid'
      return reply(200, {})
    }
    if (path === '/permit')
      return reply(200, {
        status: permit.status,
        identifier: { type: 'dns', value: order.domain },
        challenges: [
          { type: 'dns-01', url: '', token: 'x' },
          { type: 'http-01', url: `${base}/challenge`, token: 'zeichen', error: permit.error },
        ],
      })
    if (path === '/finalize') {
      assert.ok(Buffer.from((body as { csr: string }).csr, 'base64url').includes(Buffer.from(order.domain)))
      order.status = 'valid'
    }
    if (path === '/certificate') return reply(200, selfSigned([order.domain], 90).split('-----BEGIN PRIVATE')[0]!)
    return reply(
      path === '/order' ? 201 : 200,
      { status: order.status, authorizations: [`${base}/permit`], finalize: `${base}/finalize`, certificate: `${base}/certificate` },
      { location: `${base}/order/1` },
    )
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  return { directory: `http://127.0.0.1:${(server.address() as AddressInfo).port}/dir`, calls }
}

const NOW = { pause: () => Promise.resolve() }

test('ein Zertifikat kommt mit Prüfung über Port 80, auch wenn eine Nonce abläuft', async (t) => {
  const live = new Map<string, string>()
  const { directory, calls } = await office(t, (token) => live.get(token) ?? null)
  const account = freshKey()
  const seen: string[] = []
  const { chain, key } = await orderCertificate({
    directory,
    email: 'emi@example.com',
    account,
    domains: ['emi.example.com'],
    publish: async (token, answer) => {
      assert.equal(answer, `${token}.${thumbprint(account)}`)
      seen.push(token)
      live.set(token, answer)
    },
    retract: async (token) => live.delete(token),
    ...NOW,
  })
  assert.equal(new X509Certificate(chain).checkHost('emi.example.com'), 'emi.example.com')
  assert.match(key, /BEGIN PRIVATE KEY/)
  assert.deepEqual(seen, ['zeichen'])
  assert.equal(live.size, 0)
  assert.equal(calls.filter((call) => call === 'POST /account').length, 2)
})

test('scheitert die Prüfung, steht der Grund auf Deutsch da und die Antwort verschwindet wieder', async (t) => {
  const { directory } = await office(t, () => null)
  const gone: string[] = []
  await assert.rejects(
    orderCertificate({
      directory,
      email: '',
      account: freshKey(),
      domains: ['mia.example.com'],
      publish: async () => undefined,
      retract: async (token) => gone.push(token),
      ...NOW,
    }),
    { message: 'Let’s Encrypt erreicht mia.example.com nicht auf Port 80' },
  )
  assert.deepEqual(gone, ['zeichen'])
})

test('eine Obergrenze nennt, wie lange zu warten ist', async (t) => {
  const { directory } = await office(t, () => null, {
    type: 'urn:ietf:params:acme:error:rateLimited',
    detail: 'too many',
    status: 429,
    headers: { 'retry-after': '3600' },
  })
  await assert.rejects(
    orderCertificate({
      directory,
      email: '',
      account: freshKey(),
      domains: ['mia.example.com'],
      publish: async () => undefined,
      retract: async () => undefined,
      ...NOW,
    }),
    (error: AcmeError) => error.kind === 'rateLimited' && error.retryAfter === 3600,
  )
})

test('erneuert wird, sobald ein Drittel der Laufzeit übrig ist', () => {
  const day = 24 * 60 * 60 * 1000
  assert.equal(dueAt({ starts_at: 0, expires_at: 90 * day }), 60 * day)
  assert.equal(dueAt({ starts_at: 0, expires_at: 6 * day }), 4 * day)
  const row = { kind: 'auto', chain: 'x', expires_at: 90 * day, error: null } as CertificateRow
  assert.equal(describeCertificate(row, 80 * day).tone, 'ok')
  assert.equal(describeCertificate({ ...row, error: 'Grund' }, 80 * day).title, 'Erneuerung klappt nicht')
  assert.equal(describeCertificate(row, 91 * day).title, 'Abgelaufen')
  assert.equal(describeCertificate({ ...row, kind: 'own' }, 75 * day).title, 'Läuft bald ab')
})

test('Zahlen stehen in Zertifikaten ohne überflüssige Nullen', () => {
  const written = (...bytes: number[]) => [...integer(Buffer.from(bytes))]
  assert.deepEqual(written(0, 0, 5), [2, 1, 5])
  assert.deepEqual(written(0, 200), [2, 2, 0, 200])
  assert.deepEqual(written(200, 1), [2, 3, 0, 200, 1])
  assert.deepEqual(written(0), [2, 1, 0])
})
