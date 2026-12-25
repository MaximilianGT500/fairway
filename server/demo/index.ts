import { mkdtempSync, rmSync } from 'node:fs'
import { createServer, get, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DEMO_LOGIN } from '../../shared/demo.ts'
import { createFairway, type Options } from '../fairway.ts'
import { createNames } from '../names.ts'
import { demoSource } from './machine.ts'
import { AGENT, fill, GUESTS, HOSTS, order, PATHS, SERVICES, wave } from './world.ts'

const start = ({ port, delay, trouble }: (typeof SERVICES)[string]) =>
  new Promise<Server>((done) => {
    const server = createServer((request, response) => {
      const status = /gibt-es-nicht|wp-login/.test(request.url ?? '') ? 404 : Math.random() < trouble ? 500 : 200
      setTimeout(
        () => {
          response.writeHead(status, { 'content-type': 'text/html; charset=utf-8' })
          response.end(`<!doctype html><title>Beispiel</title><p>Antwort ${status}</p>`.padEnd(200 + Math.random() * 9000))
        },
        delay * (0.6 + Math.random()),
      )
    })
    server.listen(port, '127.0.0.1', () => done(server))
  })

const pick = <T>(values: T[]) => values[Math.floor(Math.random() * values.length)]!

export async function openDemo({
  pace = 90,
  ...options
}: Omit<Options, 'data' | 'names' | 'order' | 'lookups' | 'demo'> & { pace?: number }) {
  const data = mkdtempSync(join(tmpdir(), 'fairway-demo-'))
  const servers = await Promise.all(Object.values(SERVICES).map(start))
  const fairway = await createFairway({
    ...options,
    data,
    order,
    demo: true,
    source: demoSource(),
    names: createNames((name) =>
      name in SERVICES ? Promise.resolve([{ address: '127.0.0.1', family: 4 }]) : Promise.reject(new Error(`${name} fehlt`)),
    ),
  })
  await fill(fairway)
  await fairway.start()

  const ask = (domain: string, path: string, agent: string) => {
    const login =
      domain === 'wolke.example.com' && Math.random() > 0.1
        ? { authorization: `Basic ${Buffer.from(`mia:${DEMO_LOGIN.password}`).toString('base64')}` }
        : {}
    const headers = { host: domain, 'user-agent': agent, accept: 'text/html,*/*', 'accept-language': 'de', ...login }
    get({ host: '127.0.0.1', port: options.httpPort, path, headers }, (response) => response.resume()).on('error', () => undefined)
  }
  const busy = [
    ...HOSTS.flatMap(({ input, load }) => Array.from({ length: Math.ceil(load / 850) }, () => input.domains[0]!)),
    'alt.example.com',
    'unbekannt.example.net',
  ]
  const traffic = setInterval(() => {
    if (Math.random() > wave(Date.now() / 1000)) return
    if (Math.random() < 0.06) {
      const [agent, path] = pick(GUESTS)
      ask('shop.example.com', path, agent)
    } else ask(pick(busy), pick(PATHS), AGENT)
  }, pace)

  return {
    ...fairway,
    async stop() {
      clearInterval(traffic)
      for (const server of servers) server.close()
      await fairway.stop()
      rmSync(data, { recursive: true, force: true })
    },
  }
}
