import { z } from 'zod'
import type { Hsts, Scheme } from '../../shared/types.ts'

export class ImportError extends Error {
  readonly field: string | undefined

  constructor(message: string, field?: string) {
    super(message)
    this.field = field
  }
}

export interface OldHost {
  id: number
  domains: string[]
  certificateId: number
  force: boolean
  hsts: Hsts
  lines: string
  enabled: boolean
}

export interface OldPlace {
  path: string
  scheme: Scheme
  host: string
  port: number
  into: string
  lines: string
  listId: number
}

export interface OldProxy extends OldHost {
  scheme: Scheme
  host: string
  port: number
  listId: number
  cache: boolean
  blockAttacks: boolean
  behindProxy: boolean
  places: OldPlace[]
}

export interface OldRedirect extends OldHost {
  scheme: string
  to: string
  code: number
  keepPath: boolean
}

export interface OldStream {
  id: number
  port: number
  host: string
  targetPort: number
  tcp: boolean
  udp: boolean
  certificateId: number
  enabled: boolean
}

export interface OldList {
  id: number
  name: string
  any: boolean
  forwardLogin: boolean
  people: { name: string; password: string }[]
  rules: { address: string; allow: boolean }[]
}

export interface OldCertificate {
  id: number
  free: boolean
  dns: boolean
  domains: string[]
  chain: string
  key: string
}

export interface Found {
  proxies: OldProxy[]
  redirects: OldRedirect[]
  closed: OldHost[]
  streams: OldStream[]
  lists: OldList[]
  certificates: OldCertificate[]
  unknown: { value: string; url: string }
}

export type Rows = Record<
  'proxy_host' | 'redirection_host' | 'dead_host' | 'stream' | 'access_list' | 'certificate' | 'setting',
  Record<string, unknown>[]
>

export type Pems = Map<number, { chain: string; key: string }>

const unpacked = (value: unknown) => {
  if (typeof value !== 'string') return value ?? undefined
  try {
    return JSON.parse(value) as unknown
  } catch {
    return undefined
  }
}
const packed = <T extends z.ZodType>(inner: T) => z.preprocess(unpacked, inner)
const flag = (usual = false) =>
  z
    .union([z.boolean(), z.number()])
    .default(usual)
    .transform((value) => Boolean(value))
const text = z
  .string()
  .nullish()
  .transform((value) => value ?? '')
const number = z.coerce.number().int().default(0)
const scheme = z
  .string()
  .default('http')
  .transform((value): Scheme => (value === 'https' ? 'https' : 'http'))

const common = {
  id: z.number().int(),
  domain_names: packed(z.array(z.string())),
  certificate_id: number,
  ssl_forced: flag(),
  hsts_enabled: flag(),
  hsts_subdomains: flag(),
  advanced_config: text,
  enabled: flag(true),
}
const hostOf = (row: z.infer<z.ZodObject<typeof common>>): OldHost => ({
  id: row.id,
  domains: row.domain_names,
  certificateId: row.certificate_id,
  force: row.ssl_forced,
  hsts: !row.hsts_enabled ? 'off' : row.hsts_subdomains ? 'all' : 'host',
  lines: row.advanced_config,
  enabled: row.enabled,
})

const place = z
  .object({
    path: z.string(),
    forward_scheme: scheme,
    forward_host: z.string(),
    forward_port: number,
    forward_path: text,
    advanced_config: text,
    access_list_id: number,
  })
  .transform((row): OldPlace => {
    const [host = '', ...rest] = row.forward_host.split('/')
    return {
      path: row.path,
      scheme: row.forward_scheme,
      host,
      port: row.forward_port,
      into: rest.length > 0 ? `/${rest.join('/')}` : row.forward_path,
      lines: row.advanced_config,
      listId: row.access_list_id,
    }
  })

