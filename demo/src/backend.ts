import { fill, order } from '../../server/demo/world.ts'
import { demoSource } from '../../server/demo/machine.ts'
import { createFairway } from '../../server/fairway.ts'
import { createNames } from '../../server/names.ts'
import { setCookie } from './shims/cookie.ts'
import { loadSqlite } from './shims/sqlite.ts'

declare const __VERSION__: string

const PULSE = 5
const PAST = 305
const SECONDS = 120
const later = (ms: number) => new Promise((done) => setTimeout(done, ms))

async function remember({ look, live, shield }: Awaited<ReturnType<typeof createFairway>>) {
  const { now } = Date
  const end = now()
  try {
    for (let ago = PAST - 1; ago >= 0; ago--) {
      Date.now = () => end - ago * 1000
      if (ago < SECONDS) await live.look()
      if (ago % PULSE === 0) await look(true).then(shield.look)
    }
  } finally {
    Date.now = now
  }
}

export async function open() {
  await loadSqlite()
  const fairway = await createFairway({
    data: ':memory:',
    webRoot: '',
    version: __VERSION__,
    program: 'haproxy',
    httpPort: 80,
    httpsPort: 443,
    port: 8098,
    quiet: true,
    demo: true,
    source: demoSource(),
    order,
    names: createNames((name) => Promise.resolve(name.includes('unbekannt') ? [] : [{ address: '192.0.2.10', family: 4 }])),
  })
  await fill(fairway)
  await fairway.start()
  await fairway.control.certificates.care()
  await remember(fairway)

  const { token } = fairway.auth.open({ id: 1 }, { way: 'Passkey', agent: navigator.userAgent, address: '203.0.113.24' })
  setCookie(null, 'fairway', token)

  const far = globalThis.fetch
  globalThis.fetch = async (input, init) => {
    const request = new Request(input instanceof URL ? input.href : input, init)
    const { origin, pathname } = new URL(request.url)
    if (origin !== location.origin || !pathname.startsWith('/api/')) return far(request)
    await later(30 + Math.random() * 60)
    return fairway.app.fetch(request)
  }
}
