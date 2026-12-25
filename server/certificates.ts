import { createPrivateKey, X509Certificate } from 'node:crypto'
import type { CertificateKind, CertificateView, Host, State } from '../shared/types.ts'
import { AcmeError, orderCertificate, type Order } from './acme.ts'
import { freshKey, keyText } from './der.ts'
import type { CertificateFile } from './proxy/plan.ts'
import type { Store } from './store.ts'

const MINUTE = 60 * 1000
const DAY = 24 * 60 * MINUTE
const ON_THE_WAY = ['unauthorized', 'connection', 'tls']
const BEHIND_CLOUDFLARE =
  'Let’s Encrypt kommt über Cloudflare nicht bis zu Fairway. Schalte dort „Always Use HTTPS“ aus, bis das Zertifikat da ist, oder lade ein Ursprungszertifikat von Cloudflare hoch'
const WAITS = [10 * MINUTE, 60 * MINUTE, 3 * 60 * MINUTE, 12 * 60 * MINUTE, DAY]

export interface CertificateRow {
  id: number
  kind: CertificateKind
  domains: string
  chain: string | null
  key: string | null
  issuer: string | null
  starts_at: number | null
  expires_at: number | null
  error: string | null
  next_try: number | null
  failures: number
  created_at: number
}

export const fits = (pattern: string, domain: string) =>
  pattern === domain || (pattern.startsWith('*.') && !domain.startsWith('*.') && domain.slice(domain.indexOf('.')) === pattern.slice(1))

const domainsOf = (row: CertificateRow) => JSON.parse(row.domains) as string[]
const listOf = (domains: string[]) => JSON.stringify(domains.toSorted())
const fileOf = (row: CertificateRow) => `${row.id}.pem`

export const dueAt = (row: Pick<CertificateRow, 'starts_at' | 'expires_at'>) =>
  row.starts_at === null || row.expires_at === null ? 0 : row.expires_at - (row.expires_at - row.starts_at) / 3

export function describe(row: CertificateRow, now = Date.now()): State {
  if (!row.chain)
    return row.error ? { tone: 'fail', title: 'Nicht ausgestellt', detail: row.error } : { tone: 'wait', title: 'Wird geholt' }
  if ((row.expires_at ?? 0) <= now) return { tone: 'fail', title: 'Abgelaufen', ...(row.error ? { detail: row.error } : {}) }
  if (row.error) return { tone: 'wait', title: 'Erneuerung klappt nicht', detail: row.error }
  if (row.kind === 'own' && (row.expires_at ?? 0) < now + 21 * DAY) return { tone: 'wait', title: 'Läuft bald ab' }
  return { tone: 'ok', title: 'Gültig' }
}

function issuerOf(leaf: X509Certificate): string {
  const field = (name: string) => new RegExp(`^${name}=(.+)$`, 'm').exec(leaf.issuer)?.[1]
  return field('O') ?? field('CN') ?? 'Unbekannt'
}

export interface CertificateWorld {
  store: Store
  directory: () => string
  hosts: () => Host[]
  publish: Order['publish']
  retract: Order['retract']
  changed: () => Promise<unknown>
  write: <T>(work: () => T) => Promise<T>
  order?: typeof orderCertificate
}

