import { mkdtempSync, rmSync } from 'node:fs'
import { createServer as createHttp, request, type IncomingHttpHeaders, type Server } from 'node:http'
import { createServer as createTcp, type AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { TestContext } from 'node:test'
import type { CertificateWorld } from '../server/certificates.ts'
import { createFairway } from '../server/fairway.ts'
import { proxyVersion, recentEnough } from '../server/proxy/engine.ts'
import type { Endpoints } from '../server/login/providers.ts'
import { createNames } from '../server/names.ts'
import type { Lookups } from '../server/shield/watch.ts'
import { OPEN, type HostInput } from '../shared/types.ts'

export const PROGRAM = process.env.HAPROXY_BIN ?? 'haproxy'
export const NEEDS_PROXY = recentEnough(proxyVersion(PROGRAM)) ? {} : { skip: 'HAProxy 3.4 oder neuer fehlt auf diesem Rechner' }

export const freePort = () =>
  new Promise<number>((resolve) => {
    const server = createTcp().listen(0, '127.0.0.1', () => {
      const { port } = server.address() as AddressInfo
      server.close(() => resolve(port))
    })
  })

export function service(
  answer: (path: string, headers: IncomingHttpHeaders) => string | { status: number; body: string; headers?: Record<string, string> },
) {
  return new Promise<{ port: number; server: Server; calls: () => number }>((resolve) => {
    let calls = 0
    const server = createHttp((incoming, outgoing) => {
      calls += 1
      const reply = answer(incoming.url ?? '/', incoming.headers)
      const { status, body, headers = {} } = typeof reply === 'string' ? { status: 200, body: reply } : reply
      outgoing.writeHead(status, headers)
      outgoing.end(body)
    }).listen(0, '127.0.0.1', () => resolve({ port: (server.address() as AddressInfo).port, server, calls: () => calls }))
  })
}

export const proxyHost = (domains: string[], port: number, more: Partial<HostInput> = {}): HostInput => ({
  ...OPEN,
  kind: 'proxy',
  domains,
  target: { scheme: 'http', host: '127.0.0.1', port, verify: false },
  paths: [],
  redirect: null,
  https: 'off',
  forceHttps: false,
  hsts: 'off',
  blockAttacks: false,
  cache: false,
  accessId: null,
  enabled: true,
  ...more,
})

export async function openWorld(
  t: TestContext,
  options: {
    start?: boolean
    order?: CertificateWorld['order']
    known?: Record<string, string>
    contained?: boolean
    lookups?: Lookups
    endpoints?: Endpoints
    clouds?: string[]
    fetchClouds?: typeof fetch
  } = {},
) {
  const { start = true, order, known = {}, contained = false, lookups, endpoints, clouds, fetchClouds } = options
  const data = mkdtempSync(join(tmpdir(), 'fw-'))
  const [httpPort, httpsPort, port] = await Promise.all([freePort(), freePort(), freePort()])
  const fairway = await createFairway({
    data,
    webRoot: 'gibt-es-nicht',
    version: '0.0.0',
    program: PROGRAM,
    httpPort,
    httpsPort,
    port,
    quiet: true,
    names: createNames(
      (name) => (known[name] ? Promise.resolve([{ address: known[name], family: 4 }]) : Promise.reject(new Error(`${name} ist unbekannt`))),
      contained,
    ),
    ...(order ? { order } : {}),
    ...(lookups ? { lookups } : {}),
    ...(endpoints ? { endpoints } : {}),
    fetchClouds: fetchClouds ?? (() => Promise.reject(new Error('Kein Netz im Test'))),
  })
  if (clouds) fairway.store.keep('clouds', JSON.stringify({ at: Date.now(), networks: clouds }))
  t.after(async () => {
    await fairway.stop()
    rmSync(data, { recursive: true, force: true })
  })
  if (start) await fairway.start()

  const jar = new Map<string, string>()
  const ask = async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
    const response = await fairway.app.request(`/api/${path}`, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(jar.size > 0 ? { cookie: [...jar].map(([name, value]) => `${name}=${value}`).join('; ') } : {}),
        ...headers,
      },
      ...(body === undefined
        ? {}
        : { body: typeof body === 'string' ? body : Buffer.isBuffer(body) ? new Uint8Array(body) : JSON.stringify(body) }),
    })
    for (const line of response.headers.getSetCookie()) {
      const [, name = '', value = ''] = /^([^=]+)=([^;]*)/.exec(line) ?? []
      if (/max-age=0/i.test(line)) jar.delete(name)
      else jar.set(name, value)
    }
    return { status: response.status, body: (await response.json()) as never }
  }
  const setUp = () =>
    ask('POST', 'setup', { code: fairway.auth.setupCode(), name: 'Emi', email: 'emi@example.com', password: 'lang-genug-1' })
  const visit = (host: string, path = '/', headers: Record<string, string> = {}, method = 'GET') =>
    new Promise<{ status: number; headers: IncomingHttpHeaders; body: string }>((resolve, reject) => {
      const outgoing = request(
        { host: '127.0.0.1', port: httpPort, path, method, headers: { host, ...headers }, agent: false },
        (incoming) => {
          let text = ''
          incoming.setEncoding('utf8').on('data', (part) => (text += part))
          incoming.on('end', () => resolve({ status: incoming.statusCode!, headers: incoming.headers, body: text }))
        },
      )
      outgoing.on('error', reject)
      outgoing.end()
    })
  return { fairway, ask, setUp, visit, httpPort, httpsPort, port, data, signOut: () => jar.clear() }
}
