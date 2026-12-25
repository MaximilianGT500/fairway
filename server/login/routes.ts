import { randomBytes } from 'node:crypto'
import { isIP } from 'node:net'
import type { AuthenticationResponseJSON, RegistrationResponseJSON } from '@simplewebauthn/server'
import type { Context, Hono } from 'hono'
import { deleteCookie, getCookie, setCookie } from 'hono/cookie'
import type { Account, LoginHint, Session, User } from '../../shared/types.ts'
import { checkPassword, fingerprint, toUser, type Auth } from '../auth.ts'
import { field, gone, Refusal } from '../refusal.ts'
import { codeInput, confirmInput, loginInput, passkeyInput, passkeyName, providerInput } from '../rules.ts'
import type { Store } from '../store.ts'
import type { Home, Passkeys } from './passkeys.ts'
import type { Providers } from './providers.ts'
import { addressOf, freshSecret, matchingStep, type Second } from './second.ts'

export const COOKIE = 'fairway'
const HALF = 'fairway-code'
const ROAD = 'fairway-weg'
const MINUTE = 60 * 1000
const TRIES = 5
const MOST = 1000
const LOOPBACK = /^(?:(?:::ffff:)?127\.|::1$)/

export type Variables = { user: User }
type Api = Hono<{ Variables: Variables }>

export interface LoginWorld {
  store: Store
  auth: Auth
  passkeys: Passkeys
  second: Second
  providers: Providers
  inLine: <T>(work: () => T) => Promise<T>
  version: string
  demo: boolean
}

export const callerOf = (c: Context) => {
  const address = (c.env as { incoming?: { socket?: { remoteAddress?: string } } } | undefined)?.incoming?.socket?.remoteAddress
  return (LOOPBACK.test(address ?? '') && c.req.header('x-real-ip')) || (address ?? 'unbekannt')
}

const isSecure = (c: Context) => c.req.header('x-forwarded-proto') === 'https' || new URL(c.req.url).protocol === 'https:'

function homeOf(c: Context): Home {
  const { host, hostname } = new URL(c.req.url)
  return { origin: `${isSecure(c) ? 'https' : 'http'}://${host}`, name: hostname }
}

const DEVICES: [mark: RegExp, name: string][] = [
  [/iPhone/, 'iPhone'],
  [/iPad/, 'iPad'],
  [/Android/, 'Android'],
  [/Windows/, 'Windows'],
  [/Macintosh|Mac OS X/, 'Mac'],
  [/CrOS/, 'Chromebook'],
  [/Linux/, 'Linux'],
]
const deviceName = (agent: string) => DEVICES.find(([mark]) => mark.test(agent))?.[1] ?? 'Passkey'

