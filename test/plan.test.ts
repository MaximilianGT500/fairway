import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CLOUDFLARE } from '../server/cloud.ts'
import { recentEnough } from '../server/proxy/engine.ts'
import { networkMasks, parseNetwork } from '../server/proxy/networks.ts'
import { configText, planFor, quote, type Wishes } from '../server/proxy/plan.ts'
import { DEFAULT_SETTINGS } from '../server/store.ts'
import type { Host } from '../shared/types.ts'
import { proxyHost } from './welt.ts'

const host = (id: number, domains: string[], more: Partial<Host> = {}): Host => ({
  ...proxyHost(domains, 3000, more),
  id,
  createdAt: 0,
  changedAt: 0,
  ...more,
})

const wishes = (more: Partial<Wishes> = {}): Wishes => ({
  hosts: [],
  streams: [],
  access: [],
  certificates: new Map(),
  challenges: new Map(),
  settings: DEFAULT_SETTINGS,
  bans: [],
  clouds: CLOUDFLARE,
  crawlers: new Map(),
  loginKey: 'c2NobHVlc3NlbA==',
  passKey: 'cHJ1ZWZ1bmc=',
  probeName: 'probe.example',
  ...more,
})

const around = {
  folder: '/daten',
  httpPort: 80,
  httpsPort: 443,
  ipv6: true,
  hotMemory: 1048576,
  resolve: (name: string) => (name === 'unbekannt' ? null : name === 'shop' ? '172.18.0.5' : name),
}

test('ein einfacher Host nimmt den kurzen Weg, ein geschützter den langen', () => {
  const { servers, maps } = planFor(
    wishes({ hosts: [host(1, ['a.example.com']), host(2, ['b.example.com'], { blockAttacks: true })] }),
    around,
  )
  assert.match(maps.hosts.get('a.example.com')!, /^p1\.\.0\./)
  assert.match(maps.hosts.get('b.example.com')!, /^g2\.x\.0\./)
  assert.ok([...servers.keys()].some((name) => name.startsWith('targets/p1.')))
  assert.ok([...servers.keys()].some((name) => name.startsWith('guarded/g2.')))
})

test('Cloudflare und Datenschutz lassen einen einfachen Host auf dem kurzen Weg', () => {
  const more = { cloudflare: 'only', log: 'off' } as const
  const { maps, base } = planFor(wishes({ hosts: [host(1, ['a.example.com'], more), host(2, ['b.example.com'], { log: 'full' })] }), around)
  assert.match(maps.hosts.get('a.example.com')!, /^p1\.gqN\.0\./)
  assert.match(maps.hosts.get('b.example.com')!, /^p2\.\.0\./)
  assert.equal(maps.clouds.size, CLOUDFLARE.length)
  assert.match(base, /cf-connecting-ip/)
  const { base: without } = planFor(wishes({ hosts: [host(1, ['a.example.com'], { ...more, enabled: false })] }), around)
  assert.doesNotMatch(without, /cf-connecting-ip|txn\.client/)
})

test('Platzhalter und Pfade landen in ihren eigenen Karten', () => {
  const { maps } = planFor(
    wishes({
      hosts: [host(7, ['*.example.com'], { paths: [{ path: '/api', scheme: 'http', host: '10.0.0.9', port: 81, verify: false }] })],
    }),
    around,
  )
  assert.match(maps.wildcards.get('example.com')!, /^g7\.l\./)
  assert.match(maps.paths.get('g7/api')!, /^g7\.l\./)
  assert.notEqual(maps.paths.get('g7/api'), maps.wildcards.get('example.com'))
})

test('Immer HTTPS gilt erst, wenn jede Domain ein Zertifikat hat', () => {
  const secured = host(1, ['a.example.com', 'b.example.com'], { https: 'auto', forceHttps: true, hsts: 'host' })
  const partly = new Map([['1.pem', { pem: '', names: ['a.example.com'] }]])
  const fully = new Map([['1.pem', { pem: '', names: ['a.example.com', 'b.example.com'] }]])
  assert.match(planFor(wishes({ hosts: [secured], certificates: partly }), around).maps.hosts.get('a.example.com')!, /^p1\.\.0/)
  assert.match(planFor(wishes({ hosts: [secured], certificates: fully }), around).maps.hosts.get('a.example.com')!, /^g1\.th\.0/)
})

