import { createHash, createHmac, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import type { Device, Role, User } from '../shared/types.ts'
import type { Store } from './store.ts'

const COST = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }
const MONTH = 30 * 24 * 60 * 60 * 1000
const MINUTE = 60 * 1000
const CONFIRMED = 15 * MINUTE

const stretch = (password: string, salt: Buffer) =>
  new Promise<Buffer>((resolve, reject) =>
    scrypt(password.normalize('NFKC'), salt, 32, COST, (error, key) => (error ? reject(error) : resolve(key))),
  )

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16)
  return `${salt.toString('base64')}.${(await stretch(password, salt)).toString('base64')}`
}

export async function checkPassword(password: string, stored: string): Promise<boolean> {
  const [salt = '', key = ''] = stored.split('.')
  return timingSafeEqual(await stretch(password, Buffer.from(salt, 'base64')), Buffer.from(key, 'base64'))
}

export const loginHash = (key: string, name: string, password: string) =>
  createHmac('sha256', Buffer.from(key, 'base64'))
    .update(`Basic ${Buffer.from(`${name}:${password}`).toString('base64')}`)
    .digest('hex')
    .toUpperCase()

const SHELL: User = { id: 0, name: 'Kommandozeile', email: '', role: 'admin', second: false, createdAt: 0, lastSeen: null }

export interface Visit {
  agent?: string
  address?: string
  way?: string
}

export const fingerprint = (token: string) => createHash('sha256').update(token).digest('base64url')

interface UserRow {
  id: number
  name: string
  email: string
  password: string
  role: Role
  second: string | null
  created_at: number
  last_seen: number | null
}

export const toUser = (row: UserRow): User => ({
  id: row.id,
  name: row.name,
  email: row.email,
  role: row.role,
  second: row.second !== null,
  createdAt: row.created_at,
  lastSeen: row.last_seen,
})

export function createAuth(store: Store, now = Date.now) {
  const misses = new Map<string, { count: number; until: number }>()
  const decoy = hashPassword(randomBytes(16).toString('hex'))
  const digest = (text: string) => createHash('sha256').update(text).digest()
  const fresh = () => store.one('select 1 from users limit 1') === null

  return {
    setupCode: store.setupCode,
    fresh,
    fromShell: (header: string | undefined) =>
      header !== undefined && timingSafeEqual(digest(header), digest(`Bearer ${store.cliKey}`)) ? SHELL : null,
    wait(keys: string[]): number {
      const until = Math.max(0, ...keys.map((key) => misses.get(key)?.until ?? 0))
      return Math.max(0, Math.ceil((until - now()) / 1000))
    },
    missed(keys: string[]) {
      for (const [key, { until }] of misses) if (until < now() - 60 * MINUTE) misses.delete(key)
      for (const key of keys) {
        const count = (misses.get(key)?.count ?? 0) + 1
        misses.set(key, { count, until: now() + (count < 5 ? 0 : Math.min(2 ** (count - 5) * 2000, 30_000)) })
      }
    },
    passed(keys: string[]) {
      for (const key of keys) misses.delete(key)
    },
    async verify(email: string, password: string): Promise<User | null> {
      const row = store.one<UserRow>('select * from users where email = ?', email)
      const right = await checkPassword(password, row?.password ?? (await decoy))
      return row && right ? toUser(row) : null
    },
    open(user: { id: number }, { agent = '', address = '', way = 'password' }: Visit = {}): { token: string; expires: Date } {
      const token = randomBytes(32).toString('base64url')
      const at = now()
      const expires = at + MONTH
      store.run('delete from sessions where expires_at < ?', at)
      store.run(
        'insert into sessions (id, user_id, expires_at, created_at, seen_at, confirmed_at, agent, address, way) values (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        fingerprint(token),
        user.id,
        expires,
        at,
        at,
        at,
        agent.slice(0, 300),
        address,
        way,
      )
      return { token, expires: new Date(expires) }
    },
    read(token: string | undefined): User | null {
      if (!token) return null
      const id = fingerprint(token)
      const row = store.one<UserRow & { seen_at: number }>(
        'select users.*, sessions.seen_at from sessions join users on users.id = sessions.user_id where sessions.id = ? and sessions.expires_at > ?',
        id,
        now(),
      )
      if (!row) return null
      if (row.seen_at < now() - 5 * MINUTE) {
        store.run('update sessions set seen_at = ? where id = ?', now(), id)
        store.run('update users set last_seen = ? where id = ?', now(), row.id)
      }
      return toUser(row)
    },
    confirmed(token: string | undefined): boolean {
      if (!token) return false
      const row = store.one<{ confirmed_at: number }>('select confirmed_at from sessions where id = ?', fingerprint(token))
      return row !== null && row.confirmed_at > now() - CONFIRMED
    },
    confirm(token: string | undefined) {
      if (token) store.run('update sessions set confirmed_at = ? where id = ?', now(), fingerprint(token))
    },
    devices(userId: number, token: string | undefined): Device[] {
      const own = token ? fingerprint(token) : ''
      return store
        .all<{ id: string; created_at: number; seen_at: number; agent: string; address: string; way: string }>(
          'select id, created_at, seen_at, agent, address, way from sessions where user_id = ? and expires_at > ? order by seen_at desc',
          userId,
          now(),
        )
        .map(({ id, created_at, seen_at, agent, address, way }) => ({
          id,
          createdAt: created_at,
          seenAt: seen_at,
          agent,
          address,
          way,
          current: id === own,
        }))
    },
    closeOne(userId: number, id: string) {
      return store.run('delete from sessions where user_id = ? and id = ?', userId, id).changes > 0
    },
    close(token: string | undefined) {
      if (token) store.run('delete from sessions where id = ?', fingerprint(token))
    },
    closeAll(userId: number, except?: string) {
      store.run('delete from sessions where user_id = ? and id <> ?', userId, except ? fingerprint(except) : '')
    },
  }
}

export type Auth = ReturnType<typeof createAuth>
