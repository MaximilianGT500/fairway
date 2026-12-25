import { posix } from 'node:path'
import { pipeline, Readable } from 'node:stream'
import { createGunzip, inflateRawSync } from 'node:zlib'
import { ImportError, type Pems } from './found.ts'

const MOST = 256 * 1024 * 1024
const PEM = 256 * 1024
const DATABASE = /(?:^|\/)database\.sqlite$/
const CERTIFICATE = /(?:^|\/)(?:live|archive)\/npm-(\d+)\/(fullchain|privkey)\d*\.pem$/
const LIVE = /(?:^|\/)live\/npm-(\d+)\/(fullchain|privkey)\.pem$/
const HINT = 'Nimm die Datei database.sqlite oder ein Archiv als .tar oder .tar.gz'

class Bytes {
  readonly #source: AsyncIterator<Uint8Array>
  #waiting: Buffer = Buffer.alloc(0)

  constructor(source: AsyncIterable<Uint8Array>) {
    this.#source = source[Symbol.asyncIterator]()
  }

  async take(size: number): Promise<Buffer> {
    const parts = [this.#waiting]
    let length = this.#waiting.length
    while (length < size) {
      const { done, value } = await this.#source.next()
      if (done) break
      parts.push(Buffer.from(value))
      length += value.length
    }
    const all = Buffer.concat(parts)
    this.#waiting = all.subarray(size)
    return all.subarray(0, size)
  }

  async peek(size: number): Promise<Buffer> {
    const start = await this.take(size)
    this.#waiting = Buffer.concat([start, this.#waiting])
    return start
  }

  async skip(size: number) {
    for (let left = size; left > 0;) {
      const { length } = await this.take(Math.min(left, 1024 * 1024))
      if (length === 0) return
      left -= length
    }
  }
}

const field = (header: Buffer, from: number, length: number) =>
  header
    .subarray(from, from + length)
    .toString('utf8')
    .replace(/\0[\s\S]*$/, '')

interface Contents {
  database: Buffer
  pems: Pems
}

async function readTar(bytes: Bytes): Promise<Contents> {
  const files = new Map<string, Buffer>()
  const links = new Map<string, string>()
  let database: Buffer | null = null
  for (;;) {
    const header = await bytes.take(512)
    if (header.length < 512 || header[0] === 0) break
    const prefix = field(header, 257, 8) === 'ustar' ? field(header, 345, 155) : ''
    const name = posix.normalize(prefix ? `${prefix}/${field(header, 0, 100)}` : field(header, 0, 100))
    const size = Number.parseInt(field(header, 124, 12).trim() || '0', 8)
    if (Number.isNaN(size)) throw new ImportError('Das Archiv ist beschädigt')
    const type = String.fromCharCode(header[156]!)
    const link = field(header, 157, 100)
    const plain = type === '0' || type === '\0'
    if (CERTIFICATE.test(name) && type === '2') links.set(name, posix.join(posix.dirname(name), link))
    if (CERTIFICATE.test(name) && type === '1') links.set(name, posix.normalize(link))
    const padded = Math.ceil(size / 512) * 512
    if (plain && DATABASE.test(name) && !database) {
      if (size > MOST) throw new ImportError('Die Datenbank ist größer als 256 MB')
      database = (await bytes.take(padded)).subarray(0, size)
    } else if (plain && CERTIFICATE.test(name) && size <= PEM) files.set(name, (await bytes.take(padded)).subarray(0, size))
    else await bytes.skip(padded)
  }
  if (!database) throw new ImportError('In dem Archiv liegt keine database.sqlite')

  const pems: Pems = new Map()
  for (const name of [...files.keys(), ...links.keys()]) {
    const [, id, part] = LIVE.exec(name) ?? []
    if (!id) continue
    const content = files.get(name) ?? files.get(links.get(name) ?? '')
    if (!content) continue
    const pair = pems.get(Number(id)) ?? { chain: '', key: '' }
    pems.set(Number(id), { ...pair, [part === 'privkey' ? 'key' : 'chain']: content.toString('utf8') })
  }
  return { database, pems }
}

export async function readUpload(source: AsyncIterable<Uint8Array>): Promise<Contents> {
  let bytes = new Bytes(source)
  const start = await bytes.peek(2)
  if (start.length === 0) throw new ImportError('Die Datei ist leer')
  if (start[0] === 0x1f && start[1] === 0x8b) {
    const packed = bytes
    const chunks = async function* () {
      for (;;) {
        const part = await packed.take(256 * 1024)
        if (part.length === 0) return
        yield part
      }
    }
    bytes = new Bytes(pipeline(Readable.from(chunks()), createGunzip(), () => undefined))
  }
  try {
    const head = await bytes.peek(512)
    if (head.subarray(0, 15).toString('latin1') === 'SQLite format 3') {
      const database = await bytes.take(MOST + 1)
      if (database.length > MOST) throw new ImportError('Die Datenbank ist größer als 256 MB')
      return { database, pems: new Map() }
    }
    if (field(head, 257, 5) === 'ustar') return await readTar(bytes)
  } catch (error) {
    if (error instanceof ImportError) throw error
    throw new ImportError('Das Archiv ist beschädigt')
  }
  throw new ImportError(`Damit kann Fairway nichts anfangen. ${HINT}`)
}

export function unzip(bytes: Buffer): Map<string, string> {
  const files = new Map<string, string>()
  const end = bytes.lastIndexOf(Buffer.from('PK\x05\x06', 'latin1'))
  if (end < 0) return files
  let at = bytes.readUInt32LE(end + 16)
  for (let left = bytes.readUInt16LE(end + 10); left > 0; left -= 1) {
    const method = bytes.readUInt16LE(at + 10)
    const size = bytes.readUInt32LE(at + 20)
    const [name, extra, comment] = [28, 30, 32].map((offset) => bytes.readUInt16LE(at + offset)) as [number, number, number]
    const local = bytes.readUInt32LE(at + 42)
    const begin = local + 30 + bytes.readUInt16LE(local + 26) + bytes.readUInt16LE(local + 28)
    const content = bytes.subarray(begin, begin + size)
    if (size <= PEM)
      files.set(
        bytes.subarray(at + 46, at + 46 + name).toString('utf8'),
        (method === 0 ? content : inflateRawSync(content, { maxOutputLength: PEM })).toString('utf8'),
      )
    at += 46 + name + extra + comment
  }
  return files
}
