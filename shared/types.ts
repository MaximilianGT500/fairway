export type Tone = 'ok' | 'wait' | 'fail' | 'off'

export interface State {
  tone: Tone
  title: string
  detail?: string
}

export type HostKind = 'proxy' | 'redirect' | 'closed'
export type Scheme = 'http' | 'https'
export type HttpsMode = 'auto' | 'own' | 'off'
export type Hsts = 'off' | 'host' | 'all'
export type RedirectCode = 301 | 302 | 307 | 308

export interface Target {
  scheme: Scheme
  host: string
  port: number
  verify: boolean
}

export interface PathTarget extends Target {
  path: string
}

export interface Redirect {
  url: string
  code: RedirectCode
  keepPath: boolean
}

export type AiRule = 'allow' | 'training' | 'all'
export type CheckRule = 'off' | 'suspicious' | 'all'

export interface Guard {
  ai: AiRule
  scrapers: boolean
  check: CheckRule
  free: string[]
  limit: number | null
  harden: boolean
  ownErrors: boolean
  pause: boolean
}

export interface HostInput extends Guard {
  kind: HostKind
  domains: string[]
  target: Target | null
  paths: PathTarget[]
  redirect: Redirect | null
  https: HttpsMode
  forceHttps: boolean
  hsts: Hsts
  blockAttacks: boolean
  cache: boolean
  accessId: number | null
  enabled: boolean
}

export interface Host extends HostInput {
  id: number
  createdAt: number
  changedAt: number
}

export interface HostView extends Host {
  state: State
  secure: State
  requests: number
  failures: number
  time: number | null
  access: string | null
}

export interface StreamInput {
  name: string
  port: number
  host: string
  targetPort: number
  enabled: boolean
}

export interface HostDetails extends HostView {
  buckets: Bucket[]
}

export interface Stream extends StreamInput {
  id: number
  createdAt: number
}

export interface StreamView extends Stream {
  state: State
  connections: number
}

export type AccessMode = 'all' | 'any'

export interface AccessInput {
  name: string
  mode: AccessMode
  networks: string[]
  users: { name: string; password?: string | undefined }[]
  forwardLogin: boolean
}

export interface AccessView {
  id: number
  name: string
  mode: AccessMode
  networks: string[]
  users: { name: string }[]
  forwardLogin: boolean
  createdAt: number
  hosts: string[]
}

export type CertificateKind = 'auto' | 'own'

export interface CertificateView {
  id: number
  kind: CertificateKind
  domains: string[]
  issuer: string | null
  startsAt: number | null
  expiresAt: number | null
  state: State
  nextTry: number | null
  hosts: string[]
}

export type FallbackKind = 'page' | 'close' | 'redirect'

export interface Settings {
  fallback: FallbackKind
  fallbackUrl: string
  email: string
  staging: boolean
  http3: boolean
  compress: boolean
  watchRequests: boolean
  trusted: string[]
  alarm: boolean
  banAfter: number
  banMinutes: number
  friends: string[]
  bots: string[]
  look: PageLook
}

export type ShieldSettings = Pick<Settings, 'alarm' | 'banAfter' | 'banMinutes' | 'friends' | 'bots'>
export type GeneralSettings = Omit<Settings, keyof ShieldSettings | 'look'>

export type PageKind = 'check' | 'pause' | 'empty' | '400' | '403' | '404' | '408' | '429' | '500' | '502' | '503' | '504'
export type PageTheme = 'dark' | 'light' | 'auto'
export type PageLanguage = 'auto' | 'de' | 'en'

export interface PageText {
  title: string
  text: string
}

export interface PageLook {
  name: string
  logo: string
  accent: string
  theme: PageTheme
  language: PageLanguage
  contact: string
  credit: boolean
  texts: Partial<Record<PageKind, PageText>>
  html: Partial<Record<PageKind, string>>
}

export interface PageInfo extends PageText {
  kind: PageKind
  name: string
  status: number
  when: string
}

export interface PagesView {
  look: PageLook
  pages: PageInfo[]
}

export type Reason = 'attack' | 'scan' | 'password' | 'fake' | 'ai' | 'scraper' | 'limit' | 'ban' | 'check' | 'passed'

