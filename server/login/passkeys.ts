import { randomBytes } from 'node:crypto'
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type AuthenticatorTransport,
  type RegistrationResponseJSON,
} from '@simplewebauthn/server'
import type { Passkey, User } from '../../shared/types.ts'
import { Refusal } from '../refusal.ts'
import type { Store } from '../store.ts'

const PATIENCE = 5 * 60 * 1000
const MOST_TICKETS = 1000

export interface Home {
  origin: string
  name: string
}

interface Row {
  id: string
  user_id: number
  name: string
  key: string
  counter: number
  transports: string
  created_at: number
  used_at: number | null
}

const refused = () => new Refusal(401, 'Der Passkey ließ sich nicht prüfen. Versuch es noch einmal')

export function createPasskeys(store: Store, now = Date.now) {
  const tickets = new Map<string, { challenge: string; userId: number | null; until: number }>()

  const issue = (challenge: string, userId: number | null) => {
    for (const [key, { until }] of tickets) if (until < now() || tickets.size >= MOST_TICKETS) tickets.delete(key)
    const ticket = randomBytes(24).toString('base64url')
    tickets.set(ticket, { challenge, userId, until: now() + PATIENCE })
    return ticket
  }
  const redeem = (ticket: string) => {
    const known = tickets.get(ticket)
    tickets.delete(ticket)
    return known && known.until > now() ? known : null
  }
  const rows = (userId: number) => store.all<Row>('select * from passkeys where user_id = ? order by created_at', userId)
  const transportsOf = ({ transports }: Row) => JSON.parse(transports) as AuthenticatorTransport[]

  return {
    list: (userId: number): Passkey[] =>
      rows(userId).map(({ id, name, created_at, used_at }) => ({ id, name, createdAt: created_at, usedAt: used_at })),
    async askForNew(user: User, { name }: Home) {
      const options = await generateRegistrationOptions({
        rpName: 'Fairway',
        rpID: name,
        userID: new TextEncoder().encode(`fairway-${user.id}`),
        userName: user.email,
        userDisplayName: user.name,
        attestationType: 'none',
        excludeCredentials: rows(user.id).map((row) => ({ id: row.id, transports: transportsOf(row) })),
        authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
      })
      return { ticket: issue(options.challenge, user.id), options }
    },
    async checkNew(user: User, ticket: string, response: RegistrationResponseJSON, { origin, name }: Home) {
      const known = redeem(ticket)
      if (!known || known.userId !== user.id) throw refused()
      const { verified, registrationInfo } = await verifyRegistrationResponse({
        response,
        expectedChallenge: known.challenge,
        expectedOrigin: origin,
        expectedRPID: name,
        requireUserVerification: true,
      }).catch(() => ({ verified: false, registrationInfo: undefined }))
      if (!verified || !registrationInfo) throw refused()
      return registrationInfo.credential
    },
    add(
      userId: number,
      name: string,
      credential: { id: string; publicKey: Uint8Array; counter: number; transports?: string[] | undefined },
    ) {
      if (store.one('select 1 from passkeys where id = ?', credential.id)) throw new Refusal(409, 'Diesen Passkey kennt Fairway schon')
      store.run(
        'insert into passkeys (id, user_id, name, key, counter, transports, created_at) values (?, ?, ?, ?, ?, ?, ?)',
        credential.id,
        userId,
        name,
        Buffer.from(credential.publicKey).toString('base64url'),
        credential.counter,
        JSON.stringify(credential.transports ?? []),
        now(),
      )
    },
    remove: (userId: number, id: string) => store.run('delete from passkeys where user_id = ? and id = ?', userId, id).changes > 0,
    async askForLogin({ name }: Home) {
      const options = await generateAuthenticationOptions({ rpID: name, userVerification: 'required' })
      return { ticket: issue(options.challenge, null), options }
    },
    async checkLogin(
      ticket: string,
      response: AuthenticationResponseJSON,
      { origin, name }: Home,
    ): Promise<{ userId: number; id: string; counter: number }> {
      const known = redeem(ticket)
      const row = store.one<Row>('select * from passkeys where id = ?', response.id)
      if (!known || known.userId !== null || !row) throw refused()
      const { verified, authenticationInfo } = await verifyAuthenticationResponse({
        response,
        expectedChallenge: known.challenge,
        expectedOrigin: origin,
        expectedRPID: name,
        requireUserVerification: true,
        credential: {
          id: row.id,
          publicKey: new Uint8Array(Buffer.from(row.key, 'base64url')),
          counter: row.counter,
          transports: transportsOf(row),
        },
      }).catch(() => ({ verified: false, authenticationInfo: undefined }))
      if (!verified || !authenticationInfo) throw refused()
      return { userId: row.user_id, id: row.id, counter: authenticationInfo.newCounter }
    },
    used(id: string, counter: number) {
      store.run('update passkeys set counter = ?, used_at = ? where id = ?', counter, now(), id)
    },
  }
}

export type Passkeys = ReturnType<typeof createPasskeys>