test('ein unbekannter Name bekommt keinen Server und landet nie bei einem fremden Ziel', () => {
  const { servers, maps } = planFor(
    wishes({ hosts: [host(1, ['a.example.com'], { target: { scheme: 'http', host: 'unbekannt', port: 80, verify: false } })] }),
    around,
  )
  assert.ok(![...servers.keys()].some((name) => name.includes(maps.hosts.get('a.example.com')!)))
  assert.ok([...servers.values()].every((line) => line.includes('weight 0')))
})

test('neue Hosts ändern nur Karten und Server, nicht das Grundgerüst', () => {
  const before = planFor(wishes({ hosts: [host(1, ['a.example.com'])] }), around)
  const after = planFor(wishes({ hosts: [host(1, ['a.example.com']), host(2, ['b.example.com'], { blockAttacks: true })] }), around)
  assert.equal(before.base, after.base)
  assert.deepEqual(before.backends, after.backends)
})

test('ausgeschaltete Hosts verschwinden aus dem Proxy', () => {
  const { maps } = planFor(wishes({ hosts: [host(1, ['a.example.com'], { enabled: false })] }), around)
  assert.equal(maps.hosts.has('a.example.com'), false)
})

test('der Schlüssel für Anmeldungen steht nur einmal in der Konfiguration', () => {
  const text = configText(planFor(wishes(), around))
  assert.equal(text.split('c2NobHVlc3NlbA==').length, 2)
})

test('Anführungszeichen, Schrägstriche und Dollar brechen nicht aus', () => {
  assert.equal(quote('a"b\\c$d'), '"a\\"b\\\\c\\$d"')
})

test('Netze werden geprüft und vereinheitlicht', () => {
  assert.equal(parseNetwork('203.0.113.7')?.text, '203.0.113.7/32')
  assert.equal(parseNetwork('2001:DB8::/32')?.text, '2001:db8::/32')
  for (const wrong of ['203.0.113.0/33', '203.0.113', 'quatsch', '203.0.113.0/24/3', '', 'fe80::1%eth0'])
    assert.equal(parseNetwork(wrong), null, wrong)
})

test('ein kleines Netz gehört auch zu den Listen der großen', () => {
  const masks = networkMasks([
    { slot: 0, networks: ['10.0.0.0/8'] },
    { slot: 1, networks: ['10.1.0.0/16', '192.0.2.0/24'] },
    { slot: 2, networks: ['0.0.0.0/0'] },
    { slot: 3, networks: ['::/0'] },
  ])
  assert.deepEqual(Object.fromEntries(masks), { '10.0.0.0/8': '5', '10.1.0.0/16': '7', '192.0.2.0/24': '6', '0.0.0.0/0': '4', '::/0': '8' })
})

test('Ziele mit HTTPS werden auch verschlüsselt geprüft', () => {
  const line = (target: string, verify: boolean, domains = ['*.example.com', 'app.example.com']) => {
    const { servers } = planFor(
      wishes({ hosts: [host(1, domains, { target: { scheme: 'https', host: target, port: 443, verify } })] }),
      around,
    )
    return [...servers.values()][0]!.replace(/^.* rise 1 /, '')
  }
  assert.equal(line('10.0.0.5', false), 'ssl check-ssl verify none check-sni app.example.com')
  assert.equal(line('10.0.0.5', true), 'ssl check-ssl verify required ca-file @system-ca check-sni app.example.com')
  assert.equal(
    line('nas.example.net', true),
    'ssl check-ssl verify required ca-file @system-ca sni str(nas.example.net) check-sni nas.example.net',
  )
  assert.equal(line('10.0.0.5', false, ['*.example.com']), 'ssl check-ssl verify none')
})

test('zu alte Versionen von HAProxy werden erkannt', () => {
  assert.ok(recentEnough('3.4.0'))
  assert.ok(recentEnough('3.10.1'))
  assert.ok(recentEnough('4.0.0'))
  assert.ok(!recentEnough('3.3.9'))
  assert.ok(!recentEnough('2.8.16'))
  assert.ok(!recentEnough(null))
})
