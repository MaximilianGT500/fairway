import { createPublicKey, generateKeyPairSync, randomBytes, sign, type KeyObject } from 'node:crypto'

const OID = {
  commonName: '2.5.4.3',
  subjectAltName: '2.5.29.17',
  extensionRequest: '1.2.840.113549.1.9.14',
  ecdsaWithSha256: '1.2.840.10045.4.3.2',
} as const

function wrap(tag: number, ...parts: Uint8Array[]): Buffer {
  const body = Buffer.concat(parts)
  if (body.length < 128) return Buffer.concat([Buffer.from([tag, body.length]), body])
  const length = Buffer.from(body.length.toString(16).padStart(body.length > 0xffff ? 6 : body.length > 0xff ? 4 : 2, '0'), 'hex')
  return Buffer.concat([Buffer.from([tag, 0x80 | length.length]), length, body])
}

const sequence = (...parts: Uint8Array[]) => wrap(0x30, ...parts)
const set = (...parts: Uint8Array[]) => wrap(0x31, ...parts)
const octets = (...parts: Uint8Array[]) => wrap(0x04, ...parts)
const bits = (part: Uint8Array) => wrap(0x03, Buffer.from([0]), part)
export function integer(value: Buffer): Buffer {
  const start = value.findIndex((byte) => byte !== 0)
  const short = start < 0 ? Buffer.from([0]) : value.subarray(start)
  return wrap(0x02, short[0]! & 0x80 ? Buffer.concat([Buffer.from([0]), short]) : short)
}
const text = (value: string) => wrap(0x0c, Buffer.from(value, 'utf8'))
const time = (value: Date) => wrap(0x17, Buffer.from(`${value.toISOString().replace(/[-:T]/g, '').slice(2, 14)}Z`))

function oid(value: string): Buffer {
  const [first = 0, second = 0, ...rest] = value.split('.').map(Number)
  const bytes = [first * 40 + second]
  for (const part of rest) {
    const group = [part & 0x7f]
    for (let left = part >>> 7; left > 0; left >>>= 7) group.unshift((left & 0x7f) | 0x80)
    bytes.push(...group)
  }
  return wrap(0x06, Buffer.from(bytes))
}

const names = (domains: string[]) => sequence(...domains.map((domain) => wrap(0x82, Buffer.from(domain, 'ascii'))))
const subject = (name: string) => (name.length > 64 ? sequence() : sequence(set(sequence(oid(OID.commonName), text(name)))))
const alternatives = (domains: string[]) => sequence(sequence(oid(OID.subjectAltName), octets(names(domains))))
const algorithm = sequence(oid(OID.ecdsaWithSha256))
const publicPart = (key: KeyObject) => createPublicKey(key).export({ type: 'spki', format: 'der' })
const signed = (body: Buffer, key: KeyObject) => sequence(body, algorithm, bits(sign('sha256', body, key)))

export const freshKey = () => generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey

export const keyText = (key: KeyObject) => String(key.export({ type: 'pkcs8', format: 'pem' }))

export function certificateRequest(domains: string[], key: KeyObject): Buffer {
  const wishes = wrap(0xa0, sequence(oid(OID.extensionRequest), set(alternatives(domains))))
  return signed(sequence(integer(Buffer.from([0])), sequence(), publicPart(key), wishes), key)
}

export function selfSigned(domains: string[], days: number, now = new Date()): string {
  const key = freshKey()
  const name = subject(domains[0]!)
  const body = sequence(
    wrap(0xa0, integer(Buffer.from([2]))),
    integer(randomBytes(16)),
    algorithm,
    name,
    sequence(time(new Date(now.getTime() - 60 * 60 * 1000)), time(new Date(now.getTime() + days * 24 * 60 * 60 * 1000))),
    name,
    publicPart(key),
    wrap(0xa3, alternatives(domains)),
  )
  const lines = signed(body, key)
    .toString('base64')
    .match(/.{1,64}/g)!
    .join('\n')
  return `-----BEGIN CERTIFICATE-----\n${lines}\n-----END CERTIFICATE-----\n${keyText(key)}`
}
