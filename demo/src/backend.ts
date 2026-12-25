import { fill, order } from '../../server/demo/world.ts'
import { createFairway } from '../../server/fairway.ts'
import { createNames } from '../../server/names.ts'
import { setCookie } from './shims/cookie.ts'
import { loadSqlite } from './shims/sqlite.ts'

declare const __VERSION__: string

const PULSE = 5000
const PULSES = 60
const later = (ms: number) => new Promise((done) => setTimeout(done, ms))

async function remember(look: () => Promise<unknown>) {
  const { now } = Date
  const end = now()
  try {
    for (let left = PULSES; left > 0; left--) {
      Date.now = () => end - (left - 1) * PULSE
      await look()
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
    order,
    names: createNames((name) => Promise.resolve(name.includes('unbekannt') ? [] : [{ address: '192.0.2.10', family: 4 }])),
  })
  await fill(fairway)
  await fairway.start()
  await fairway.control.certificates.care()
  await remember(() => fairway.look(true).then(() => fairway.shield.look()))

  const { token } = fairway.auth.open({ id: 1, name: '', email: '', role: 'admin', createdAt: 0, lastSeen: null })
  setCookie(null, '', token)

  const far = globalThis.fetch
  globalThis.fetch = async (input, init) => {
    const request = new Request(input instanceof URL ? input.href : input, init)
    const { origin, pathname } = new URL(request.url)
    if (origin !== location.origin || !pathname.startsWith('/api/')) return far(request)
    await later(30 + Math.random() * 60)
    return fairway.app.fetch(request)
  }
}
