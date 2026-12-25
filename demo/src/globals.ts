import { Buffer as Bytes } from 'buffer'

const url = (text: string) => text.replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
const plain = (text: string) => text.replaceAll('-', '+').replaceAll('_', '/')
const print = Bytes.prototype.toString
const from = Bytes.from.bind(Bytes) as (...args: unknown[]) => Bytes

Bytes.prototype.toString = function toString(this: Bytes, encoding?: BufferEncoding, start?: number, end?: number) {
  return encoding === 'base64url' ? url(print.call(this, 'base64', start, end)) : print.call(this, encoding, start, end)
}
Object.assign(Bytes, {
  from: (value: unknown, encoding?: unknown, length?: unknown) =>
    encoding === 'base64url' ? from(plain(String(value)), 'base64') : from(value, encoding, length),
})

Object.assign(globalThis, { Buffer: Bytes, process: { env: {} } })
Object.defineProperty(Number.prototype, 'unref', { value: Number.prototype.valueOf })
