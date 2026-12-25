import assert from 'node:assert/strict'
import { createPrivateKey, X509Certificate } from 'node:crypto'
import { test } from 'node:test'
import { certificateRequest, freshKey, keyText, selfSigned } from '../server/der.ts'
import { accessInput, certificateInput, hostInput, settingsInput, streamInput } from '../server/rules.ts'
import { fits } from '../server/certificates.ts'
import { proxyHost } from './welt.ts'

const problems = (result: { success: boolean; error?: { issues: { path: PropertyKey[]; message: string }[] } | undefined }) =>
  (result.error?.issues ?? []).map(({ path, message }) => `${path.join('.')}: ${message}`)

test('Domains werden klein geschrieben, Umlaute umgewandelt und Unsinn abgelehnt', () => {
  assert.deepEqual(hostInput.parse(proxyHost(['Küche.Example.com', '*.Example.com'], 80)).domains, [
    'xn--kche-0ra.example.com',
    '*.example.com',
  ])
  for (const wrong of [
    'http://a.example.com',
    'a b.example.com',
    '-a.example.com',
    '203.0.113.7',
    '*',
    'a..example.com',
    'a.example.com/x',
    '',
  ])
    assert.ok(!hostInput.safeParse(proxyHost([wrong], 80)).success, wrong)
})

test('ein Proxy braucht ein Ziel, eine Umleitung eine Adresse', () => {
  assert.deepEqual(problems(hostInput.safeParse({ ...proxyHost(['a.example.com'], 80), target: null })), ['target.host: Trag ein Ziel ein'])
  assert.deepEqual(problems(hostInput.safeParse({ ...proxyHost(['a.example.com'], 80), kind: 'redirect' })), [
    'redirect.url: Trag die neue Adresse ein',
  ])
})

test('Ziele ohne Protokoll und Port im Namen', () => {
  const to = (host: string) => ({ ...proxyHost(['a.example.com'], 80), target: { scheme: 'http', host, port: 80, verify: false } })
  for (const right of ['web', 'mein_dienst', '10.0.0.5', '[2001:db8::1]', 'nas.lan'])
    assert.ok(hostInput.safeParse(to(right)).success, right)
  for (const wrong of ['http://web', 'web:80', 'web/pfad', 'a b', 'web\nserver x 1.2.3.4'])
    assert.ok(!hostInput.safeParse(to(wrong)).success, wrong)
})

test('nichts Eingegebenes kann eine zweite Zeile in die Konfiguration schmuggeln', () => {
  const path = (value: string) => ({
    ...proxyHost(['a.example.com'], 80),
    paths: [{ path: value, scheme: 'http', host: 'web', port: 80, verify: false }],
  })
  for (const wrong of ['/a b', '/a\nb', 'a', '/a"b', '/a#b', '/a?b'])
    assert.ok(!hostInput.safeParse(path(wrong)).success, JSON.stringify(wrong))
  const redirect = {
    ...proxyHost(['a.example.com'], 80),
    kind: 'redirect',
    redirect: { url: 'https://b.example.com/x y"\n$z', code: 301, keepPath: false },
  }
  assert.match(hostInput.parse(redirect).redirect!.url, /^[\x21-\x7e]+$/)
})

test('Let’s Encrypt geht nicht für Platzhalter und interne Namen', () => {
  assert.equal(problems(hostInput.safeParse({ ...proxyHost(['*.example.com'], 80), https: 'auto' })).length, 1)
  assert.equal(problems(hostInput.safeParse({ ...proxyHost(['nas'], 80), https: 'auto' })).length, 1)
  assert.equal(problems(hostInput.safeParse({ ...proxyHost(['nas'], 80), https: 'off' })).length, 0)
})

test('Ports, Netze und Personen nennen das Feld mit dem Fehler', () => {
  assert.deepEqual(problems(streamInput.safeParse({ name: 'Spiel', port: 70000, host: 'web', targetPort: null })), [
    'port: Ports gehen von 1 bis 65535',
    'targetPort: Trag einen Port ein',
  ])
  assert.deepEqual(problems(accessInput.safeParse({ name: 'Team', mode: 'all', networks: ['10.0.0.0/8', 'x'], users: [] })), [
    'networks.1: Trag Adressen wie 203.0.113.7 oder Netze wie 203.0.113.0/24 ein',
  ])
  assert.deepEqual(problems(accessInput.safeParse({ name: 'Team', mode: 'all' })), [
    'networks: Erlaub mindestens ein Netz oder eine Person',
  ])
  assert.ok(!accessInput.safeParse({ name: 'Team', mode: 'all', users: [{ name: 'mia:x', password: 'y' }] }).success)
})

test('die Umleitung für unbekannte Domains braucht eine Adresse', () => {
  const settings = {
    fallback: 'redirect',
    fallbackUrl: '',
    email: '',
    staging: false,
    http3: false,
    compress: true,
    watchRequests: true,
    trusted: [],
  }
  assert.equal(problems(settingsInput.safeParse(settings))[0], 'fallbackUrl: Trag eine Adresse wie https://www.example.com ein')
  assert.equal(settingsInput.parse({ ...settings, fallback: 'page', fallbackUrl: 'egal' }).fallbackUrl, '')
})

test('Zertifikate und Schlüssel müssen zusammenpassen', () => {
  const [chain = '', key = ''] = selfSigned(['mia.example.com', '*.mia.example.com'], 30).split(/(?=-----BEGIN PRIVATE KEY-----)/)
  assert.deepEqual(certificateInput.parse({ chain, key }).domains, ['mia.example.com', '*.mia.example.com'])
  assert.deepEqual(problems(certificateInput.safeParse({ chain, key: keyText(freshKey()) })), [
    'key: Der Schlüssel passt nicht zum Zertifikat',
  ])
  assert.deepEqual(problems(certificateInput.safeParse({ chain: 'hallo', key })), [
    'chain: Füg das Zertifikat als PEM-Text ein, er beginnt mit BEGIN CERTIFICATE',
  ])
  const [old = '', oldKey = ''] = selfSigned(['mia.example.com'], 1, new Date('2020-01-01')).split(/(?=-----BEGIN PRIVATE KEY-----)/)
  assert.deepEqual(problems(certificateInput.safeParse({ chain: old, key: oldKey })), ['chain: Das Zertifikat ist schon abgelaufen'])
})

test('selbst ausgestellte Zertifikate sind gültig unterschrieben', () => {
  const pem = selfSigned(['emi.example.com'], 30)
  const leaf = new X509Certificate(pem)
  assert.ok(leaf.verify(leaf.publicKey))
  assert.ok(leaf.checkPrivateKey(createPrivateKey(pem)))
  assert.equal(leaf.checkHost('emi.example.com'), 'emi.example.com')
  assert.equal(certificateRequest(['emi.example.com'], freshKey())[0], 0x30)
})

test('ein Platzhalter-Zertifikat passt genau eine Ebene tief', () => {
  assert.ok(fits('*.example.com', 'a.example.com'))
  assert.ok(fits('*.example.com', '*.example.com'))
  assert.ok(!fits('*.example.com', 'a.b.example.com'))
  assert.ok(!fits('*.example.com', 'example.com'))
  assert.ok(!fits('a.example.com', '*.example.com'))
})