const SHAPES = {
  proxy_host: z
    .object({
      ...common,
      forward_scheme: scheme,
      forward_host: z.string(),
      forward_port: number,
      access_list_id: number,
      caching_enabled: flag(),
      block_exploits: flag(),
      trust_forwarded_proto: flag(),
      locations: packed(z.array(place).nullish()).transform((places) => places ?? []),
    })
    .transform((row): OldProxy => ({
      ...hostOf(row),
      scheme: row.forward_scheme,
      host: row.forward_host,
      port: row.forward_port,
      listId: row.access_list_id,
      cache: row.caching_enabled,
      blockAttacks: row.block_exploits,
      behindProxy: row.trust_forwarded_proto,
      places: row.locations,
    })),
  redirection_host: z
    .object({
      ...common,
      forward_scheme: z.string().default('auto'),
      forward_domain_name: z.string(),
      forward_http_code: z.coerce.number().int().default(302),
      preserve_path: flag(),
    })
    .transform((row): OldRedirect => ({
      ...hostOf(row),
      scheme: row.forward_scheme,
      to: row.forward_domain_name,
      code: row.forward_http_code,
      keepPath: row.preserve_path,
    })),
  dead_host: z.object(common).transform(hostOf),
  stream: z
    .object({
      id: z.number().int(),
      incoming_port: number,
      forwarding_host: z.string(),
      forwarding_port: number,
      tcp_forwarding: flag(),
      udp_forwarding: flag(),
      certificate_id: number,
      enabled: flag(true),
    })
    .transform((row): OldStream => ({
      id: row.id,
      port: row.incoming_port,
      host: row.forwarding_host,
      targetPort: row.forwarding_port,
      tcp: row.tcp_forwarding,
      udp: row.udp_forwarding,
      certificateId: row.certificate_id,
      enabled: row.enabled,
    })),
  access_list: z
    .object({
      id: z.number().int(),
      name: z.string(),
      satisfy_any: flag(),
      pass_auth: flag(true),
      items: z.array(z.object({ username: z.string(), password: text })).default([]),
      clients: z.array(z.object({ address: z.string(), directive: z.string() })).default([]),
    })
    .transform((row): OldList => ({
      id: row.id,
      name: row.name,
      any: row.satisfy_any,
      forwardLogin: row.pass_auth,
      people: row.items.map(({ username, password }) => ({ name: username, password })),
      rules: row.clients.map(({ address, directive }) => ({ address, allow: directive === 'allow' })),
    })),
  certificate: z
    .object({
      id: z.number().int(),
      provider: z.string(),
      domain_names: packed(z.array(z.string().nullable()).nullish()).transform((names) => (names ?? []).filter((name) => name !== null)),
      meta: packed(
        z.object({ dns_challenge: flag(), certificate: text, certificate_key: text, intermediate_certificate: text }).partial().nullish(),
      ).transform((meta) => meta ?? {}),
    })
    .transform(({ id, provider, domain_names, meta }): OldCertificate => ({
      id,
      free: provider === 'letsencrypt',
      dns: meta.dns_challenge ?? false,
      domains: domain_names,
      chain: [meta.certificate, meta.intermediate_certificate].filter(Boolean).join('\n'),
      key: meta.certificate_key ?? '',
    })),
  setting: z.object({
    id: z.string(),
    value: text,
    meta: packed(z.object({ redirect: text }).partial().nullish()).transform((meta) => meta ?? {}),
  }),
} as const

export function understand(rows: Rows, pems: Pems = new Map()): Found {
  const read = <K extends keyof typeof SHAPES>(table: K) =>
    rows[table].map((row) => {
      const parsed = SHAPES[table].safeParse(row)
      if (parsed.success) return parsed.data as z.infer<(typeof SHAPES)[K]>
      throw new ImportError(`Der Eintrag ${String(row.id)} in der Tabelle ${table} ist nicht lesbar`)
    })
  const site = read('setting').find(({ id }) => id === 'default-site')
  return {
    proxies: read('proxy_host'),
    redirects: read('redirection_host'),
    closed: read('dead_host'),
    streams: read('stream'),
    lists: read('access_list'),
    certificates: read('certificate').map((certificate) => ({ ...certificate, ...pems.get(certificate.id) })),
    unknown: { value: site?.value ?? '', url: site?.meta.redirect ?? '' },
  }
}
