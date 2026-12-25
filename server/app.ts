import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { serveStatic } from '@hono/node-server/serve-static'
import { Hono, type Context } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { compress } from 'hono/compress'
import { deleteCookie, getCookie } from 'hono/cookie'
import { HTTPException } from 'hono/http-exception'
import { secureHeaders } from 'hono/secure-headers'
import { stream } from 'hono/streaming'
import { ZodError } from 'zod'
import { OPEN, type HostInput, type HostTemplate, type Span } from '../shared/types.ts'
import { checkPassword, hashPassword, loginHash, toUser, type Auth } from './auth.ts'
import type { Clouds } from './cloud.ts'
import type { Control } from './control.ts'
import type { LiveWatch } from './live.ts'
import { keyHash, mayRead, METRICS_KEY } from './metrics.ts'
import { callerOf, COOKIE, createLogin, type LoginWorld, type Variables } from './login/routes.ts'
import { ImportError } from './import/found.ts'
import { createImports } from './import/index.ts'
import { addImportRoutes, UPLOAD_PATH } from './import/routes.ts'
import { MeasureError, type Measures } from './measure.ts'
import { ProxyError } from './proxy/engine.ts'
import { requestId } from './proxy/pages.ts'
import { configText, type Plan } from './proxy/plan.ts'
import { field, gone, Refusal } from './refusal.ts'
import { parseRequests } from './requests.ts'
import {
  accessInput,
  certificateInput,
  hostInput,
  measureInput,
  passwordInput,
  settingsInput,
  setupInput,
  streamInput,
  templateInput,
  userChange,
  userInput,
} from './rules.ts'
import { addShieldRoutes, PREVIEW_PATH } from './shield/routes.ts'
import type { Shield } from './shield/watch.ts'
import type { Store } from './store.ts'
import type { Views } from './views.ts'

export interface World {
  webRoot: string
  version: string
  demo: boolean
  store: Store
  auth: Auth
  control: Control
  views: Views
  measures: Measures
  shield: Shield
  live: LiveWatch
  clouds: Pick<Clouds, 'notes'>
  metrics: () => string
  ask: (command: string) => Promise<string>
  running: () => boolean
  plan: () => Plan | null
  ownPorts: number[]
  login: Pick<LoginWorld, 'passkeys' | 'second' | 'providers'>
}

