import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto'
import type { Store } from '../store.ts'

const STEP = 30
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
const EASY = 'abcdefghjkmnpqrstuvwxyz23456789'
const CODES = 8

export function base32(bytes: Uint8Array): string {
  let bits = 0
  let value = 0
  let text = ''
  for (const byte of bytes) {
    value = ((value << 8) | byte) & 0xffff
    bits += 8
    while (bits >= 5) {
      bits -= 5
      text += LETTERS[(value >>> bits) & 31]
    }
  }
  return bits > 0 ? text + LETTERS[(value << (5 - bits)) & 31] : text
}

export function fromBase32(text: string): Buffer {
  const bytes: number[] = []
  let bits = 0
  let value = 0
  for (const letter of text.toUpperCase().replace(/[^A-Z2-7]/g, '')) {
    value = ((value << 5) | LETTERS.indexOf(letter)) & 0xffff
    bits += 5
    if (bits >= 8) {
      bits -= 8
      bytes.push((value >>> bits) & 255)
    }
  }
  return Buffer.from(bytes)
}

export function codeAt(secret: string, step: number): string {
  const counter = Buffer.alloc(8)
  counter.writeBigUInt64BE(BigInt(step))
  const digest = createHmac('sha1', fromBase32(secret)).update(counter).digest()
  const offset = digest[digest.length - 1]! & 15
  return String((digest.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, '0')
}

const same = (one: string, other: string) => one.length === other.length && timingSafeEqual(Buffer.from(one), Buffer.from(other))
const hashOf = (code: string) => createHash('sha256').update(code).digest('base64url')
const plain = (code: string) => code.toLowerCase().replace(/[^a-z0-9]/g, '')

export const freshSecret = () => base32(randomBytes(20))

export const addressOf = (secret: string, email: string) =>
  `otpauth://totp/${encodeURIComponent(`Fairway:${email}`)}?secret=${secret}&issuer=Fairway&algorithm=SHA1&digits=6&period=${STEP}`

export function matchingStep(secret: string, code: string, after = 0, now = Date.now()): number | null {
  const wanted = code.replace(/\s/g, '')
  if (!/^\d{6}$/.test(wanted)) return null
  const current = Math.floor(now / 1000 / STEP)
  return [current, current - 1, current + 1].find((step) => step > after && same(codeAt(secret, step), wanted)) ?? null
}

export function createSecond(store: Store, now = Date.now) {
  const renew = (userId: number): string[] => {
    const codes = Array.from({ length: CODES }, () => Array.from({ length: 10 }, () => EASY[randomInt(EASY.length)]).join(''))
    store.run('delete from codes where user_id = ?', userId)
    for (const code of codes) store.run('insert into codes (user_id, hash) values (?, ?)', userId, hashOf(code))
    return codes.map((code) => `${code.slice(0, 5)}-${code.slice(5)}`)
  }
  return {
    renew,
    left: (userId: number) => store.one<{ count: number }>('select count(*) as count from codes where user_id = ?', userId)?.count ?? 0,
    turnOn(userId: number, secret: string, step: number): string[] {
      store.run('update users set second = ?, second_step = ? where id = ?', secret, step, userId)
      return renew(userId)
    },
    turnOff(userId: number) {
      store.run('update users set second = null, second_step = 0 where id = ?', userId)
      store.run('delete from codes where user_id = ?', userId)
    },
    check(userId: number, code: string): 'app' | 'code' | null {
      const row = store.one<{ second: string | null; second_step: number }>('select second, second_step from users where id = ?', userId)
      if (!row?.second) return null
      const step = matchingStep(row.second, code, row.second_step, now())
      if (step !== null) {
        store.run('update users set second_step = ? where id = ?', step, userId)
        return 'app'
      }
      const used = plain(code)
      if (used.length !== 10) return null
      return store.run('delete from codes where user_id = ? and hash = ?', userId, hashOf(used)).changes > 0 ? 'code' : null
    },
  }
}

export type Second = ReturnType<typeof createSecond>
