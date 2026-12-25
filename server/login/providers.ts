import * as oauth from 'oauth4webapi'
import type { ProviderInput, ProviderKind, ProviderView } from '../../shared/types.ts'
import { Refusal } from '../refusal.ts'
import type { Store } from '../store.ts'

const MINUTE = 60 * 1000
const PATIENCE = 10 * MINUTE
const MOST_ROADS = 1000

interface Row {
  id: number
  kind: ProviderKind
  name: string
  issuer: string
  client_id: string
  client_secret: string
  by_email: number
  enabled: number
}

export interface Person {
  subject: string
  label: string
  email: string | null
}

interface Road {
  providerId: number
  verifier: string
  nonce: string
  back: string
  userId: number | null
  until: number
}

interface Place {
  server: oauth.AuthorizationServer
  scope: string
  who?: (token: string, reach: Reach) => Promise<Person>
}

interface Reach {
  signal: AbortSignal
  [oauth.allowInsecureRequests]?: boolean
}

export interface Endpoints {
  github: { site: string; api: string }
  discord: string
  google: string
}

const REAL: Endpoints = {
  github: { site: 'https://github.com', api: 'https://api.github.com' },
  discord: 'https://discord.com',
  google: 'https://accounts.google.com',
}

const text = (value: unknown) => (typeof value === 'string' && value !== '' ? value : null)