export function createLogin({ store, auth, passkeys, second, providers, inLine, version, demo }: LoginWorld) {
  const halves = new Map<string, { userId: number; way: string; tries: number; until: number }>()
  const planned = new Map<number, { secret: string; until: number }>()

  const guard = (keys: string[]) => {
    const seconds = auth.wait(keys)
    if (seconds > 0) throw new Refusal(429, `Zu viele Versuche. Warte noch ${seconds === 1 ? 'eine Sekunde' : `${seconds} Sekunden`}`)
  }
  const notHere = () => {
    if (demo) throw new Refusal(409, 'In der Demo geht das nicht')
  }
  const userOf = (id: number) => {
    const row = store.one<Parameters<typeof toUser>[0]>('select * from users where id = ?', id)
    return row ? toUser(row) : null
  }
  const halfOf = (c: Context) => {
    const token = getCookie(c, HALF)
    const half = token ? halves.get(fingerprint(token)) : undefined
    return half && half.until > Date.now() ? half : null
  }
  const dropHalf = (c: Context) => {
    const token = getCookie(c, HALF)
    if (token) halves.delete(fingerprint(token))
    deleteCookie(c, HALF, { path: '/' })
  }

  const sessionOf = (user: User | null, code = false): Session => ({
    user,
    setup: auth.fresh(),
    version,
    demo,
    code: user === null && code,
    ways: user === null ? providers.ways() : [],
  })

  const open = async (c: Context, user: User, way: string) => {
    const { token, expires } = await inLine(() => {
      store.note(user.name, 'Angemeldet', user.name, way)
      return auth.open(user, { way, address: callerOf(c), agent: c.req.header('user-agent') ?? '' })
    })
    setCookie(c, COOKIE, token, { httpOnly: true, sameSite: 'Strict', path: '/', secure: isSecure(c), expires })
  }

  const step = async (c: Context, user: User, way: string): Promise<boolean> => {
    if (!user.second) {
      await open(c, user, way)
      return true
    }
    for (const [key, { until }] of halves) if (until < Date.now() || halves.size >= MOST) halves.delete(key)
    const token = randomBytes(32).toString('base64url')
    halves.set(fingerprint(token), { userId: user.id, way, tries: 0, until: Date.now() + 5 * MINUTE })
    setCookie(c, HALF, token, { httpOnly: true, sameSite: 'Strict', path: '/', secure: isSecure(c), maxAge: 300 })
    return false
  }

  const me = (c: Context<{ Variables: Variables }>) => {
    const user = c.get('user')
    if (user.id === 0) throw new Refusal(403, 'Das geht nur im Browser')
    return user
  }
  const surely = (c: Context) => {
    if (!auth.confirmed(getCookie(c, COOKIE)))
      throw new Refusal(403, 'Bestätige zuerst, dass du es bist', { confirm: 'Bestätige zuerst, dass du es bist' })
  }

  function openRoutes(api: Api) {
    api.get('/session', (c) => c.json(sessionOf(auth.read(getCookie(c, COOKIE)), halfOf(c) !== null)))

    api.post('/login', async (c) => {
      const { email, password } = loginInput.parse(await c.req.json())
      const keys = [`von ${callerOf(c)}`, `für ${email.toLowerCase()}`]
      guard(keys)
      const user = await auth.verify(email, password)
      if (!user) {
        auth.missed(keys)
        throw new Refusal(401, 'E-Mail oder Passwort stimmt nicht')
      }
      auth.passed(keys)
      return c.json((await step(c, user, 'Passwort')) ? sessionOf(user) : sessionOf(null, true))
    })

    api.post('/login/code', async (c) => {
      const { code } = codeInput.parse(await c.req.json())
      const half = halfOf(c)
      if (!half) throw new Refusal(401, 'Das hat zu lange gedauert. Melde dich noch einmal an')
      const keys = [`code ${half.userId}`]
      guard(keys)
      const kind = await inLine(() => second.check(half.userId, code))
      const user = userOf(half.userId)
      if (!kind || !user) {
        auth.missed(keys)
        half.tries += 1
        if (half.tries >= TRIES) {
          dropHalf(c)
          throw new Refusal(401, 'Zu viele falsche Codes. Melde dich noch einmal an')
        }
        throw field('code', 'Der Code stimmt nicht')
      }
      auth.passed(keys)
      dropHalf(c)
      await open(c, user, `${half.way} und ${kind === 'app' ? 'Code' : 'Ersatzcode'}`)
      return c.json(sessionOf(user))
    })
    api.post('/login/back', (c) => {
      dropHalf(c)
      return c.json({ ok: true })
    })

    api.post('/login/passkey/options', async (c) => {
      notHere()
      return c.json(await passkeys.askForLogin(homeOf(c)))
    })
    api.post('/login/passkey', async (c) => {
      const { ticket, response } = passkeyInput.parse(await c.req.json())
      const keys = [`von ${callerOf(c)}`]
      guard(keys)
      const found = await passkeys
        .checkLogin(ticket, response as unknown as AuthenticationResponseJSON, homeOf(c))
        .catch((error: Error) => {
          auth.missed(keys)
          throw error
        })
      const user = userOf(found.userId)
      if (!user) throw gone('Diesen Zugang')
      auth.passed(keys)
      await inLine(() => passkeys.used(found.id, found.counter))
      dropHalf(c)
      await open(c, user, 'Passkey')
      return c.json(sessionOf(user))
    })

    const begin = async (c: Context, userId: number | null) => {
      notHere()
      const id = Number(c.req.param('id')) || 0
      const back = `${homeOf(c).origin}/api/login/ueber/${id}/zurueck`
      const road = await providers.begin(id, back, userId).catch((error: Error) => {
        if (error instanceof Refusal) throw error
        console.error(`Anmeldung über Anbieter ${id}: ${error.message}`)
        throw new Refusal(502, 'Der Anbieter ist gerade nicht erreichbar')
      })
      setCookie(c, ROAD, road.state, { httpOnly: true, sameSite: 'Lax', path: '/api/login/ueber', secure: isSecure(c), maxAge: 600 })
      return c.json({ url: road.url })
    }
    api.post('/login/ueber/:id', (c) => begin(c, null))

    api.get('/login/ueber/:id/zurueck', async (c) => {
      const state = c.req.query('state') ?? ''
      const id = Number(c.req.param('id')) || 0
      const own = getCookie(c, ROAD)
      deleteCookie(c, ROAD, { path: '/api/login/ueber' })
      const road = own !== undefined && own === state ? providers.take(state, id) : null
      const home = (hint: LoginHint | null) => c.redirect(`${road?.userId ? '/konto' : '/'}${hint ? `?anmeldung=${hint}` : ''}`, 303)
      if (!road) return home('abgelaufen')
      if (c.req.query('error') === 'access_denied') return home('abgebrochen')
      const keys = [`von ${callerOf(c)}`]
      if (auth.wait(keys) > 0) return home('fehler')
      const { search } = new URL(c.req.url)
      const person = await providers.finish(road, state, new URL(road.back + search)).catch((error: Error) => {
        const cause = error.cause instanceof Error ? ` (${error.cause.message})` : ''
        console.error(`Anmeldung über Anbieter ${id}: ${error.message}${cause}`)
        return null
      })
      if (!person) {
        auth.missed(keys)
        return home('fehler')
      }
      const provider = providers.row(id)!
      const link = (user: User) => {
        store.run(
          'insert into identities (provider_id, subject, user_id, label, created_at) values (?, ?, ?, ?, ?)',
          id,
          person.subject,
          user.id,
          person.label,
          Date.now(),
        )
        store.note(user.name, 'Anmeldung verbunden', provider.name, person.label)
      }
      const known = store.one<{ user_id: number }>(
        'select user_id from identities where provider_id = ? and subject = ?',
        id,
        person.subject,
      )
      if (road.userId !== null) {
        const user = userOf(road.userId)
        if (!user || (known && known.user_id !== user.id)) return home('vergeben')
        if (!known) await inLine(() => link(user))
        return home('verbunden')
      }
      let user = known ? userOf(known.user_id) : null
      if (!user && provider.by_email === 1 && person.email) {
        const same = store.one<Parameters<typeof toUser>[0]>('select * from users where email = ?', person.email)
        if (same) {
          user = toUser(same)
          await inLine(() => link(user!))
        }
      }
      if (!user) {
        auth.missed(keys)
        return home('fremd')
      }
      auth.passed(keys)
      await step(c, user, provider.name)
      return home(null)
    })
    return { begin }
  }

  function ownRoutes(api: Api, { begin }: ReturnType<typeof openRoutes>) {
    api.get('/me', (c) => {
      const { id } = me(c)
      return c.json({
        passkeys: passkeys.list(id),
        identities: store
          .all<{ provider_id: number; kind: never; name: string; label: string; created_at: number }>(
            'select provider_id, kind, name, label, identities.created_at from identities join providers on providers.id = provider_id where user_id = ? order by identities.created_at',
            id,
          )
          .map(({ provider_id, kind, name, label, created_at }) => ({ providerId: provider_id, kind, name, label, createdAt: created_at })),
        second: store.one<{ second: string | null }>('select second from users where id = ?', id)?.second != null,
        codes: second.left(id),
        devices: auth.devices(id, getCookie(c, COOKIE)),
      } satisfies Account)
    })
    api.get('/me/ways', (c) => c.json(providers.ways()))

    api.post('/me/confirm', async (c) => {
      const { password } = confirmInput.parse(await c.req.json())
      const { id } = me(c)
      const keys = [`passwort ${id}`]
      guard(keys)
      const row = store.one<{ password: string }>('select password from users where id = ?', id)
      if (!row || !(await checkPassword(password, row.password))) {
        auth.missed(keys)
        throw field('password', 'Das ist nicht dein Passwort')
      }
      auth.passed(keys)
      await inLine(() => auth.confirm(getCookie(c, COOKIE)))
      return c.json({ ok: true })
    })
    api.post('/me/confirm/passkey', async (c) => {
      const { ticket, response } = passkeyInput.parse(await c.req.json())
      const found = await passkeys.checkLogin(ticket, response as unknown as AuthenticationResponseJSON, homeOf(c))
      if (found.userId !== me(c).id) throw new Refusal(403, 'Dieser Passkey gehört zu einem anderen Zugang')
      await inLine(() => {
        passkeys.used(found.id, found.counter)
        auth.confirm(getCookie(c, COOKIE))
      })
      return c.json({ ok: true })
    })

    api.post('/me/passkeys/options', async (c) => {
      const user = me(c)
      notHere()
      surely(c)
      const home = homeOf(c)
      if (isIP(home.name.replace(/^\[|\]$/g, '')) > 0)
        throw new Refusal(409, 'Passkeys gehen nur unter einer Domain oder unter localhost, nicht unter einer IP-Adresse')
      return c.json(await passkeys.askForNew(user, home))
    })
    api.post('/me/passkeys', async (c) => {
      const user = me(c)
      surely(c)
      const input = (await c.req.json()) as unknown
      const { ticket, response } = passkeyInput.parse(input)
      const { name } = passkeyName.parse(input)
      const credential = await passkeys.checkNew(user, ticket, response as unknown as RegistrationResponseJSON, homeOf(c))
      const title = name || deviceName(c.req.header('user-agent') ?? '')
      await inLine(() => {
        passkeys.add(user.id, title, credential)
        store.note(user.name, 'Passkey angelegt', title)
      })
      return c.json({ ok: true }, 201)
    })
    api.delete('/me/passkeys/:id', async (c) => {
      const user = me(c)
      const known = passkeys.list(user.id).find(({ id }) => id === c.req.param('id'))
      if (!known) throw gone('Diesen Passkey')
      await inLine(() => {
        passkeys.remove(user.id, known.id)
        store.note(user.name, 'Passkey gelöscht', known.name)
      })
      return c.json({ ok: true })
    })

    api.post('/me/second/plan', (c) => {
      const user = me(c)
      surely(c)
      const secret = freshSecret()
      planned.set(user.id, { secret, until: Date.now() + 15 * MINUTE })
      return c.json({ secret, address: addressOf(secret, user.email) })
    })
    api.post('/me/second', async (c) => {
      const user = me(c)
      notHere()
      surely(c)
      const { code } = codeInput.parse(await c.req.json())
      const plan = planned.get(user.id)
      if (!plan || plan.until < Date.now()) throw new Refusal(409, 'Das hat zu lange gedauert. Fang noch einmal an')
      const matched = matchingStep(plan.secret, code)
      if (matched === null) throw field('code', 'Der Code stimmt nicht. Prüf, ob die Uhrzeit auf deinem Handy richtig geht')
      planned.delete(user.id)
      const codes = await inLine(() => {
        store.note(user.name, 'Zweiter Faktor eingeschaltet', user.name)
        auth.closeAll(user.id, getCookie(c, COOKIE))
        return second.turnOn(user.id, plan.secret, matched)
      })
      return c.json({ codes })
    })
    api.post('/me/second/codes', async (c) => {
      const user = me(c)
      surely(c)
      if (!user.second) throw new Refusal(409, 'Der zweite Faktor ist nicht eingeschaltet')
      return c.json({
        codes: await inLine(() => {
          store.note(user.name, 'Neue Ersatzcodes', user.name)
          return second.renew(user.id)
        }),
      })
    })
    api.delete('/me/second', async (c) => {
      const user = me(c)
      surely(c)
      await inLine(() => {
        second.turnOff(user.id)
        store.note(user.name, 'Zweiter Faktor ausgeschaltet', user.name)
      })
      return c.json({ ok: true })
    })

    api.post('/me/identities/:id', (c) => {
      const user = me(c)
      notHere()
      surely(c)
      return begin(c, user.id)
    })
    api.delete('/me/identities/:id', async (c) => {
      const user = me(c)
      const id = Number(c.req.param('id')) || 0
      await inLine(() => {
        if (store.run('delete from identities where user_id = ? and provider_id = ?', user.id, id).changes === 0)
          throw gone('Diese Verbindung')
        store.note(user.name, 'Anmeldung getrennt', providers.row(id)?.name ?? '')
      })
      return c.json({ ok: true })
    })

    api.delete('/me/devices/:id', async (c) => {
      const user = me(c)
      if (!(await inLine(() => auth.closeOne(user.id, c.req.param('id'))))) throw gone('Diese Anmeldung')
      return c.json({ ok: true })
    })
    api.delete('/me/devices', async (c) => {
      const user = me(c)
      await inLine(() => {
        auth.closeAll(user.id, getCookie(c, COOKIE))
        store.note(user.name, 'Andere Geräte abgemeldet', user.name)
      })
      return c.json({ ok: true })
    })
  }

  function adminRoutes(api: Api) {
    const put = async (c: Context<{ Variables: Variables }>, id?: number) => {
      const input = providerInput.parse(await c.req.json())
      const before = id === undefined ? null : providers.row(id)
      if (id !== undefined && !before) throw gone('Diese Anmeldung')
      if (before && before.kind !== input.kind) throw new Refusal(400, 'Die Art lässt sich nicht ändern')
      if (!before && !input.clientSecret && input.kind !== 'oidc') throw field('clientSecret', 'Trag das Client-Secret ein')
      if (input.kind === 'oidc' && !demo && (input.issuer !== before?.issuer || !before))
        await providers.test(input.issuer).catch(() => {
          throw field('issuer', 'Unter dieser Adresse antwortet kein Anbieter für OpenID Connect')
        })
      const saved = await inLine(() => {
        if (before && before.issuer !== input.issuer) store.run('delete from identities where provider_id = ?', before.id)
        store.note(c.get('user').name, before ? 'Anmeldung geändert' : 'Anmeldung angelegt', input.name)
        return providers.save(input, id)
      })
      return c.json(
        providers.list().find((provider) => provider.id === saved),
        before ? 200 : 201,
      )
    }
    api.get('/providers', (c) => {
      if (c.get('user').role !== 'admin') throw new Refusal(403, 'Mit deinem Zugang kannst du das nicht ansehen')
      return c.json({ items: providers.list(), next: providers.next(), home: homeOf(c).origin })
    })
    api.post('/providers', (c) => put(c))
    api.put('/providers/:id', (c) => put(c, Number(c.req.param('id')) || 0))
    api.delete('/providers/:id', async (c) => {
      const provider = providers.row(Number(c.req.param('id')) || 0)
      if (!provider) throw gone('Diese Anmeldung')
      await inLine(() => {
        store.run('delete from providers where id = ?', provider.id)
        store.note(c.get('user').name, 'Anmeldung gelöscht', provider.name)
      })
      return c.json({ ok: true })
    })
    api.delete('/users/:id/second', async (c) => {
      const user = userOf(Number(c.req.param('id')) || 0)
      if (!user) throw gone('Diesen Zugang')
      await inLine(() => {
        second.turnOff(user.id)
        store.note(c.get('user').name, 'Zweiter Faktor zurückgesetzt', user.name)
      })
      return c.json({ ok: true })
    })
  }

  return { openRoutes, ownRoutes, adminRoutes, sessionOf, open, guard, dropHalf }
}

export type Login = ReturnType<typeof createLogin>