export function createCertificates({
  store,
  directory,
  hosts,
  publish,
  retract,
  changed,
  write,
  order = orderCertificate,
}: CertificateWorld) {
  let working: Promise<void> | null = null
  let again = false
  let resting = false
  const rows = () => store.all<CertificateRow>('select * from certificates order by id')
  const find = (id: number) => store.one<CertificateRow>('select * from certificates where id = ?', id)

  const best = (host: Host, domain: string, known: CertificateRow[]) =>
    known
      .filter(
        (row) => row.chain && row.kind === (host.https === 'own' ? 'own' : 'auto') && domainsOf(row).some((name) => fits(name, domain)),
      )
      .toSorted((a, b) => (b.expires_at ?? 0) - (a.expires_at ?? 0))[0]

  const save = (chain: string, key: string, id: number) => {
    const leaf = new X509Certificate(chain)
    store.run(
      'update certificates set chain = ?, key = ?, issuer = ?, starts_at = ?, expires_at = ?, error = null, next_try = null, failures = 0 where id = ?',
      chain,
      key,
      issuerOf(leaf),
      Date.parse(leaf.validFrom),
      Date.parse(leaf.validTo),
      id,
    )
  }

  const account = () => createPrivateKey(store.secret(`account ${directory()}`, () => keyText(freshKey())))

  const reasonFor = (row: CertificateRow, error: unknown) => {
    if (!(error instanceof AcmeError)) return 'Beim Holen ist etwas schiefgegangen'
    const clouded = hosts().some(({ cloudflare, domains }) => cloudflare !== 'off' && listOf(domains) === row.domains)
    return clouded && ON_THE_WAY.includes(error.kind) ? BEHIND_CLOUDFLARE : error.message
  }

  const fetchOne = async (row: CertificateRow) => {
    const { email } = store.settings()
    const domains = domainsOf(row)
    try {
      const { chain, key } = await order({ directory: directory(), email, account: account(), domains, publish, retract })
      const kept = await write(() => {
        if (!find(row.id)) return false
        save(chain, key, row.id)
        store.note('Fairway', row.chain ? 'Zertifikat erneuert' : 'Zertifikat geholt', domains.join(', '))
        return true
      })
      if (!kept) return
    } catch (error) {
      const reason = reasonFor(row, error)
      if (!(error instanceof AcmeError)) console.error(error)
      const wait = Math.max(WAITS[Math.min(row.failures, WAITS.length - 1)]!, ((error as AcmeError).retryAfter ?? 0) * 1000)
      await write(() => {
        store.run(
          'update certificates set error = ?, failures = failures + 1, next_try = ? where id = ?',
          reason,
          Date.now() + wait,
          row.id,
        )
        store.note('Fairway', 'Zertifikat nicht bekommen', domains.join(', '), reason)
      })
    }
    await changed()
  }

  const wanted = () => hosts().filter((host) => host.enabled && host.https === 'auto')
  const provided = (host: Host, known: CertificateRow[]) =>
    host.domains.every((domain) => {
      const row = best(host, domain, known)
      return row !== undefined && Date.now() < dueAt(row)
    })

  const work = async () => {
    const lists = await write(() => {
      const known = rows().filter(({ kind }) => kind === 'auto')
      const needed = new Set<string>()
      for (const host of wanted()) {
        const list = listOf(host.domains)
        if (!known.some(({ domains }) => domains === list)) {
          if (provided(host, known)) continue
          if (!needed.has(list))
            store.run("insert into certificates (kind, domains, next_try, created_at) values ('auto', ?, 0, ?)", list, Date.now())
        }
        needed.add(list)
      }
      return needed
    })
    for (const row of rows()) {
      if (row.kind !== 'auto' || !lists.has(row.domains)) continue
      const now = Date.now()
      if (now >= dueAt(row) && now >= (row.next_try ?? 0)) await fetchOne(row)
    }
    const stale = await write(() => {
      const kept = new Set(
        hosts()
          .filter(({ https }) => https === 'auto')
          .map(({ domains }) => listOf(domains)),
      )
      const inUse = new Set(hosts().flatMap((host) => host.domains.map((domain) => best(host, domain, rows())?.id)))
      const unused = rows().filter((row) => row.kind === 'auto' && !kept.has(row.domains) && !inUse.has(row.id))
      for (const { id } of unused) store.run('delete from certificates where id = ?', id)
      return unused.length
    })
    if (stale > 0) await changed()
  }

  return {
    find,
    files(): Map<string, CertificateFile> {
      const known = rows()
      const files = new Map(
        known.flatMap((row): [string, CertificateFile][] =>
          row.chain && row.key ? [[fileOf(row), { pem: `${row.chain}${row.key}`, names: [] }]] : [],
        ),
      )
      for (const host of hosts().filter(({ enabled, https }) => enabled && https !== 'off'))
        for (const domain of host.domains) {
          const row = best(host, domain, known)
          if (row) files.get(fileOf(row))!.names.push(domain)
        }
      return files
    },
    secure(host: Host, known = rows()): State {
      if (host.https === 'off') return { tone: 'off', title: 'Aus' }
      const chosen = host.domains.map((domain) => best(host, domain, known))
      const missing = host.domains.filter((_, index) => !chosen[index])
      const pending = known.find((row) => row.kind === 'auto' && row.domains === listOf(host.domains))
      if (missing.length > 0 && host.https === 'own')
        return { tone: 'fail', title: 'Kein Zertifikat', detail: `Kein hochgeladenes Zertifikat passt zu ${missing.join(', ')}` }
      if (missing.length > 0) return pending ? describe(pending) : { tone: 'wait', title: 'Wird geholt' }
      const worst = chosen
        .map((row) => describe(row!))
        .toSorted((a, b) => ['fail', 'wait', 'off', 'ok'].indexOf(a.tone) - ['fail', 'wait', 'off', 'ok'].indexOf(b.tone))[0]!
      return worst.tone === 'ok' ? { tone: 'ok', title: 'HTTPS' } : worst
    },
    list(): CertificateView[] {
      const known = rows()
      return known.map((row) => ({
        id: row.id,
        kind: row.kind,
        domains: domainsOf(row),
        issuer: row.issuer,
        startsAt: row.starts_at,
        expiresAt: row.expires_at,
        state: describe(row),
        nextTry: row.error ? row.next_try : row.kind === 'auto' && row.chain ? dueAt(row) : null,
        hosts: hosts()
          .filter((host) => host.https !== 'off' && host.domains.some((domain) => best(host, domain, known)?.id === row.id))
          .map((host) => host.domains[0]!),
      }))
    },
    covers: (host: Pick<Host, 'https' | 'domains'>) =>
      host.domains.filter(
        (domain) => !rows().some((row) => row.kind === 'own' && row.chain && domainsOf(row).some((name) => fits(name, domain))),
      ),
    add({ chain, key, domains }: { chain: string; key: string; domains: string[] }): number {
      const { id } = store.run(
        "insert into certificates (kind, domains, created_at) values ('own', ?, ?)",
        JSON.stringify(domains),
        Date.now(),
      )
      save(chain, key, id)
      return id
    },
    adopt({ kind, chain, key, domains }: { kind: CertificateKind; chain: string; key: string; domains: string[] }): boolean {
      const known = rows()
      if (known.some((row) => row.kind === kind && row.chain === chain)) return false
      const list = kind === 'auto' ? listOf(domains) : JSON.stringify(domains)
      const same = kind === 'auto' ? known.find((row) => row.kind === 'auto' && row.domains === list) : undefined
      if (same?.chain && (same.expires_at ?? 0) >= Date.parse(new X509Certificate(chain).validTo)) return false
      const id = same?.id ?? store.run('insert into certificates (kind, domains, created_at) values (?, ?, ?)', kind, list, Date.now()).id
      save(chain, key, id)
      return true
    },
    remove: (id: number) => store.run('delete from certificates where id = ?', id).changes > 0,
    hurry: (id: number) => store.run('update certificates set next_try = 0 where id = ?', id),
    hurryAll: () => store.run('update certificates set next_try = 0 where error is not null'),
    rest() {
      resting = true
    },
    care(): Promise<void> {
      if (working) {
        again = true
        return working
      }
      working = (async () => {
        do {
          again = false
          await work().catch((error: Error) => {
            if (!resting) console.error(error)
          })
        } while (again && !resting)
        working = null
      })()
      return working
    },
  }
}

export type Certificates = ReturnType<typeof createCertificates>
