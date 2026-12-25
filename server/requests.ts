import { isIPv6 } from 'node:net'
import type { Reason, RequestLine } from '../shared/types.ts'
import { hostOf } from './proxy/plan.ts'

const HIDDEN = 'x'

const known = (value: string | undefined) => (value === undefined || value === '-' ? '' : value)

const visitorOf = (value: string | undefined) => {
  if (!value?.startsWith('~')) return known(value)
  const start = value.slice(1)
  return isIPv6(start) ? `${start.replace(/:0$/, ':')}${HIDDEN}` : start.replace(/\d+$/, HIDDEN)
}

export const networkStart = (client: string) =>
  client.endsWith(HIDDEN) ? `${client.slice(0, -HIDDEN.length)}${client.includes(':') ? '' : '0'}` : client

export function parseRequests(text: string): RequestLine[] {
  return text
    .split('\n')
    .flatMap((line): RequestLine[] => {
      const [at = '', status, ms, size, client, protocol, method, site, host, why, ...rest] = line.replace(/^<\d+>/, '').split(' ')
      if (!/^\d{12,}$/.test(at) || rest.length === 0) return []
      const address = rest.join(' ')
      const path = /^https?:\/\/[^/]+(.*)$/.exec(address)?.[1] ?? address
      return [
        {
          at: Number(at),
          status: Number(status),
          ms: Number(ms),
          bytes: Number(size),
          client: visitorOf(client),
          protocol: known(protocol),
          method: known(method),
          host: known(host),
          path: known(path),
          hostId: hostOf(site),
          reason: (known(why) || null) as Reason | null,
        },
      ]
    })
    .toReversed()
}
