import { randomBytes } from 'node:crypto'
import { X509Certificate } from 'node:crypto'
import type { FallbackKind, HostInput, ImportItem, ImportVerdict, PathTarget, RedirectCode, StreamInput } from '../../shared/types.ts'
import { OPEN } from '../../shared/types.ts'
import { fits } from '../certificates.ts'
import { accessInput, certificateInput, domain, hostInput, streamInput } from '../rules.ts'
import { allowedNetworks } from './allowed.ts'
import type { Found, OldCertificate, OldHost, OldList, OldPlace } from './found.ts'
import { weigh } from './lines.ts'

const OLD_ROOM = 81
const LOOPBACK = new Set(['127.0.0.1', 'localhost', '::1', '[::1]'])
const MOST_NETWORKS = 500

export interface NewList {
  oldId: number
  name: string
  mode: 'all' | 'any'
  networks: string[]
  people: { name: string; password: string; known: boolean }[]
  forwardLogin: boolean
}

export interface NewCertificate {
  oldId: number
  kind: 'auto' | 'own'
  chain: string
  key: string
  domains: string[]
  until: number
}

export interface NewHost {
  key: string
  input: HostInput
  listId: number | null
  certificateId: number | null
}

export interface Draft {
  items: ImportItem[]
  hosts: Map<string, NewHost>
  streams: Map<string, StreamInput>
  lists: Map<number, NewList>
  certificates: Map<number, NewCertificate>
  fallback: { kind: FallbackKind; url: string } | null
}

export interface Around {
  takenDomains: Set<string>
  takenPorts: Set<number>
  ownPorts: number[]
  uiPort: number
  inContainer: boolean
  fallback: FallbackKind
}

