import { createHash, timingSafeEqual } from 'node:crypto'
import type { CertificateView, HostView } from '../shared/types.ts'
import type { MachineWatch } from './machine.ts'
import type { Sampler } from './sampler.ts'

export const METRICS_KEY = 'metricsKey'
export const keyHash = (key: string) => createHash('sha256').update(key).digest('base64url')

export function mayRead(header: string | undefined, hash: string | null): boolean {
  if (!hash || !header?.startsWith('Bearer ')) return false
  return timingSafeEqual(Buffer.from(keyHash(header.slice(7))), Buffer.from(hash))
}

type Labels = Record<string, string>
const escape = (text: string) => text.replaceAll('\\', '\\\\').replaceAll('"', '\\"').replaceAll('\n', '\\n')
const line = (name: string, value: number, labels: Labels = {}) => {
  const inner = Object.entries(labels).map(([key, text]) => `${key}="${escape(text)}"`)
  return `${name}${inner.length > 0 ? `{${inner.join(',')}}` : ''} ${value}`
}

export interface MetricsWorld {
  version: string
  running: () => boolean
  hosts: () => HostView[]
  certificates: () => CertificateView[]
  sampler: Sampler
  machine: MachineWatch
}

export function metricsText({ version, running, hosts, certificates, sampler, machine }: MetricsWorld): string {
  const blocks: string[] = []
  const block = (name: string, type: 'gauge' | 'counter', help: string, lines: string[]) => {
    if (lines.length > 0) blocks.push(`# HELP ${name} ${help}\n# TYPE ${name} ${type}\n${lines.join('\n')}`)
  }
  const pulse = sampler.pulses().at(-1)
  const views = hosts()
  const proxies = views.filter(({ kind, enabled }) => kind === 'proxy' && enabled)
  const totals = sampler.totals()
  const now = machine.now()
  const answers = (id: number, labels: Labels) => {
    const sum = totals.get(id)
    return (['good', 'refused', 'failed'] as const).map((answer) =>
      line(id === 0 ? 'fairway_requests_total' : 'fairway_host_requests_total', sum?.[answer] ?? 0, { ...labels, answer }),
    )
  }

  block('fairway_info', 'gauge', 'Version of Fairway', [line('fairway_info', 1, { version })])
  block('fairway_up', 'gauge', 'Whether the proxy is running', [line('fairway_up', running() ? 1 : 0)])
  block('fairway_requests_total', 'counter', 'Requests since Fairway started, by answer', answers(0, {}))
  block('fairway_bytes_total', 'counter', 'Bytes in and out since Fairway started', [
    line('fairway_bytes_total', totals.get(0)?.bytes ?? 0),
  ])
  block('fairway_connections', 'gauge', 'Open connections', [line('fairway_connections', pulse?.connections ?? 0)])
  block('fairway_websockets', 'gauge', 'Open WebSockets', [line('fairway_websockets', sampler.openSockets())])
  block('fairway_proxy_busy_ratio', 'gauge', 'Share of time the proxy is busy', [
    line('fairway_proxy_busy_ratio', (pulse?.busy ?? 0) / 100),
  ])
  block(
    'fairway_host_up',
    'gauge',
    'Whether the target of a host answers',
    proxies.map(({ domains, state }) => line('fairway_host_up', state.tone === 'fail' ? 0 : 1, { host: domains[0]! })),
  )
  block(
    'fairway_host_requests_total',
    'counter',
    'Requests per host since Fairway started, by answer',
    proxies.flatMap(({ id, domains }) => answers(id, { host: domains[0]! })),
  )
  block(
    'fairway_host_websockets',
    'gauge',
    'Open WebSockets per host',
    proxies.map(({ id, domains }) => line('fairway_host_websockets', sampler.openSockets(id), { host: domains[0]! })),
  )
  block(
    'fairway_certificate_expiry_seconds',
    'gauge',
    'When a certificate expires, as a Unix time',
    certificates().flatMap(({ expiresAt, domains, id }) =>
      expiresAt === null
        ? []
        : [line('fairway_certificate_expiry_seconds', Math.floor(expiresAt / 1000), { id: String(id), domain: domains[0]! })],
    ),
  )
  if (now) {
    block('fairway_machine_cpu_ratio', 'gauge', 'CPU usage of the server', [line('fairway_machine_cpu_ratio', now.cpu)])
    block('fairway_machine_load1', 'gauge', 'Load average over one minute', [line('fairway_machine_load1', now.load)])
    block('fairway_machine_memory_bytes', 'gauge', 'Memory of the server', [
      line('fairway_machine_memory_bytes', now.memory.used, { state: 'used' }),
      line('fairway_machine_memory_bytes', now.memory.total, { state: 'total' }),
    ])
    if (now.disk)
      block('fairway_machine_disk_bytes', 'gauge', 'Disk that holds the data of Fairway', [
        line('fairway_machine_disk_bytes', now.disk.used, { state: 'used' }),
        line('fairway_machine_disk_bytes', now.disk.total, { state: 'total' }),
      ])
    if (now.heat !== null)
      block('fairway_machine_heat_celsius', 'gauge', 'Hottest sensor', [line('fairway_machine_heat_celsius', now.heat)])
  }
  return `${blocks.join('\n')}\n`
}
