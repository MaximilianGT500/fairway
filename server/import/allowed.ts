import { isIPv4 } from 'node:net'
import { parseNetwork, type Network } from '../proxy/networks.ts'

type Range = [from: bigint, to: bigint]
type Family = Network['family']

const WIDTH: Record<Family, number> = { ipv4: 32, ipv6: 128 }
const EVERYWHERE = ['0.0.0.0/0', '::/0']

function toNumber(address: string): bigint {
  if (isIPv4(address)) return address.split('.').reduce((sum, part) => sum * 256n + BigInt(part), 0n)
  const plain = address.replace(/(\d+)\.(\d+)\.(\d+)\.(\d+)$/, (_, ...parts: string[]) => {
    const [a, b, c, d] = parts.slice(0, 4).map(Number) as [number, number, number, number]
    return `${(a * 256 + b).toString(16)}:${(c * 256 + d).toString(16)}`
  })
  const [left = '', right] = plain.split('::')
  const head = left.split(':').filter(Boolean)
  const tail = (right ?? '').split(':').filter(Boolean)
  const middle = Array.from({ length: right === undefined ? 0 : 8 - head.length - tail.length }, () => '0')
  return [...head, ...middle, ...tail].reduce((sum, part) => sum * 65536n + BigInt(`0x${part}`), 0n)
}

function toText(value: bigint, family: Family): string {
  if (family === 'ipv4') return [24n, 16n, 8n, 0n].map((shift) => (value >> shift) & 255n).join('.')
  const groups = Array.from({ length: 8 }, (_, index) => ((value >> BigInt(112 - index * 16)) & 0xffffn).toString(16))
  return new URL(`http://[${groups.join(':')}]`).hostname.slice(1, -1)
}

function rangeOf({ address, family, prefix }: Network): Range {
  const size = 1n << BigInt(WIDTH[family] - prefix)
  const from = (toNumber(address) / size) * size
  return [from, from + size - 1n]
}

const cut = (ranges: Range[], [from, to]: Range): Range[] =>
  ranges.flatMap(([start, end]): Range[] =>
    to < start || from > end
      ? [[start, end]]
      : [...(start < from ? [[start, from - 1n] as Range] : []), ...(end > to ? [[to + 1n, end] as Range] : [])],
  )

function networksIn([from, to]: Range, family: Family): string[] {
  const networks: string[] = []
  for (let start = from; start <= to;) {
    let bits = 0
    while (bits < WIDTH[family] && start % (1n << BigInt(bits + 1)) === 0n && start + (1n << BigInt(bits + 1)) - 1n <= to) bits += 1
    networks.push(`${toText(start, family)}/${WIDTH[family] - bits}`)
    start += 1n << BigInt(bits)
  }
  return networks
}

export function allowedNetworks(rules: { address: string; allow: boolean }[]): string[] {
  const steps = rules.flatMap(({ address, allow }) =>
    (address === 'all' ? EVERYWHERE : [address]).flatMap((text) => {
      const network = parseNetwork(text)
      return network ? [{ network, allow }] : []
    }),
  )
  const allowed = steps.flatMap(({ network, allow }, index) => {
    if (!allow) return []
    const before = steps.slice(0, index).filter((step) => !step.allow && step.network.family === network.family)
    const whole = rangeOf(network)
    const left = before.reduce((ranges, step) => cut(ranges, rangeOf(step.network)), [whole])
    return left.length === 1 && left[0]![0] === whole[0] && left[0]![1] === whole[1]
      ? [network.text]
      : left.flatMap((range) => networksIn(range, network.family))
  })
  return [...new Set(allowed)]
}