export interface Ban {
  network: string
  reason: Reason | 'own'
  detail: string
  since: number
  until: number | null
}

export interface ShieldBucket {
  at: number
  bots: number
  attacks: number
  limits: number
  checks: number
}

export interface ShieldView {
  settings: ShieldSettings
  bans: Ban[]
  sums: Record<Reason, number>
  buckets: ShieldBucket[]
  hosts: ({ id: number; name: string; enabled: boolean; blockAttacks: boolean; refused: number } & Guard)[]
  crawlers: { name: string; real: number; fake: number }[]
  known: Record<'training' | 'ai' | 'scraper', string[]>
}

export type Role = 'admin' | 'viewer'

export interface User {
  id: number
  name: string
  email: string
  role: Role
  createdAt: number
  lastSeen: number | null
}

export interface Session {
  user: User | null
  setup: boolean
  version: string
  demo: boolean
}

export interface Live {
  ms: number
  reloaded: boolean
}

export interface Saved<T> {
  item: T
  live: Live
}

export interface Bucket {
  at: number
  good: number
  refused: number
  failed: number
}

export type Span = 'hour' | 'day' | 'week'

export interface Note {
  tone: Exclude<Tone, 'ok'>
  title: string
  detail: string
  to: string
  open?: string
}

export interface Overview {
  running: boolean
  hosts: number
  unreachable: number
  rate: number
  time: number | null
  connections: number
  buckets: Bucket[]
  notes: Note[]
  busiest: { id: number; name: string; requests: number; failures: number; time: number | null }[]
}

export interface Pulse {
  at: number
  requests: number
  rate: number
  time: number | null
  connections: number
  bits: number | null
  busy: number
}

export interface Performance {
  running: boolean
  version: string | null
  library: string | null
  threads: number | null
  uptime: number | null
  memory: number | null
  handshakes: number
  http3: boolean
  servers: number
  lastChange: (Live & { at: number }) | null
  pulses: Pulse[]
}

export type MeasureKind = 'http' | 'https' | 'handshake'

export interface Measure {
  id: number
  at: number
  kind: MeasureKind
  rate: number
  p50: number
  p99: number
  cost: number
  errors: number
}

export interface RequestLine {
  at: number
  host: string
  method: string
  path: string
  status: number
  ms: number
  bytes: number
  client: string
  protocol: string
  hostId: number | null
  reason: Reason | null
}

export interface EventLine {
  id: number
  at: number
  user: string
  action: string
  subject: string
  detail: string
}

export type ImportVerdict = 'ready' | 'check' | 'known' | 'never'

export interface ImportItem {
  key: string
  group: 'hosts' | 'streams'
  name: string
  others: number
  more: string
  enabled: boolean
  verdict: ImportVerdict
  notes: string[]
}

export interface ImportDraft {
  id: string
  items: ImportItem[]
  lists: string[]
  certificates: number
  fallback: FallbackKind | null
  unknown: string[]
  ports: number[]
  inContainer: boolean
}

export interface ImportDone {
  hosts: number
  streams: number
  lists: number
  certificates: number
}

export const REASONS: Record<Reason, string> = {
  attack: 'Angriff',
  scan: 'Suche nach Lücken',
  password: 'Falsches Passwort',
  fake: 'Falsche Suchmaschine',
  ai: 'KI-Crawler',
  scraper: 'Datensammler',
  limit: 'Zu viele Anfragen',
  ban: 'Gesperrte Adresse',
  check: 'Prüfung gezeigt',
  passed: 'Prüfung bestanden',
}
export const OPEN: Guard = {
  ai: 'allow',
  scrapers: false,
  check: 'off',
  free: [],
  limit: null,
  harden: false,
  ownErrors: false,
  pause: false,
}
export const HOST_KINDS: Record<HostKind, string> = { proxy: 'Proxy', redirect: 'Umleitung', closed: 'Gesperrt' }
export const ROLES: Record<Role, string> = { admin: 'Verwalten', viewer: 'Nur ansehen' }
export const MEASURES: Record<MeasureKind, string> = {
  http: 'HTTP',
  https: 'HTTPS, bestehende Verbindungen',
  handshake: 'HTTPS, neue Verbindung je Anfrage',
}
