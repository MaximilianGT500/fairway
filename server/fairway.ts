import { resolve } from 'node:path'
import { createAuth } from './auth.ts'
import { createApp } from './app.ts'
import type { CertificateWorld } from './certificates.ts'
import { createClouds } from './cloud.ts'
import { createControl } from './control.ts'
import { createMeasures } from './measure.ts'
import { createPasskeys } from './login/passkeys.ts'
import { createProviders, type Endpoints } from './login/providers.ts'
import { createSecond } from './login/second.ts'
import { createLive } from './live.ts'
import { createMachine, realSource, type MachineSource } from './machine.ts'
import { metricsText } from './metrics.ts'
import type { Names } from './names.ts'
import { Engine, hasIpv6, hotMemory } from './proxy/engine.ts'
import { sameShape, type Plan } from './proxy/plan.ts'
import { parseInfo } from './proxy/socket.ts'
import { createSampler, PULSE } from './sampler.ts'
import { createShield, type Lookups } from './shield/watch.ts'
import { openStore } from './store.ts'
import { createViews } from './views.ts'

export interface Options {
  data: string
  webRoot: string
  version: string
  program: string
  httpPort: number
  httpsPort: number
  port: number
  directory?: string | undefined
  quiet?: boolean
  names?: Names
  source?: MachineSource
  endpoints?: Endpoints
  order?: CertificateWorld['order']
  measuring?: { program?: string; seconds?: number }
  lookups?: Lookups
  fetchClouds?: typeof fetch
  demo?: boolean
}

const MINUTE = 60 * 1000

export async function createFairway(options: Options) {
  const {
    data,
    webRoot,
    version,
    program,
    httpPort,
    httpsPort,
    port,
    directory,
    quiet = false,
    names,
    source,
    endpoints,
    order,
    measuring,
    lookups,
    fetchClouds,
    demo = false,
  } = options
  const store = openStore(data === ':memory:' ? data : resolve(data, 'fairway.db'))
  const engine = new Engine({ folder: resolve(data, 'haproxy'), program, quiet })
  const auth = createAuth(store)
  let plan: Plan | null = null
  let running = false
  let soon: NodeJS.Timeout | undefined

  const control = createControl({
    store,
    engine: {
      folder: engine.folder,
      ask: (command, timeout) => engine.ask(command, timeout),
      async apply(next) {
        if (plan && !sameShape(plan, next)) await sampler.look({ within: true }).catch(() => undefined)
        const live = await engine.apply(next)
        plan = next
        running = true
        clearTimeout(soon)
        soon = setTimeout(() => void look(), 600)
        return live
      },
    },
    around: { httpPort, httpsPort, ipv6: await hasIpv6(), hotMemory: hotMemory() },
    directory,
    ...(names ? { names } : {}),
    ...(order ? { order } : {}),
  })
  const sampler = createSampler(
    store,
    control,
    (command) => engine.ask(command),
    undefined,
    (command) => engine.askOld(command),
  )
  const machine = createMachine(store, source ?? realSource(data === ':memory:' ? '/' : resolve(data)))
  const shield = createShield({
    store,
    control,
    ask: (command) => engine.ask(command),
    dropped: sampler.dropped,
    ...(lookups ? { lookups } : {}),
  })
  const clouds = createClouds({ store, control, ask: (command) => engine.ask(command), ...(fetchClouds ? { fetch: fetchClouds } : {}) })
  const views = createViews({
    store,
    control,
    sampler,
    machine,
    facts: { version: engine.version(), library: engine.library() },
    running: () => running,
  })
  const measures = createMeasures({
    store,
    folder: engine.folder,
    httpPort,
    httpsPort,
    worker: async () => Number(parseInfo(await engine.ask('show info')).Pid),
    write: control.inLine,
    ...measuring,
  })

  const live = createLive({
    ask: (command) => (running ? engine.ask(command, 2000) : Promise.reject(new Error('HAProxy läuft nicht'))),
    machine,
    sockets: () => sampler.openSockets(),
    measuring: measures.running,
  })

  const look = async (tick = false) => {
    try {
      await sampler.look({ tick })
      running = true
    } catch {
      sampler.forget()
      running = false
      if (plan === null) await control.sync().catch(() => undefined)
    }
  }

  const timers: NodeJS.Timeout[] = []
  const every = (ms: number, work: () => Promise<unknown> | unknown) => {
    let busy = false
    timers.push(
      setInterval(async () => {
        if (busy) return
        busy = true
        try {
          await work()
        } catch (error) {
          console.error(error)
        } finally {
          busy = false
        }
      }, ms),
    )
  }

  return {
    app: createApp({
      webRoot,
      version,
      demo,
      store,
      auth,
      control,
      views,
      measures,
      shield,
      live,
      clouds,
      metrics: () =>
        metricsText({ version, running: () => running, hosts: views.hosts, certificates: control.certificates.list, sampler, machine }),
      ask: (command) => engine.ask(command),
      running: () => running,
      plan: () => plan,
      ownPorts: [httpPort, httpsPort, port],
      login: { passkeys: createPasskeys(store), second: createSecond(store), providers: createProviders(store, { endpoints }) },
    }),
    auth,
    control,
    engine,
    store,
    shield,
    clouds,
    look,
    live,
    machine,
    async start() {
      await control.sync()
      await look()
      await control.inLine(control.certificates.hurryAll)
      void control.certificates.care()
      every(PULSE, () => look(true))
      every(1000, live.look)
      every(PULSE, () => control.inLine(() => machine.book(PULSE / 1000)))
      every(PULSE, () => (running ? shield.look().catch(() => undefined) : undefined))
      every(10_000, control.refreshNames)
      every(MINUTE, control.certificates.care)
      if (!demo) {
        void clouds.care()
        every(10 * MINUTE, () => clouds.care())
      }
      every(60 * MINUTE, () => control.inLine(machine.tidy))
      every(60 * MINUTE, sampler.tidy)
      every(60 * MINUTE, shield.tidy)
    },
    async stop({ proxy = true } = {}) {
      clearTimeout(soon)
      for (const timer of timers) clearInterval(timer)
      control.certificates.rest()
      await control.inLine(() => undefined)
      if (proxy) await engine.stop()
      store.close()
    },
  }
}
