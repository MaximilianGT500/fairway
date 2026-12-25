import { BlockList, isIP } from 'node:net'

export interface Network {
  text: string
  address: string
  family: 'ipv4' | 'ipv6'
  prefix: number
  holds: BlockList
}

export function parseNetwork(text: string): Network | null {
  const [address = '', length, ...rest] = text.trim().toLowerCase().split('/')
  const version = isIP(address)
  if (version === 0 || address.includes('%') || rest.length > 0) return null
  const room = version === 4 ? 32 : 128
  const prefix = length === undefined ? room : /^\d{1,3}$/.test(length) ? Number(length) : room + 1
  if (prefix > room) return null
  const family = version === 4 ? 'ipv4' : 'ipv6'
  const holds = new BlockList()
  holds.addSubnet(address, prefix, family)
  return { text: `${address}/${prefix}`, address, family, prefix, holds }
}

export const covers = (outer: Network, inner: Network) =>
  outer.family === inner.family && outer.prefix <= inner.prefix && outer.holds.check(inner.address, inner.family)

export function networkMasks(lists: { slot: number; networks: string[] }[]): Map<string, string> {
  const entries = lists.flatMap(({ slot, networks }) =>
    networks.flatMap((text) => {
      const network = parseNetwork(text)
      return network ? [{ network, bit: 1n << BigInt(slot) }] : []
    }),
  )
  return new Map(
    entries.map(({ network }) => [
      network.text,
      entries.reduce((mask, entry) => (covers(entry.network, network) ? mask | entry.bit : mask), 0n).toString(),
    ]),
  )
}
