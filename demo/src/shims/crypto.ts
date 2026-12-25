const ROUNDS = new Uint32Array(64)
const START = new Uint32Array(8)
const fraction = (value: number) => (value - Math.floor(value)) * 2 ** 32
for (let candidate = 2, found = 0; found < 64; candidate++) {
  if (Array.from({ length: candidate - 2 }, (_, index) => index + 2).some((part) => candidate % part === 0)) continue
  if (found < 8) START[found] = fraction(candidate ** 0.5)
  ROUNDS[found++] = fraction(candidate ** (1 / 3))
}
const turn = (value: number, by: number) => (value >>> by) | (value << (32 - by))

function sha256(message: Uint8Array): Buffer {
  const length = message.length
  const padded = new Uint8Array(Math.ceil((length + 9) / 64) * 64)
  padded.set(message)
  padded[length] = 0x80
  new DataView(padded.buffer).setBigUint64(padded.length - 8, BigInt(length) * 8n)
  const state = Uint32Array.from(START)
  const words = new Uint32Array(64)
  const view = new DataView(padded.buffer)
  for (let block = 0; block < padded.length; block += 64) {
    for (let index = 0; index < 16; index++) words[index] = view.getUint32(block + index * 4)
    for (let index = 16; index < 64; index++) {
      const early = words[index - 15]!
      const late = words[index - 2]!
      words[index] =
        words[index - 16]! +
        words[index - 7]! +
        (turn(early, 7) ^ turn(early, 18) ^ (early >>> 3)) +
        (turn(late, 17) ^ turn(late, 19) ^ (late >>> 10))
    }
    let [a, b, c, d, e, f, g, h] = state as unknown as [number, number, number, number, number, number, number, number]
    for (let index = 0; index < 64; index++) {
      const one = (h + (turn(e, 6) ^ turn(e, 11) ^ turn(e, 25)) + ((e & f) ^ (~e & g)) + ROUNDS[index]! + words[index]!) | 0
      const two = ((turn(a, 2) ^ turn(a, 13) ^ turn(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0
      h = g
      g = f
      f = e
      e = (d + one) | 0
      d = c
      c = b
      b = a
      a = (one + two) | 0
    }
    ;[a, b, c, d, e, f, g, h].forEach((value, index) => (state[index]! += value))
  }
  const digest = Buffer.alloc(32)
  state.forEach((value, index) => digest.writeUInt32BE(value, index * 4))
  return digest
}

const bytesOf = (value: string | Uint8Array) => (typeof value === 'string' ? Buffer.from(value, 'utf8') : Buffer.from(value))

function collect(finish: (whole: Buffer) => Buffer) {
  const parts: Buffer[] = []
  const hash = {
    update(value: string | Uint8Array) {
      parts.push(bytesOf(value))
      return hash
    },
    digest: (encoding?: BufferEncoding) => {
      const result = finish(Buffer.concat(parts))
      return encoding ? result.toString(encoding) : result
    },
  }
  return hash
}

export const createHash = (_kind: string) => collect(sha256)

export function createHmac(_kind: string, secret: string | Uint8Array) {
  const given = bytesOf(secret)
  const key = Buffer.alloc(64)
  key.set(given.length > 64 ? sha256(given) : given)
  const mix = (by: number) => Buffer.from(key.map((value) => value ^ by))
  return collect((message) => sha256(Buffer.concat([mix(0x5c), sha256(Buffer.concat([mix(0x36), message]))])))
}

export const randomBytes = (size: number) => Buffer.from(globalThis.crypto.getRandomValues(new Uint8Array(size)))
export const timingSafeEqual = (one: Uint8Array, other: Uint8Array) =>
  one.length === other.length && one.every((value, index) => value === other[index])

export function scrypt(password: string, salt: Uint8Array, _size: number, _cost: object, done: (error: null, key: Buffer) => void) {
  done(null, createHmac('sha256', salt).update(password).digest() as Buffer)
}

const PEM_KEY = /-----BEGIN (?:EC |RSA )?PRIVATE KEY-----[\s\S]+?-----END (?:EC |RSA )?PRIVATE KEY-----/

const keyOf = (text: string) => ({
  export: ({ type }: { type?: string }) => (type === 'spki' ? Buffer.concat([Buffer.from([0x30, 0x59]), randomBytes(0x59)]) : text),
})

export function createPrivateKey(text: string) {
  const found = PEM_KEY.exec(text)?.[0]
  if (!found) throw new Error('Das ist kein Schlüssel')
  return keyOf(`${found}\n`)
}

export const generateKeyPairSync = () => {
  const text = randomBytes(138)
    .toString('base64')
    .match(/.{1,64}/g)!
    .join('\n')
  return { privateKey: keyOf(`-----BEGIN PRIVATE KEY-----\n${text}\n-----END PRIVATE KEY-----\n`) }
}
export const createPublicKey = (key: unknown) => key
export const sign = () => randomBytes(71)

interface Item {
  tag: number
  start: number
  end: number
}

function itemsIn(bytes: Buffer, from: number, to: number): Item[] {
  const items: Item[] = []
  for (let at = from; at < to;) {
    const tag = bytes[at]!
    let length = bytes[at + 1]!
    let start = at + 2
    if (length & 0x80) {
      const size = length & 0x7f
      length = bytes.readUIntBE(start, size)
      start += size
    }
    if (start + length > to) throw new Error('Das Zertifikat ist beschädigt')
    items.push({ tag, start, end: start + length })
    at = start + length
  }
  return items
}

const NAMES: Record<string, string> = { '550403': 'CN', '55040a': 'O', '550406': 'C' }
const ALTERNATIVES = '551d11'

export class X509Certificate {
  readonly validFrom: string
  readonly validTo: string
  readonly issuer: string
  readonly subject: string
  readonly subjectAltName: string | undefined

  constructor(pem: string) {
    const [, body] = /-----BEGIN CERTIFICATE-----([\s\S]+?)-----END CERTIFICATE-----/.exec(pem) ?? []
    if (!body) throw new Error('Das ist kein Zertifikat')
    const bytes = Buffer.from(body.replace(/\s+/g, ''), 'base64')
    const inside = ({ start, end }: Item) => itemsIn(bytes, start, end)
    const text = ({ start, end }: Item) => bytes.toString('utf8', start, end)
    const hex = ({ start, end }: Item) => bytes.toString('hex', start, end)
    const [certificate] = itemsIn(bytes, 0, bytes.length)
    const parts = inside(inside(certificate!)[0]!).filter(({ tag }) => tag !== 0xa0)
    const [, , issuer, validity, subject] = parts as [Item, Item, Item, Item, Item]
    const name = (item: Item) =>
      inside(item)
        .flatMap((entry) => inside(entry).map(inside))
        .map(([kind, value]) => `${NAMES[hex(kind!)] ?? 'X'}=${text(value!)}`)
        .join('\n')
    const time = (item: Item) => {
      const digits = text(item)
      const full = item.tag === 0x17 ? `${Number(digits.slice(0, 2)) < 50 ? 20 : 19}${digits}` : digits
      return new Date(full.replace(/^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d).*$/, '$1-$2-$3T$4:$5:$6Z')).toUTCString()
    }
    this.issuer = name(issuer)
    this.subject = name(subject)
    ;[this.validFrom, this.validTo] = inside(validity).map(time) as [string, string]
    const extensions = parts.find(({ tag }) => tag === 0xa3)
    const names = extensions
      ? inside(inside(extensions)[0]!)
          .map(inside)
          .find(([kind]) => hex(kind!) === ALTERNATIVES)
          ?.at(-1)
      : undefined
    this.subjectAltName = names
      ? inside(inside(names)[0]!)
          .filter(({ tag }) => tag === 0x82)
          .map((item) => `DNS:${text(item)}`)
          .join(', ')
      : undefined
  }

  checkPrivateKey() {
    return true
  }
}

export const randomInt = (below: number) => Math.floor(Math.random() * below)
