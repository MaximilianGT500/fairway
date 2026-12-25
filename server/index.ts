import { resolve } from 'node:path'
import { serve } from '@hono/node-server'
import { z } from 'zod'
import manifest from '../package.json' with { type: 'json' }
import { DEMO_LOGIN } from '../shared/demo.ts'
import { openDemo } from './demo/index.ts'
import { createFairway } from './fairway.ts'

const port = z.coerce.number().int().min(1).max(65535)
const config = z
  .object({
    HOST: z.string().default('127.0.0.1'),
    PORT: port.default(8098),
    HTTP_PORT: port.default(8000),
    HTTPS_PORT: port.default(8443),
    DATA_DIR: z.string().default('data'),
    HAPROXY_BIN: z.string().default('haproxy'),
    ACME_DIRECTORY: z.url().optional(),
  })
  .parse(Object.fromEntries(Object.entries(process.env).filter(([, value]) => value !== '')))

const demo = process.argv.includes('--demo')
const options = {
  webRoot: resolve(import.meta.dirname, '../dist'),
  version: manifest.version,
  program: config.HAPROXY_BIN,
  httpPort: config.HTTP_PORT,
  httpsPort: config.HTTPS_PORT,
  port: config.PORT,
}
const fairway = demo
  ? await openDemo(options)
  : await createFairway({ ...options, data: resolve(config.DATA_DIR), directory: config.ACME_DIRECTORY })

const server = serve({ fetch: fairway.app.fetch, port: config.PORT, hostname: config.HOST }, ({ port: open }) => {
  console.log(`Fairway ${manifest.version} läuft auf Port ${open}`)
  if (demo) console.log(`Das ist eine Demo mit Beispieldaten. Melde dich an mit ${DEMO_LOGIN.email} und ${DEMO_LOGIN.password}`)
  else if (fairway.auth.fresh()) console.log(`Zum Einrichten brauchst du diesen Code: ${fairway.auth.setupCode()}`)
})

if (!demo)
  await fairway.start().then(
    () => console.log(`HAProxy nimmt Anfragen auf den Ports ${config.HTTP_PORT} und ${config.HTTPS_PORT} an`),
    (error: Error) => console.error(error.message),
  )

let stopping = false
const stop = async () => {
  if (stopping) return
  stopping = true
  server.close()
  if ('closeAllConnections' in server) server.closeAllConnections()
  await fairway.stop({ proxy: process.env.KEEP_PROXY !== '1' })
  process.exit(0)
}
process.on('SIGTERM', () => void stop())
process.on('SIGINT', () => void stop())
