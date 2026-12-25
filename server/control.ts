import { OPEN, type Host, type HostInput, type Live, type Stream } from '../shared/types.ts'
import { LETS_ENCRYPT, LETS_ENCRYPT_STAGING } from './acme.ts'
import { createCertificates, type CertificateWorld } from './certificates.ts'
import { cloudNetworks } from './cloud.ts'
import { selfSigned } from './der.ts'
import { createNames, type Names } from './names.ts'
import type { Engine } from './proxy/engine.ts'
import { planFor, type AccessRule, type Surroundings, type Wishes } from './proxy/plan.ts'
import type { Store } from './store.ts'

interface HostRow {
  id: number
  data: string
  created_at: number
  changed_at: number
}

interface StreamRow {
  id: number
  name: string
  port: number
  host: string
  target_port: number
  enabled: number
  created_at: number
}

interface AccessRow {
  id: number
  slot: number
  name: string
  mode: 'all' | 'any'
  networks: string
  forward_login: number
  created_at: number
}

const toHost = (row: HostRow): Host => ({
  ...OPEN,
  ...(JSON.parse(row.data) as HostInput),
  id: row.id,
  createdAt: row.created_at,
  changedAt: row.changed_at,
})

const toStream = (row: StreamRow): Stream => ({
  id: row.id,
  name: row.name,
  port: row.port,
  host: row.host,
  targetPort: row.target_port,
  enabled: row.enabled === 1,
  createdAt: row.created_at,
})

export interface ControlOptions {
  store: Store
  engine: Pick<Engine, 'apply' | 'ask' | 'folder'>
  around: Omit<Surroundings, 'folder' | 'resolve'>
  directory?: string | undefined
  names?: Names
  order?: CertificateWorld['order']
}

export function createControl({ store, engine, around, directory, names = createNames(), order }: ControlOptions) {
  const challenges = new Map<string, string>()
  let queue: Promise<unknown> = Promise.resolve()
  let last: (Live & { at: number }) | null = null

  const inLine = <T>(work: () => Promise<T> | T): Promise<T> => {
    const result = queue.then(work)
    queue = result.catch(() => undefined)
    return result
  }

  const hosts = () => store.all<HostRow>('select * from hosts order by id').map(toHost)
  const streams = () => store.all<StreamRow>('select * from streams order by port').map(toStream)
  const rules = (): AccessRule[] => {
    const logins = store.all<{ access_id: number; hash: string }>('select access_id, hash from logins')
    return store.all<AccessRow>('select * from access order by id').map((row) => ({
      id: row.id,
      slot: row.slot,
      mode: row.mode,
      networks: JSON.parse(row.networks) as string[],
      logins: logins.filter(({ access_id }) => access_id === row.id).map(({ hash }) => hash),
      forwardLogin: row.forward_login === 1,
    }))
  }

  const probe = { pem: store.secret('probeCertificate', () => selfSigned([store.probeName], 3650)), names: [store.probeName] }

  const wishes = (): Wishes => ({
    hosts: hosts(),
    streams: streams(),
    access: rules(),
    certificates: certificates.files().set('probe.pem', probe),
    challenges,
    settings: store.settings(),
    bans: store.all<{ network: string }>('select network from bans order by network').map(({ network }) => network),
    clouds: cloudNetworks(store),
    crawlers: new Map(
      store
        .all<{ address: string; engine: string; genuine: number }>('select address, engine, genuine from crawlers order by address')
        .map(({ address, engine, genuine }) => [address, genuine === 1 ? engine : 'fake']),
    ),
    loginKey: store.loginKey,
    passKey: store.passKey,
    probeName: store.probeName,
  })

  const machines = () => [
    ...hosts().flatMap(({ target, paths }) => [...(target ? [target.host] : []), ...paths.map(({ host }) => host)]),
    ...streams().map(({ host }) => host),
  ]

  const push = async (): Promise<Live> => {
    await names.prepare(machines())
    const live = await engine.apply(planFor(wishes(), { ...around, folder: engine.folder, resolve: names.resolve }))
    if (live.ms > 0) last = { ...live, at: Date.now() }
    return live
  }

  const sync = () => inLine(push)

  const certificates = createCertificates({
    store,
    directory: () => directory ?? (store.settings().staging ? LETS_ENCRYPT_STAGING : LETS_ENCRYPT),
    hosts,
    publish: (token, answer) => {
      challenges.set(token, answer)
      return sync()
    },
    retract: (token) => {
      challenges.delete(token)
      return sync()
    },
    changed: sync,
    write: inLine,
    ...(order ? { order } : {}),
  })

  return {
    hosts,
    streams,
    certificates,
    names,
    inLine,
    sync,
    host: (id: number) => {
      const row = store.one<HostRow>('select * from hosts where id = ?', id)
      return row ? toHost(row) : null
    },
    last: () => last,
    change<T>(work: () => T): Promise<{ item: T; live: Live }> {
      return inLine(async () => {
        store.exec('begin immediate')
        try {
          const item = work()
          const live = await push()
          store.exec('commit')
          return { item, live }
        } catch (error) {
          store.exec('rollback')
          throw error
        }
      })
    },
    saveHost(input: HostInput, id?: number): number {
      const now = Date.now()
      const data = JSON.stringify(input)
      const enabled = input.enabled ? 1 : 0
      const saved =
        id ??
        store.run(
          'insert into hosts (data, access_id, enabled, created_at, changed_at) values (?, ?, ?, ?, ?)',
          data,
          input.accessId,
          enabled,
          now,
          now,
        ).id
      if (id !== undefined) {
        store.run(
          'update hosts set data = ?, access_id = ?, enabled = ?, changed_at = ? where id = ?',
          data,
          input.accessId,
          enabled,
          now,
          id,
        )
        store.run('delete from domains where host_id = ?', id)
      }
      for (const name of input.domains) store.run('insert into domains (name, host_id) values (?, ?)', name, saved)
      return saved
    },
    async refreshNames() {
      if (await names.refresh(machines())) await sync()
    },
  }
}

export type Control = ReturnType<typeof createControl>