const list = (names: string[]) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} und ${names.at(-1)}`)
const day = (at: number) => new Intl.DateTimeFormat('de-DE', { day: 'numeric', month: 'long', year: 'numeric' }).format(at)
const cut = (lines: string[]) => lines.map((line) => (line.length > 90 ? `${line.slice(0, 89)}…` : line))

function listFrom(old: OldList): { made: NewList | null; note: string | null; open: boolean } {
  if (old.people.length + old.rules.length === 0) return { made: null, note: null, open: true }
  const networks = allowedNetworks(old.rules)
  const seen = new Set<string>()
  const people = old.people
    .filter(({ name }) => name !== '' && !seen.has(name) && seen.add(name))
    .map(({ name, password }) => ({ name, password: password || randomBytes(24).toString('base64url'), known: password !== '' }))
  const parsed = accessInput.safeParse({
    name: old.name.trim().slice(0, 80) || `Liste ${old.id}`,
    mode: old.any ? 'any' : 'all',
    networks,
    users: people.map(({ name, password }) => ({ name, password })),
    forwardLogin: old.forwardLogin,
  })
  const blocked = old.rules.length > 0 && networks.length === 0 && !(old.any && people.length > 0)
  if (blocked) return { made: null, note: `Die Zugriffsliste ${old.name} ließ niemanden hinein`, open: false }
  if (networks.length > MOST_NETWORKS || !parsed.success)
    return {
      made: null,
      note: `Die Zugriffsliste ${old.name} passt so nicht: ${parsed.error?.issues[0]?.message ?? 'zu viele Netze'}`,
      open: false,
    }
  const { name, mode, forwardLogin } = parsed.data
  return { made: { oldId: old.id, name, mode, networks: parsed.data.networks, people, forwardLogin }, note: null, open: false }
}

function certificateFrom(old: OldCertificate): { made: NewCertificate | null; problem: string | null } {
  if (!old.chain || !old.key) return { made: null, problem: null }
  const parsed = certificateInput.safeParse({ chain: old.chain, key: old.key })
  if (!parsed.success) return { made: null, problem: parsed.error.issues[0]?.message ?? 'Das Zertifikat ist nicht lesbar' }
  const { chain, key, domains } = parsed.data
  return { made: { oldId: old.id, kind: 'own', chain, key, domains, until: Date.parse(new X509Certificate(chain).validTo) }, problem: null }
}

const pathOf = (place: OldPlace) => {
  const [, sign = '', path = ''] = /^(?:(=|~\*?|\^~)\s*)?(.+)$/.exec(place.path.trim()) ?? []
  return { sign, path: path.replace(/^"(.*)"$/, '$1') }
}

export function draftFrom(found: Found, around: Around): Draft {
  const draft: Draft = { items: [], hosts: new Map(), streams: new Map(), lists: new Map(), certificates: new Map(), fallback: null }
  const lists = new Map(found.lists.map((old) => [old.id, listFrom(old)]))
  const certificates = new Map(found.certificates.map((old) => [old.id, { old, ...certificateFrom(old) }]))
  for (const [id, { made }] of lists) if (made) draft.lists.set(id, made)

  const describe = (
    key: string,
    input: HostInput | null,
    old: OldHost,
    more: string,
    notes: string[],
    verdict: ImportVerdict,
    names?: string[],
  ) =>
    draft.items.push({
      key,
      group: 'hosts',
      name: names?.[0] ?? input?.domains[0] ?? old.domains[0] ?? `Host ${old.id}`,
      others: Math.max(0, (names ?? input?.domains ?? old.domains).length - 1),
      more,
      enabled: old.enabled,
      verdict,
      notes,
    })

  const domainsOf = (old: OldHost) => {
    const good: string[] = []
    const bad: string[] = []
    for (const name of old.domains.flatMap((entry) => (entry.startsWith('.') ? [entry.slice(1), `*${entry}`] : [entry]))) {
      const parsed = domain.safeParse(name)
      if (parsed.success) good.push(parsed.data)
      else bad.push(name)
    }
    return { good: [...new Set(good)], bad }
  }

  const secure = (old: OldHost, domains: string[]): { https: HostInput['https']; certificateId: number | null; notes: string[] } => {
    const known = old.certificateId > 0 ? certificates.get(old.certificateId) : undefined
    if (!known) return { https: 'off', certificateId: null, notes: [] }
    const { old: source, made, problem } = known
    const wild = domains.filter((name) => name.startsWith('*.'))
    if (source.free && wild.length === 0) {
      if (made) draft.certificates.set(source.id, { ...made, kind: 'auto' })
      return {
        https: 'auto',
        certificateId: made ? source.id : null,
        notes: source.dns
          ? ['Das Zertifikat kam bisher über DNS. Fairway holt es über Port 80, die Domain muss also aus dem Internet erreichbar sein']
          : [],
      }
    }
    if (!made)
      return {
        https: 'own',
        certificateId: null,
        notes: [
          problem
            ? `${problem}. Lade unter Zertifikate ein neues hoch`
            : source.free
              ? `Für ${list(wild)} brauchst du ein eigenes Zertifikat, Fairway holt Platzhalter nicht selbst`
              : 'Der Schlüssel zum Zertifikat fehlt. Lade es unter Zertifikate hoch',
        ],
      }
    draft.certificates.set(source.id, { ...made, kind: 'own' })
    const missing = domains.filter((name) => !made.domains.some((pattern) => fits(pattern, name)))
    return {
      https: 'own',
      certificateId: source.id,
      notes: [
        ...(source.free
          ? [
              `Das Zertifikat für ${list(wild)} gilt noch bis ${day(made.until)}. Danach brauchst du ein neues, Fairway holt Platzhalter nicht selbst`,
            ]
          : []),
        ...(missing.length > 0 ? [`Das Zertifikat gilt nicht für ${list(missing)}`] : []),
      ],
    }
  }

  const linesOf = (text: string, where = '') => {
    const { headers, foreign, longest } = weigh(text)
    return {
      foreign,
      notes: [
        ...(foreign.length > 0 ? [`Diese nginx-Zeilen${where} kennt Fairway nicht: ${cut(foreign).join(' · ')}`] : []),
        ...(headers.length > 0 ? [`Diese Kopfzeilen${where} setzt Fairway nicht: ${cut(headers).join(' · ')}`] : []),
        ...(longest > 0
          ? [`Der Dienst durfte ${Math.round(longest / 60)} Minuten für eine Antwort brauchen, Fairway wartet höchstens 3`]
          : []),
      ],
    }
  }

  const finish = (
    key: string,
    old: OldHost,
    raw: Omit<HostInput, 'domains' | 'https' | 'forceHttps' | 'hsts' | 'enabled'>,
    more: string,
    { notes, risky, listId }: { notes: string[]; risky: boolean; listId: number | null },
  ) => {
    const { good, bad } = domainsOf(old)
    const taken = good.filter((name) => around.takenDomains.has(name))
    if (taken.length > 0) return describe(key, null, old, more, [`${list(taken)} gibt es in Fairway schon`], 'known', good)
    const { https, certificateId, notes: secureNotes } = secure(old, good)
    const own = linesOf(old.lines)
    const doubtful = risky || own.foreign.length > 0
    const parsed = hostInput.safeParse({
      ...raw,
      domains: good,
      https,
      forceHttps: https !== 'off' && old.force,
      hsts: https !== 'off' && old.force ? old.hsts : 'off',
      enabled: old.enabled && !doubtful,
    })
    const all = [
      ...(bad.length > 0 ? [`${list(bad)} geht in Fairway nicht, Platzhalter stehen nur ganz vorn`] : []),
      ...own.notes,
      ...notes,
      ...secureNotes,
    ]
    if (!parsed.success)
      return describe(key, null, old, more, [parsed.error.issues[0]?.message ?? 'Der Host passt so nicht', ...all], 'never')
    draft.hosts.set(key, { key, input: parsed.data, listId, certificateId })
    describe(key, parsed.data, old, more, all, doubtful ? 'check' : 'ready')
  }

  for (const old of found.proxies) {
    const notes: string[] = []
    let risky = false
    let target = { scheme: old.scheme, host: old.host, port: old.port, verify: false }
    const paths: PathTarget[] = []
    for (const place of old.places) {
      const { sign, path } = pathOf(place)
      const lines = linesOf(place.lines, ` bei ${path}`)
      notes.push(...lines.notes)
      if (lines.foreign.length > 0) risky = true
      if (place.listId > 0 && place.listId !== old.listId) {
        risky = true
        notes.push(`${path} hatte eine eigene Zugriffsliste. In Fairway gilt eine Liste für den ganzen Host`)
      }
      if (sign.startsWith('~')) {
        notes.push(
          `Der Pfad ${place.path} ist ein Muster. Fairway kennt nur Anfänge wie /api, solche Aufrufe gehen jetzt an das Ziel des Hosts`,
        )
        continue
      }
      if (place.into !== '' && place.into !== path) {
        notes.push(
          `${path} ging an ${place.host}:${place.port}${place.into}. Fairway ändert Pfade nicht, solche Aufrufe gehen jetzt an das Ziel des Hosts`,
        )
        continue
      }
      const goal = { scheme: place.scheme, host: place.host, port: place.port, verify: false }
      if (path === '/') target = goal
      else paths.push({ ...goal, path })
      if (sign === '=') notes.push(`${path} galt nur für genau diese Adresse, in Fairway gilt es auch für alles darunter`)
    }

    const access = old.listId > 0 ? lists.get(old.listId) : undefined
    if (old.listId > 0 && !access?.made && !access?.open) {
      risky = true
      notes.push(access?.note ?? 'Die Zugriffsliste dazu fehlt, der NginxProxyManager ließ niemanden hinein')
    }
    if (access?.open) notes.push('Die Zugriffsliste ist leer und schützt nichts, der Host ist offen wie bisher')
    const locked = access?.made?.people.filter(({ known }) => !known).map(({ name }) => name) ?? []
    if (locked.length > 0) notes.push(`Setz für ${list(locked)} in der Zugriffsliste ${access!.made!.name} neue Passwörter`)
    if (old.behindProxy)
      notes.push(
        'Davor steht wohl noch ein Proxy. Trag sein Netz in den Einstellungen unter Vorgeschaltete Proxys ein, sonst leitet Fairway im Kreis',
      )

    const loop = LOOPBACK.has(target.host.toLowerCase())
    if (loop && target.port === OLD_ROOM) {
      target = { scheme: 'http', host: '127.0.0.1', port: around.uiPort, verify: false }
      notes.push('Hier lag die Oberfläche des NginxProxyManagers. Jetzt ist es die von Fairway')
    } else if (loop && around.inContainer) {
      notes.push(`${target.host} ist im Container Fairway selbst. Läuft der Dienst auf dem Server, nimm host.docker.internal`)
    }
    finish(
      `proxy-${old.id}`,
      old,
      {
        ...OPEN,
        kind: 'proxy',
        target,
        paths,
        redirect: null,
        blockAttacks: old.blockAttacks,
        cache: old.cache,
        accessId: null,
      },
      `${target.scheme}://${target.host}:${target.port}`,
      { notes, risky, listId: access?.made ? old.listId : null },
    )
  }

  for (const old of found.redirects) {
    const scheme = /^https?$/.test(old.scheme) ? old.scheme : old.certificateId > 0 ? 'https' : 'http'
    const url = `${scheme}://${old.to}`
    const code = ([301, 302, 307, 308].includes(old.code) ? old.code : 302) as RedirectCode
    finish(
      `redirect-${old.id}`,
      old,
      {
        ...OPEN,
        kind: 'redirect',
        target: null,
        paths: [],
        redirect: { url, code, keepPath: old.keepPath },
        blockAttacks: false,
        cache: false,
        accessId: null,
      },
      url,
      { notes: code === old.code ? [] : [`Aus der Antwort ${old.code} wird ${code}`], risky: false, listId: null },
    )
  }

  for (const old of found.closed)
    finish(
      `closed-${old.id}`,
      old,
      { ...OPEN, kind: 'closed', target: null, paths: [], redirect: null, blockAttacks: false, cache: false, accessId: null },
      'Gesperrt',
      { notes: [], risky: false, listId: null },
    )

  for (const old of found.streams) {
    const key = `stream-${old.id}`
    const input = { name: `Port ${old.port}`, port: old.port, host: old.host, targetPort: old.targetPort, enabled: old.enabled }
    const parsed = streamInput.safeParse(input)
    const [verdict, note]: [ImportVerdict, string | null] = !old.tcp
      ? ['never', 'Dieser Stream läuft nur über UDP. Das kann HAProxy nicht weiterleiten']
      : old.certificateId > 0
        ? ['never', 'Dieser Stream hat ein eigenes Zertifikat. Fairway leitet Streams nur unverändert weiter']
        : around.ownPorts.includes(old.port)
          ? ['never', `Port ${old.port} nutzt Fairway selbst`]
          : around.takenPorts.has(old.port)
            ? ['known', `Port ${old.port} gehört in Fairway schon zu einem Stream`]
            : !parsed.success
              ? ['never', parsed.error.issues[0]?.message ?? 'Der Stream passt so nicht']
              : ['ready', old.udp ? 'Nur der Teil über TCP kommt mit, UDP kann HAProxy nicht weiterleiten' : null]
    if (verdict === 'ready' && parsed.success) draft.streams.set(key, parsed.data)
    draft.items.push({
      key,
      group: 'streams',
      name: input.name,
      others: 0,
      more: `${old.host}:${old.targetPort}`,
      enabled: old.enabled,
      verdict,
      notes: note ? [note] : [],
    })
  }

  if (around.fallback === 'page' && found.unknown.value === '444') draft.fallback = { kind: 'close', url: '' }
  if (around.fallback === 'page' && found.unknown.value === 'redirect' && URL.canParse(found.unknown.url))
    draft.fallback = { kind: 'redirect', url: new URL(found.unknown.url).href }
  return draft
}