export function createApp(world: World) {
  const { store, auth, control, views, measures } = world
  const { certificates, inLine } = control
  const app = new Hono()
  app.use(async (c, next) => {
    await next()
    c.header('x-powered-by', 'Fairway')
  })
  const api = new Hono<{ Variables: Variables }>()

  const guarded = secureHeaders({
    strictTransportSecurity: false,
    contentSecurityPolicy: {
      defaultSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      imgSrc: ["'self'", 'data:'],
      objectSrc: ["'none'"],
      frameAncestors: ["'none'"],
    },
  })
  app.use((c, next) => (c.req.path.startsWith(PREVIEW_PATH) ? next() : guarded(c, next)))
  app.onError((error, c) => {
    if (error instanceof ZodError) {
      const fields = Object.fromEntries(error.issues.toReversed().map((issue) => [issue.path.join('.'), issue.message]))
      return c.json({ error: error.issues[0]?.message ?? 'Die Eingabe stimmt nicht', fields }, 400)
    }
    if (error instanceof Refusal) return c.json({ error: error.message, fields: error.fields }, error.status)
    if (error instanceof ProxyError) return c.json({ error: error.message }, 409)
    if (error instanceof ImportError)
      return c.json({ error: error.message, fields: error.field ? { [error.field]: error.message } : {} }, 400)
    if (error instanceof MeasureError) return c.json({ error: error.message }, 409)
    if (error instanceof SyntaxError) return c.json({ error: 'Die Anfrage war nicht lesbar' }, 400)
    if (error instanceof HTTPException)
      return c.json({ error: error.status === 413 ? 'Das ist zu viel auf einmal' : 'Die Anfrage war nicht lesbar' }, error.status)
    console.error(error)
    return c.json({ error: 'Auf dem Server ist etwas schiefgegangen' }, 500)
  })
  app.get('/healthz', (c) => c.json({ ok: world.running() }, world.running() ? 200 : 503))

  app.get('/metrics', (c) => {
    if (!store.known(METRICS_KEY)) return c.text('Die Messwerte sind ausgeschaltet\n', 404)
    if (!mayRead(c.req.header('authorization'), store.known(METRICS_KEY)))
      return c.text('Der Schlüssel fehlt oder stimmt nicht\n', 401, { 'www-authenticate': 'Bearer' })
    return c.text(world.metrics(), 200, { 'content-type': 'text/plain; version=0.0.4; charset=utf-8', 'cache-control': 'no-store' })
  })

  const login = createLogin({ ...world.login, store, auth, inLine, version: world.version, demo: world.demo })
  const { guard, sessionOf } = login

  const small = bodyLimit({ maxSize: 512 * 1024 })
  api.use((c, next) => (c.req.path === UPLOAD_PATH ? next() : small(c, next)))
  api.use(async (c, next) => {
    const origin = c.req.header('sec-fetch-site')
    if (c.req.method !== 'GET' && origin !== undefined && origin !== 'same-origin' && origin !== 'none')
      throw new Refusal(403, 'Diese Anfrage kam von einer fremden Seite')
    c.header('cache-control', 'no-store')
    await next()
  })

  const roads = login.openRoutes(api)
  api.post('/setup', async (c) => {
    const { code, name, email, password } = setupInput.parse(await c.req.json())
    if (!auth.fresh()) throw new Refusal(409, 'Fairway ist schon eingerichtet. Melde dich an')
    const keys = [`setup ${callerOf(c)}`]
    guard(keys)
    if (code.replace(/[\s-]/g, '').toUpperCase() !== auth.setupCode()) {
      auth.missed(keys)
      throw field('code', 'Der Code stimmt nicht. Er steht im Protokoll von Fairway')
    }
    const hash = await hashPassword(password)
    const user = await inLine(() => {
      if (!auth.fresh()) throw new Refusal(409, 'Fairway ist schon eingerichtet. Melde dich an')
      const { id } = store.run(
        "insert into users (name, email, password, role, created_at) values (?, ?, ?, 'admin', ?)",
        name,
        email,
        hash,
        Date.now(),
      )
      if (!store.settings().email) store.saveSettings({ ...store.settings(), email })
      store.run("delete from settings where name = 'setupCode'")
      store.note(name, 'Fairway eingerichtet', name)
      return toUser(store.one('select * from users where id = ?', id)!)
    })
    await login.open(c, user, 'Einrichtung')
    return c.json(sessionOf(user))
  })
  api.post('/logout', async (c) => {
    await inLine(() => auth.close(getCookie(c, COOKIE)))
    deleteCookie(c, COOKIE, { path: '/' })
    return c.json({ ok: true })
  })

  api.use(async (c, next) => {
    const user = auth.fromShell(c.req.header('authorization')) ?? auth.read(getCookie(c, COOKIE))
    if (!user) throw new Refusal(401, 'Melde dich an')
    c.set('user', user)
    await next()
  })
  login.ownRoutes(api, roads)
  api.put('/password', async (c) => {
    const { current, next } = passwordInput.parse(await c.req.json())
    const { id, name } = c.get('user')
    const keys = [`passwort ${id}`]
    guard(keys)
    const row = store.one<{ password: string }>('select password from users where id = ?', id)
    if (!row) throw gone('Diesen Zugang')
    if (!(await checkPassword(current, row.password))) {
      auth.missed(keys)
      throw field('current', 'Das ist nicht dein aktuelles Passwort')
    }
    auth.passed(keys)
    const hash = await hashPassword(next)
    await inLine(() => {
      store.run('update users set password = ? where id = ?', hash, id)
      auth.closeAll(id, getCookie(c, COOKIE))
      store.note(name, 'Passwort geändert', name)
    })
    return c.json({ ok: true })
  })
  api.use(async (c, next) => {
    if (c.req.method !== 'GET' && c.get('user').role !== 'admin') throw new Refusal(403, 'Mit deinem Zugang kannst du nur ansehen')
    await next()
  })

  const span = (c: Context) => (['hour', 'day', 'week'].includes(c.req.query('span') ?? '') ? (c.req.query('span') as Span) : 'day')
  const idOf = (c: Context) => Number(c.req.param('id')) || 0

  api.get('/overview', async (c) => c.json(views.overview(span(c), await world.clouds.notes())))
  api.get('/machine', (c) => c.json(views.machine(span(c))))
  api.get('/live', (c) => {
    const token = getCookie(c, COOKIE)
    c.header('content-type', 'application/x-ndjson; charset=utf-8')
    c.header('x-accel-buffering', 'no')
    return stream(c, async (out) => {
      const waiting: string[] = world.live.points().map((point) => JSON.stringify(point))
      let wake = () => undefined as void
      let open = true
      const leave = world.live.watch((point) => {
        waiting.push(JSON.stringify(point))
        if (waiting.length > 600) open = false
        wake()
      })
      out.onAbort(() => {
        open = false
        wake()
      })
      try {
        for (let round = 1; open; round += 1) {
          if (waiting.length > 0) await out.write(`${waiting.splice(0).join('\n')}\n`)
          if (round % 15 === 0 && !auth.read(token)) return
          if (waiting.length === 0) await new Promise<void>((done) => (wake = done))
        }
      } finally {
        leave()
      }
    })
  })
  const adminOnly = (c: Context<{ Variables: Variables }>) => {
    if (c.get('user').role !== 'admin') throw new Refusal(403, 'Mit deinem Zugang kannst du das nicht ansehen')
  }
  api.get('/metrics-key', (c) => {
    adminOnly(c)
    return c.json({ on: store.known(METRICS_KEY) !== null })
  })
  api.post('/metrics-key', async (c) => {
    const key = randomBytes(32).toString('base64url')
    await inLine(() => {
      store.keep(METRICS_KEY, keyHash(key))
      store.note(c.get('user').name, 'Messwerte freigegeben', 'Prometheus')
    })
    return c.json({ key })
  })
  api.delete('/metrics-key', async (c) => {
    await inLine(() => {
      store.keep(METRICS_KEY, null)
      store.note(c.get('user').name, 'Messwerte gesperrt', 'Prometheus')
    })
    return c.json({ ok: true })
  })
  api.get('/performance', (c) => c.json(views.performance()))
  api.get('/measures', (c) => c.json(measures.list()))
  api.post('/measures', async (c) => c.json(await measures.run(measureInput.parse(await c.req.json()).kind), 201))
  api.get('/events', (c) => c.json(views.events(c.req.query('q') ?? '')))
  api.get('/requests', async (c) => {
    const quiet = store.settings().log === 'off'
    const wanted = (c.req.query('q') ?? '').toLowerCase()
    const status = Number(c.req.query('status')) || 0
    const names = new Map(control.hosts().map(({ id, domains }) => [id, domains[0]!]))
    const lines = parseRequests(await world.ask('show events requests'))
      .map((line) => ({ ...line, host: line.host || (names.get(line.hostId ?? 0) ?? '') }))
      .filter(
        (line) =>
          line.host !== store.probeName &&
          (!quiet || line.hostId !== null) &&
          (!status || Math.floor(line.status / 100) === status) &&
          `${line.host}${line.path} ${line.client} ${requestId(line.at)}`.toLowerCase().includes(wanted),
      )
    return c.json(lines.slice(0, 150))
  })
  api.get('/config', (c) => {
    adminOnly(c)
    const plan = world.plan()
    return c.json({ text: plan ? configText(plan).replaceAll(store.loginKey, '********').replaceAll(store.passKey, '********') : '' })
  })

  const checkHost = (input: HostInput, id = 0) => {
    for (const [index, name] of input.domains.entries()) {
      const owner = store.one<{ host_id: number }>('select host_id from domains where name = ?', name)
      if (owner && owner.host_id !== id) throw field(`domains.${index}`, `${name} gehört schon zu einem anderen Host`)
    }
    if (input.accessId !== null && !store.one('select 1 from access where id = ?', input.accessId))
      throw field('accessId', 'Diese Zugriffsliste gibt es nicht mehr')
    const missing = input.https === 'own' ? certificates.covers(input) : []
    if (missing.length > 0) throw field('https', `Kein hochgeladenes Zertifikat passt zu ${missing.join(', ')}. Lade zuerst eins hoch`)
  }
  api.get('/hosts', (c) => {
    const wanted = (c.req.query('q') ?? '').trim().toLowerCase()
    const status = c.req.query('status') ?? ''
    const kind = c.req.query('view') ?? ''
    return c.json(
      views
        .hosts()
        .filter(
          (host) =>
            (!status || host.state.tone === status) &&
            (!kind || host.kind === kind) &&
            [...host.domains, host.target ? `${host.target.host}:${host.target.port}` : '', host.redirect?.url ?? ''].some((text) =>
              text.toLowerCase().includes(wanted),
            ),
        ),
    )
  })
  api.get('/hosts/:id', (c) => {
    const host = control.host(idOf(c))
    if (!host) throw gone('Diesen Host')
    return c.json({ ...views.view(host), buckets: views.buckets(span(c), host.id) })
  })
  const putHost = async (c: Context<{ Variables: Variables }>, id?: number) => {
    const input = hostInput.parse(await c.req.json())
    const before = id === undefined ? null : control.host(id)
    if (id !== undefined && !before) throw gone('Diesen Host')
    checkHost(input, id)
    const { item, live } = await control.change(() => {
      const saved = control.saveHost(input, id)
      store.note(c.get('user').name, before ? 'Host geändert' : 'Host angelegt', input.domains[0]!)
      return saved
    })
    void certificates.care()
    return c.json({ item: views.view(control.host(item)!), live }, before ? 200 : 201)
  }
  api.post('/hosts', (c) => putHost(c))
  api.put('/hosts/:id', (c) => putHost(c, idOf(c)))
  api.post('/hosts/:id/switch', async (c) => {
    const host = control.host(idOf(c))
    if (!host) throw gone('Diesen Host')
    const { id, createdAt: _created, changedAt: _changed, ...input } = host
    const { live } = await control.change(() => {
      control.saveHost({ ...input, enabled: !host.enabled }, id)
      store.note(c.get('user').name, host.enabled ? 'Host ausgeschaltet' : 'Host eingeschaltet', host.domains[0]!)
    })
    void certificates.care()
    return c.json({ item: views.view(control.host(id)!), live })
  })
  api.delete('/hosts/:id', async (c) => {
    const host = control.host(idOf(c))
    if (!host) throw gone('Diesen Host')
    const { live } = await control.change(() => {
      store.run('delete from hosts where id = ?', host.id)
      store.run('delete from traffic where host_id = ?', host.id)
      store.run('delete from refusals where host_id = ?', host.id)
      store.note(c.get('user').name, 'Host gelöscht', host.domains[0]!)
    })
    void certificates.care()
    return c.json({ item: null, live })
  })

  const templates = () =>
    store
      .all<{ id: number; name: string; data: string; created_at: number }>('select * from templates order by name collate nocase')
      .map(({ id, name, data, created_at }) => ({
        id,
        name,
        data: { ...OPEN, ...JSON.parse(data) } as HostTemplate['data'],
        createdAt: created_at,
      }))
  api.get('/templates', (c) => c.json(templates()))
  api.post('/templates', async (c) => {
    const { name, hostId } = templateInput.parse(await c.req.json())
    const host = control.host(hostId)
    if (!host) throw gone('Diesen Host')
    const { id: _id, domains: _domains, enabled: _enabled, createdAt: _created, changedAt: _changed, ...data } = host
    const saved = await inLine(() => {
      if (store.one('select 1 from templates where name = ?', name)) throw field('name', 'Eine Vorlage mit diesem Namen gibt es schon')
      const { id } = store.run('insert into templates (name, data, created_at) values (?, ?, ?)', name, JSON.stringify(data), Date.now())
      store.note(c.get('user').name, 'Vorlage angelegt', name)
      return id
    })
    return c.json(
      templates().find(({ id }) => id === saved),
      201,
    )
  })
  api.delete('/templates/:id', async (c) => {
    const template = templates().find(({ id }) => id === idOf(c))
    if (!template) throw gone('Diese Vorlage')
    await inLine(() => {
      store.run('delete from templates where id = ?', template.id)
      store.note(c.get('user').name, 'Vorlage gelöscht', template.name)
    })
    return c.json({ ok: true })
  })

  api.get('/streams', (c) => c.json(views.streams()))
  const putStream = async (c: Context<{ Variables: Variables }>, id?: number) => {
    const input = streamInput.parse(await c.req.json())
    if (id !== undefined && !store.one('select 1 from streams where id = ?', id)) throw gone('Diesen Stream')
    if (world.ownPorts.includes(input.port)) throw field('port', `Port ${input.port} nutzt Fairway schon selbst`)
    if (store.one('select 1 from streams where port = ? and id <> ?', input.port, id ?? 0))
      throw field('port', `Port ${input.port} gehört schon zu einem anderen Stream`)
    const values = [input.name, input.port, input.host, input.targetPort, input.enabled ? 1 : 0] as const
    const { item, live } = await control.change(() => {
      const saved =
        id ??
        store.run(
          'insert into streams (name, port, host, target_port, enabled, created_at) values (?, ?, ?, ?, ?, ?)',
          ...values,
          Date.now(),
        ).id
      if (id !== undefined)
        store.run('update streams set name = ?, port = ?, host = ?, target_port = ?, enabled = ? where id = ?', ...values, id)
      store.note(c.get('user').name, id === undefined ? 'Stream angelegt' : 'Stream geändert', input.name)
      return saved
    })
    return c.json({ item: views.streams().find((stream) => stream.id === item), live }, id === undefined ? 201 : 200)
  }
  api.post('/streams', (c) => putStream(c))
  api.put('/streams/:id', (c) => putStream(c, idOf(c)))
  api.delete('/streams/:id', async (c) => {
    const stream = store.one<{ id: number; name: string }>('select id, name from streams where id = ?', idOf(c))
    if (!stream) throw gone('Diesen Stream')
    const { live } = await control.change(() => {
      store.run('delete from streams where id = ?', stream.id)
      store.note(c.get('user').name, 'Stream gelöscht', stream.name)
    })
    return c.json({ item: null, live })
  })

  api.get('/access', (c) => c.json(views.access()))
  const putAccess = async (c: Context<{ Variables: Variables }>, id?: number) => {
    const input = accessInput.parse(await c.req.json())
    if (id !== undefined && !store.one('select 1 from access where id = ?', id)) throw gone('Diese Zugriffsliste')
    const known = new Map(
      store
        .all<{ name: string; hash: string }>('select name, hash from logins where access_id = ?', id ?? 0)
        .map(({ name, hash }) => [name, hash]),
    )
    const logins = input.users.map(({ name, password }, index) => {
      const hash = password ? loginHash(store.loginKey, name, password) : known.get(name)
      if (!hash) throw field(`users.${index}`, `${name} braucht ein Passwort`)
      return { name, hash }
    })
    const taken = new Set(store.all<{ slot: number }>('select slot from access').map(({ slot }) => slot))
    const slot = Array.from({ length: 62 }, (_, index) => index).find((index) => !taken.has(index))
    if (id === undefined && slot === undefined) throw new Refusal(409, 'Mehr als 62 Zugriffslisten gehen nicht')
    const { item, live } = await control.change(() => {
      const saved =
        id ??
        store.run(
          'insert into access (slot, name, mode, networks, forward_login, created_at) values (?, ?, ?, ?, ?, ?)',
          slot!,
          input.name,
          input.mode,
          JSON.stringify(input.networks),
          input.forwardLogin ? 1 : 0,
          Date.now(),
        ).id
      if (id !== undefined)
        store.run(
          'update access set name = ?, mode = ?, networks = ?, forward_login = ? where id = ?',
          input.name,
          input.mode,
          JSON.stringify(input.networks),
          input.forwardLogin ? 1 : 0,
          id,
        )
      store.run('delete from logins where access_id = ?', saved)
      for (const { name, hash } of logins) store.run('insert into logins (access_id, name, hash) values (?, ?, ?)', saved, name, hash)
      store.note(c.get('user').name, id === undefined ? 'Zugriffsliste angelegt' : 'Zugriffsliste geändert', input.name)
      return saved
    })
    return c.json({ item: views.access().find((list) => list.id === item), live }, id === undefined ? 201 : 200)
  }
  api.post('/access', (c) => putAccess(c))
  api.put('/access/:id', (c) => putAccess(c, idOf(c)))
  api.delete('/access/:id', async (c) => {
    const list = views.access().find(({ id }) => id === idOf(c))
    if (!list) throw gone('Diese Zugriffsliste')
    if (list.hosts.length > 0) throw new Refusal(409, `${list.name} schützt noch ${list.hosts.join(', ')}. Nimm sie dort zuerst heraus`)
    const { live } = await control.change(() => {
      store.run('delete from access where id = ?', list.id)
      store.note(c.get('user').name, 'Zugriffsliste gelöscht', list.name)
    })
    return c.json({ item: null, live })
  })

  api.get('/certificates', (c) => c.json(certificates.list()))
  api.post('/certificates', async (c) => {
    const input = certificateInput.parse(await c.req.json())
    const { item, live } = await control.change(() => {
      const id = certificates.add(input)
      store.note(c.get('user').name, 'Zertifikat hochgeladen', input.domains.join(', '))
      return id
    })
    return c.json({ item: certificates.list().find(({ id }) => id === item), live }, 201)
  })
  api.post('/certificates/:id/retry', async (c) => {
    if (!certificates.find(idOf(c))) throw gone('Dieses Zertifikat')
    await inLine(() => certificates.hurry(idOf(c)))
    void certificates.care()
    return c.json({ ok: true })
  })
  api.delete('/certificates/:id', async (c) => {
    const certificate = certificates.list().find(({ id }) => id === idOf(c))
    if (!certificate) throw gone('Dieses Zertifikat')
    if (certificate.hosts.length > 0) throw new Refusal(409, `Das Zertifikat gehört noch zu ${certificate.hosts.join(', ')}`)
    const { live } = await control.change(() => {
      certificates.remove(certificate.id)
      store.note(c.get('user').name, 'Zertifikat gelöscht', certificate.domains.join(', '))
    })
    return c.json({ item: null, live })
  })

  api.get('/settings', (c) => c.json(store.settings()))
  api.put('/settings', async (c) => {
    const settings = settingsInput.parse(await c.req.json())
    const { live } = await control.change(() => {
      store.saveSettings({ ...store.settings(), ...settings })
      store.note(c.get('user').name, 'Einstellungen geändert', 'Einstellungen')
    })
    void certificates.care()
    return c.json({ item: store.settings(), live })
  })

  login.adminRoutes(api)
  addShieldRoutes(api, { store, control, shield: world.shield })
  addImportRoutes(api, createImports({ store, control, ownPorts: world.ownPorts, uiPort: world.ownPorts.at(-1)! }))

  const users = () => store.all<Parameters<typeof toUser>[0]>('select * from users order by name collate nocase').map(toUser)
  const lastAdmin = (id: number) => !store.one("select 1 from users where role = 'admin' and id <> ?", id)
  const free = (email: string, id = 0) => {
    if (store.one('select 1 from users where email = ? and id <> ?', email, id))
      throw field('email', 'Diese Adresse hat schon einen Zugang')
  }
  api.get('/users', (c) => c.json(users()))
  api.post('/users', async (c) => {
    const { name, email, password, role } = userInput.parse(await c.req.json())
    const hash = await hashPassword(password)
    const created = await inLine(() => {
      free(email)
      const { id } = store.run(
        'insert into users (name, email, password, role, created_at) values (?, ?, ?, ?, ?)',
        name,
        email,
        hash,
        role,
        Date.now(),
      )
      store.note(c.get('user').name, 'Zugang angelegt', name)
      return users().find((user) => user.id === id)
    })
    return c.json(created, 201)
  })
  api.put('/users/:id', async (c) => {
    const id = idOf(c)
    const { name, email, password, role } = userChange.parse(await c.req.json())
    const hash = password ? await hashPassword(password) : null
    const changed = await inLine(() => {
      if (!users().some((user) => user.id === id)) throw gone('Diesen Zugang')
      free(email, id)
      if (role !== 'admin' && lastAdmin(id)) throw field('role', 'Mindestens ein Zugang muss verwalten dürfen')
      store.run('update users set name = ?, email = ?, role = ? where id = ?', name, email, role, id)
      if (hash) {
        store.run('update users set password = ? where id = ?', hash, id)
        auth.closeAll(id, id === c.get('user').id ? getCookie(c, COOKIE) : undefined)
      }
      store.note(c.get('user').name, 'Zugang geändert', name)
      return users().find((user) => user.id === id)
    })
    return c.json(changed)
  })
  api.delete('/users/:id', async (c) => {
    await inLine(() => {
      const user = users().find(({ id }) => id === idOf(c))
      if (!user) throw gone('Diesen Zugang')
      if (user.id === c.get('user').id) throw new Refusal(409, 'Deinen eigenen Zugang kannst du nicht löschen')
      store.run('delete from users where id = ?', user.id)
      store.note(c.get('user').name, 'Zugang gelöscht', user.name)
    })
    return c.json({ ok: true })
  })

  api.all('*', (c) => c.json({ error: 'Diese Adresse gibt es nicht' }, 404))
  app.route('/api', api)

  const { webRoot } = world
  if (!existsSync(join(webRoot, 'index.html'))) {
    app.get('*', (c) => c.text('Die Oberfläche ist noch nicht gebaut. Führ „npm run build“ aus.', 503))
    return app
  }

  const shell = async (c: Context) => c.html(await readFile(join(webRoot, 'index.html'), 'utf8'), 200, { 'cache-control': 'no-cache' })
  app.use(compress())
  app.use('/assets/*', async (c, next) => {
    await next()
    if (c.res.status === 200) c.header('cache-control', 'public, max-age=31536000, immutable')
  })
  app.get('/', shell)
  app.use('*', serveStatic({ root: webRoot }))
  app.get('*', (c) => (/\.[a-z0-9]{2,5}$/i.test(c.req.path) ? c.text('Nicht gefunden', 404) : shell(c)))
  return app
}