export function createProviders(
  store: Store,
  { endpoints = REAL, now = Date.now }: { endpoints?: Endpoints | undefined; now?: () => number } = {},
) {
  const roads = new Map<string, Road>()
  const found = new Map<string, { server: oauth.AuthorizationServer; until: number }>()

  const row = (id: number) => store.one<Row>('select * from providers where id = ?', id)
  const reach = (address: string): Reach => ({
    signal: AbortSignal.timeout(15_000),
    ...(address.startsWith('http://') ? { [oauth.allowInsecureRequests]: true } : {}),
  })
  const read = async (address: string, token: string) => {
    const response = await oauth.protectedResourceRequest(
      token,
      'GET',
      new URL(address),
      new Headers({ accept: 'application/json', 'user-agent': 'Fairway' }),
      null,
      reach(address),
    )
    if (!response.ok) throw new Error(`${new URL(address).host} antwortet mit HTTP ${response.status}`)
    return (await response.json()) as unknown
  }

  const discover = async (issuer: string) => {
    const known = found.get(issuer)
    if (known && known.until > now()) return known.server
    const address = new URL(issuer)
    const server = await oauth.processDiscoveryResponse(address, await oauth.discoveryRequest(address, reach(issuer)))
    found.set(issuer, { server, until: now() + 60 * MINUTE })
    return server
  }

  const placeOf = async ({ kind, issuer }: Row): Promise<Place> => {
    if (kind === 'github') {
      const { site, api } = endpoints.github
      return {
        server: {
          issuer: `${site}/login/oauth`,
          authorization_endpoint: `${site}/login/oauth/authorize`,
          token_endpoint: `${site}/login/oauth/access_token`,
        },
        scope: 'read:user user:email',
        async who(token) {
          const user = (await read(`${api}/user`, token)) as { id: number; login: string }
          const mails = (await read(`${api}/user/emails`, token)) as { email: string; primary: boolean; verified: boolean }[]
          return {
            subject: String(user.id),
            label: user.login,
            email: mails.find(({ primary, verified }) => primary && verified)?.email ?? null,
          }
        },
      }
    }
    if (kind === 'discord') {
      const site = endpoints.discord
      return {
        server: { issuer: site, authorization_endpoint: `${site}/oauth2/authorize`, token_endpoint: `${site}/api/oauth2/token` },
        scope: 'identify email',
        async who(token) {
          const user = (await read(`${site}/api/users/@me`, token)) as {
            id: string
            username: string
            email?: string | null
            verified?: boolean
          }
          return { subject: user.id, label: user.username, email: user.verified ? (user.email ?? null) : null }
        },
      }
    }
    return { server: await discover(kind === 'google' ? endpoints.google : issuer), scope: 'openid profile email' }
  }

  const proofOf = (server: oauth.AuthorizationServer, secret: string) => {
    if (secret === '') return oauth.None()
    const methods = server.token_endpoint_auth_methods_supported
    return methods === undefined || methods.includes('client_secret_post')
      ? oauth.ClientSecretPost(secret)
      : oauth.ClientSecretBasic(secret)
  }

  return {
    ways: () =>
      store.all<{ id: number; kind: ProviderKind; name: string }>('select id, kind, name from providers where enabled = 1 order by id'),
    list: (): ProviderView[] =>
      store
        .all<Row & { people: number }>(
          'select providers.*, (select count(*) from identities where provider_id = providers.id) as people from providers order by id',
        )
        .map(({ id, kind, name, issuer, client_id, by_email, enabled, people }) => ({
          id,
          kind,
          name,
          issuer,
          clientId: client_id,
          byEmail: by_email === 1,
          enabled: enabled === 1,
          people,
        })),
    row,
    next: () => (store.one<{ seq: number }>("select seq from sqlite_sequence where name = 'providers'")?.seq ?? 0) + 1,
    save({ kind, name, issuer, clientId, clientSecret, byEmail, enabled }: ProviderInput, id?: number): number {
      if (id === undefined)
        return store.run(
          'insert into providers (kind, name, issuer, client_id, client_secret, by_email, enabled, created_at) values (?, ?, ?, ?, ?, ?, ?, ?)',
          kind,
          name,
          issuer,
          clientId,
          clientSecret,
          byEmail ? 1 : 0,
          enabled ? 1 : 0,
          now(),
        ).id
      store.run(
        'update providers set name = ?, issuer = ?, client_id = ?, by_email = ?, enabled = ? where id = ?',
        name,
        issuer,
        clientId,
        byEmail ? 1 : 0,
        enabled ? 1 : 0,
        id,
      )
      if (clientSecret) store.run('update providers set client_secret = ? where id = ?', clientSecret, id)
      return id
    },
    test: async (issuer: string) => {
      found.delete(issuer)
      await discover(issuer)
    },
    async begin(id: number, back: string, userId: number | null): Promise<{ url: string; state: string }> {
      const provider = row(id)
      if (!provider || provider.enabled !== 1) throw new Refusal(404, 'Diese Anmeldung gibt es nicht mehr')
      const { server, scope } = await placeOf(provider)
      if (!server.authorization_endpoint) throw new Error('Der Anbieter nennt keine Adresse zum Anmelden')
      const state = oauth.generateRandomState()
      const verifier = oauth.generateRandomCodeVerifier()
      const nonce = oauth.generateRandomNonce()
      for (const [key, road] of roads) if (road.until < now() || roads.size >= MOST_ROADS) roads.delete(key)
      roads.set(state, { providerId: id, verifier, nonce, back, userId, until: now() + PATIENCE })
      const url = new URL(server.authorization_endpoint)
      const query = {
        client_id: provider.client_id,
        redirect_uri: back,
        response_type: 'code',
        scope,
        state,
        code_challenge: await oauth.calculatePKCECodeChallenge(verifier),
        code_challenge_method: 'S256',
        ...(scope.startsWith('openid') ? { nonce } : {}),
      }
      for (const [name, value] of Object.entries(query)) url.searchParams.set(name, value)
      return { url: url.href, state }
    },
    take(state: string, providerId: number): Road | null {
      const road = roads.get(state)
      roads.delete(state)
      return road && road.providerId === providerId && road.until > now() ? road : null
    },
    async finish(road: Road, state: string, answer: URL): Promise<Person> {
      const provider = row(road.providerId)
      if (!provider || provider.enabled !== 1) throw new Error('Den Anbieter gibt es nicht mehr')
      const { server, who } = await placeOf(provider)
      const client: oauth.Client = { client_id: provider.client_id }
      const values = oauth.validateAuthResponse(server, client, answer, state)
      const options = reach(server.token_endpoint ?? '')
      const response = await oauth.authorizationCodeGrantRequest(
        server,
        client,
        proofOf(server, provider.client_secret),
        values,
        road.back,
        road.verifier,
        options,
      )
      if (who) {
        const { access_token } = await oauth.processAuthorizationCodeResponse(server, client, response)
        return who(access_token, options)
      }
      const tokens = await oauth.processAuthorizationCodeResponse(server, client, response, {
        expectedNonce: road.nonce,
        requireIdToken: true,
      })
      const claims = oauth.getValidatedIdTokenClaims(tokens)!
      const more = server.userinfo_endpoint
        ? await oauth
            .userInfoRequest(server, client, tokens.access_token, reach(server.userinfo_endpoint))
            .then((reply) => oauth.processUserInfoResponse(server, client, claims.sub, reply))
            .catch(() => null)
        : null
      const all: Record<string, unknown> = { ...claims, ...more }
      const email = text(all.email)
      return {
        subject: claims.sub,
        label: text(all.preferred_username) ?? email ?? text(all.name) ?? claims.sub,
        email: all.email_verified === true ? email : null,
      }
    },
  }
}

export type Providers = ReturnType<typeof createProviders>
