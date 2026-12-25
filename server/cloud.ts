import { BlockList, isIP } from 'node:net'
import type { Host, Note, RequestLine } from '../shared/types.ts'
import type { Control } from './control.ts'
import { parseNetwork } from './proxy/networks.ts'
import { networkStart, parseRequests } from './requests.ts'
import type { Store } from './store.ts'

const HOUR = 3600 * 1000
const DAY = 24 * HOUR
const FRESH = 30 * 1000
const ENOUGH = 5
const KEY = 'clouds'

const LISTS = [
  { url: 'https://www.cloudflare.com/ips-v4', family: 'ipv4', least: 5, broadest: 11 },
  { url: 'https://www.cloudflare.com/ips-v6', family: 'ipv6', least: 3, broadest: 28 },
] as const

export const CLOUDFLARE = `
  103.21.244.0/22 103.22.200.0/22 103.31.4.0/22 104.16.0.0/13 104.24.0.0/14 108.162.192.0/18 131.0.72.0/22 141.101.64.0/18
  162.158.0.0/15 172.64.0.0/13 173.245.48.0/20 188.114.96.0/20 190.93.240.0/20 197.234.240.0/22 198.41.128.0/17
  2400:cb00::/32 2405:8100::/32 2405:b500::/32 2606:4700::/32 2803:f800::/32 2a06:98c0::/29 2c0f:f248::/32
`
  .trim()
  .split(/\s+/)

export function readList(text: string, { family, least, broadest }: Omit<(typeof LISTS)[number], 'url'>): string[] {
  const networks = text.split(/\s+/).filter(Boolean).map(parseNetwork)
  const usable = networks.flatMap((network) => (network?.family === family && network.prefix >= broadest ? [network.text] : []))
  if (usable.length < networks.length || usable.length < least || usable.length > 200) throw new Error('Die Liste ist nicht lesbar')
  return usable
}

const saved = (store: Pick<Store, 'known'>) =>
  JSON.parse(store.known(KEY) ?? '{"at":0,"networks":null}') as { at: number; networks: string[] | null }

export const cloudNetworks = (store: Pick<Store, 'known'>) => saved(store).networks ?? CLOUDFLARE

export type CloudState = 'missed' | 'bypassed'

export function cloudStates(lines: RequestLine[], hosts: Pick<Host, 'id' | 'cloudflare'>[], networks: string[]): Map<number, CloudState> {
  const list = new BlockList()
  for (const text of networks) {
    const network = parseNetwork(text)
    if (network) list.addSubnet(network.address, network.prefix, network.family)
  }
  const through = ({ client }: RequestLine) => {
    const address = networkStart(client)
    return isIP(address) > 0 && list.check(address, isIP(address) === 6 ? 'ipv6' : 'ipv4')
  }
  return new Map(
    hosts.flatMap(({ id, cloudflare }): [number, CloudState][] => {
      const own = lines.filter(({ hostId, client }) => hostId === id && client !== '')
      if (own.length < ENOUGH) return []
      if (cloudflare === 'off') return own.filter(through).length > own.length / 2 ? [[id, 'missed']] : []
      return cloudflare === 'only' && own.every(({ reason }) => reason === 'direct') ? [[id, 'bypassed']] : []
    }),
  )
}

const ADVICE: Record<CloudState, string> = {
  missed: 'Die Besucher kommen über Cloudflare, Fairway sieht nur dessen Adressen. Schalte beim Host Cloudflare ein',
  bypassed: 'Kein Besucher kommt über Cloudflare, also weist Fairway alle ab. Steht der DNS-Eintrag dort auf Proxied?',
}

export interface CloudWorld {
  store: Store
  control: Pick<Control, 'hosts' | 'inLine' | 'sync'>
  ask: (command: string) => Promise<string>
  fetch?: typeof globalThis.fetch
}

export function createClouds({ store, control, ask, fetch = globalThis.fetch }: CloudWorld) {
  let nextTry = 0
  let failed = false
  let looked = 0
  let states = new Map<number, CloudState>()
  const wanted = () => control.hosts().some(({ enabled, cloudflare }) => enabled && cloudflare !== 'off')

  return {
    async care(now = Date.now()) {
      if (!wanted() || now < nextTry || now < saved(store).at + DAY) return
      try {
        const lists = await Promise.all(
          LISTS.map(async (list) => {
            const answer = await fetch(list.url, { signal: AbortSignal.timeout(15_000) })
            if (!answer.ok) throw new Error(`Antwort ${answer.status}`)
            return readList(await answer.text(), list)
          }),
        )
        const networks = lists.flat().toSorted()
        await control.inLine(() => store.keep(KEY, JSON.stringify({ at: now, networks })))
        failed = false
        await control.sync()
      } catch (error) {
        nextTry = now + HOUR
        if (!failed)
          console.error(
            `Die Netze von Cloudflare sind gerade nicht abrufbar, Fairway nimmt die letzten bekannten: ${(error as Error).message}`,
          )
        failed = true
      }
    },
    async notes(now = Date.now()): Promise<Note[]> {
      const hosts = control.hosts().filter(({ enabled }) => enabled)
      if (now > looked + FRESH) {
        looked = now
        states = cloudStates(parseRequests(await ask('show events requests').catch(() => '')), hosts, cloudNetworks(store))
      }
      return hosts.flatMap(({ id, domains, cloudflare }): Note[] => {
        const state = states.get(id)
        if (!state || (state === 'missed') !== (cloudflare === 'off')) return []
        return [{ tone: 'wait', title: domains[0]!, detail: ADVICE[state], to: '/hosts', open: String(id) }]
      })
    },
  }
}

export type Clouds = ReturnType<typeof createClouds>
