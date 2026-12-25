import { createPrivateKey, X509Certificate } from 'node:crypto'
import { isIP } from 'node:net'
import { domainToASCII } from 'node:url'
import { z } from 'zod'
import {
  OPEN,
  PROVIDERS,
  type AccessInput,
  type GeneralSettings,
  type HostInput,
  type PageLook,
  type ProviderInput,
  type ShieldSettings,
  type StreamInput,
} from '../shared/types.ts'
import { parseNetwork } from './proxy/networks.ts'
import { BIGGEST_PAGE, forProxy, PAGE_KINDS, pageHtml, statusOf } from './proxy/pages.ts'

const LABEL = '[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?'
const DOMAIN = new RegExp(`^(?:\\*\\.)?(?:${LABEL}\\.)*${LABEL}$`)
const MACHINE = /^[a-z0-9_](?:[a-z0-9_.-]*[a-z0-9_])?$/

const DOMAIN_HINT = 'Trag Domains wie app.example.com ein'

export const domain = z
  .string()
  .trim()
  .regex(/^[^\s/:?#@\\]+$/, DOMAIN_HINT)
  .transform((value) => (value.startsWith('*.') ? `*.${domainToASCII(value.slice(2))}` : domainToASCII(value)).toLowerCase())
  .refine((value) => value.length <= 253 && DOMAIN.test(value) && isIP(value) === 0, DOMAIN_HINT)

const machine = z
  .string()
  .trim()
  .toLowerCase()
  .transform((value) => value.replace(/^\[(.*)\]$/, '$1'))
  .refine((value) => value !== '', 'Trag einen Namen oder eine IP-Adresse ein')
  .refine(
    (value) => value === '' || isIP(value) > 0 || (value.length <= 253 && MACHINE.test(value)),
    'Nur der Name oder die IP-Adresse, ohne http:// und Port',
  )

const port = z
  .number('Trag einen Port ein')
  .int('Trag einen Port ein')
  .min(1, 'Ports gehen von 1 bis 65535')
  .max(65535, 'Ports gehen von 1 bis 65535')

const url = z
  .string()
  .trim()
  .transform((value, context) => {
    const parsed = URL.canParse(value) ? new URL(value) : null
    if (parsed && /^https?:$/.test(parsed.protocol) && parsed.href.length <= 2000 && !/\s/.test(parsed.href)) return parsed.href
    context.addIssue({ code: 'custom', message: 'Trag eine Adresse wie https://www.example.com ein' })
    return z.NEVER
  })

const target = z.object({ scheme: z.enum(['http', 'https']), host: machine, port, verify: z.boolean().default(false) })

const path = z
  .string()
  .trim()
  .max(200, 'Höchstens 200 Zeichen')
  .regex(/^\/[^\s?#"\\]+$/, 'Ein Pfad beginnt mit / und hat keine Leerzeichen, zum Beispiel /api')

const unique = (values: string[]) => new Set(values).size === values.length

const guard = {
  ai: z.enum(['allow', 'training', 'all']).default('allow'),
  scrapers: z.boolean().default(false),
  check: z.enum(['off', 'suspicious', 'all']).default('off'),
  free: z.array(path).max(50, 'Höchstens 50 Pfade').refine(unique, 'Ein Pfad steht doppelt da').default([]),
  limit: z
    .number('Trag eine Zahl ein')
    .int('Trag eine ganze Zahl ein')
    .min(5, 'Mindestens 5 Anfragen')
    .max(100_000, 'Höchstens 100.000 Anfragen')
    .nullable()
    .default(null),
  harden: z.boolean().default(false),
  ownErrors: z.boolean().default(false),
  pause: z.boolean().default(false),
  sockets: z.boolean().default(true),
  idle: z
    .number('Trag eine Zahl ein')
    .int('Trag eine ganze Zahl ein')
    .min(1, 'Mindestens eine Minute')
    .max(10_080, 'Höchstens eine Woche')
    .default(OPEN.idle),
  cloudflare: z.enum(['off', 'on', 'only']).default('off'),
  log: z.enum(['same', 'full', 'short', 'off']).default('same'),
}

export const hostInput = z
  .object({
    kind: z.enum(['proxy', 'redirect', 'closed']),
    domains: z
      .array(domain)
      .min(1, 'Trag mindestens eine Domain ein')
      .max(100, 'Höchstens 100 Domains')
      .refine(unique, 'Eine Domain steht doppelt da'),
    target: target.nullable().default(null),
    paths: z
      .array(target.extend({ path }))
      .max(50, 'Höchstens 50 Pfade')
      .refine((paths) => unique(paths.map((entry) => entry.path)), 'Ein Pfad steht doppelt da')
      .default([]),
    redirect: z
      .object({
        url,
        code: z.union([z.literal(301), z.literal(302), z.literal(307), z.literal(308)]),
        keepPath: z.boolean(),
      })
      .nullable()
      .default(null),
    https: z.enum(['auto', 'own', 'off']),
    forceHttps: z.boolean().default(true),
    hsts: z.enum(['off', 'host', 'all']).default('off'),
    blockAttacks: z.boolean().default(false),
    cache: z.boolean().default(false),
    accessId: z.number().int().nullable().default(null),
    enabled: z.boolean().default(true),
    ...guard,
  })
  .superRefine((host, context) => {
    if (host.kind === 'proxy' && !host.target) context.addIssue({ code: 'custom', path: ['target', 'host'], message: 'Trag ein Ziel ein' })
    if (host.kind === 'redirect' && !host.redirect)
      context.addIssue({ code: 'custom', path: ['redirect', 'url'], message: 'Trag die neue Adresse ein' })
    if (host.https === 'auto' && host.domains.some((name) => name.startsWith('*.')))
      context.addIssue({
        code: 'custom',
        path: ['https'],
        message: 'Für Platzhalter wie *.example.com brauchst du ein eigenes Zertifikat. Let’s Encrypt prüft sie nur über DNS',
      })
    if (host.https === 'auto' && host.domains.some((name) => !name.includes('.')))
      context.addIssue({ code: 'custom', path: ['https'], message: 'Let’s Encrypt braucht öffentliche Domains, also mit Punkt' })
  })
  .transform((host): HostInput => ({
    ...host,
    ...(host.kind === 'proxy' ? {} : { ...OPEN, cloudflare: host.cloudflare, log: host.log }),
    target: host.kind === 'proxy' ? host.target : null,
    paths: host.kind === 'proxy' ? host.paths : [],
    redirect: host.kind === 'redirect' ? host.redirect : null,
    cache: host.kind === 'proxy' && host.cache,
    blockAttacks: host.kind === 'proxy' && host.blockAttacks,
    accessId: host.kind === 'proxy' ? host.accessId : null,
  }))

export const streamInput = z.object({
  name: z.string().trim().min(1, 'Trag einen Namen ein').max(80, 'Höchstens 80 Zeichen'),
  port,
  host: machine,
  targetPort: port,
  enabled: z.boolean().default(true),
}) satisfies z.ZodType<StreamInput>

const network = z.string().transform((value, context) => {
  const parsed = parseNetwork(value)
  if (parsed) return parsed.text
  context.addIssue({ code: 'custom', message: 'Trag Adressen wie 203.0.113.7 oder Netze wie 203.0.113.0/24 ein' })
  return z.NEVER
})

export const accessInput = z
  .object({
    name: z.string().trim().min(1, 'Trag einen Namen ein').max(80, 'Höchstens 80 Zeichen'),
    mode: z.enum(['all', 'any']),
    networks: z.array(network).max(500, 'Höchstens 500 Netze').default([]),
    users: z
      .array(
        z.object({
          name: z
            .string()
            .trim()
            .min(1, 'Trag einen Namen ein')
            .max(64, 'Höchstens 64 Zeichen')
            .regex(/^[^:\p{Cc}]+$/u, 'Ein Doppelpunkt geht hier nicht'),
          password: z.string().max(200, 'Höchstens 200 Zeichen').optional(),
        }),
      )
      .max(500, 'Höchstens 500 Personen')
      .refine((users) => unique(users.map(({ name }) => name)), 'Ein Name steht doppelt da')
      .default([]),
    forwardLogin: z.boolean().default(false),
  })
  .refine(({ networks, users }) => networks.length + users.length > 0, {
    path: ['networks'],
    message: 'Erlaub mindestens ein Netz oder eine Person',
  }) satisfies z.ZodType<AccessInput>

export const certificateInput = z.object({ chain: z.string().trim(), key: z.string().trim() }).transform(({ chain, key }, context) => {
  const refuse = (field: 'chain' | 'key', message: string) => {
    context.addIssue({ code: 'custom', path: [field], message })
    return z.NEVER
  }
  const blocks = chain.match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g)
  if (!blocks) return refuse('chain', 'Füg das Zertifikat als PEM-Text ein, er beginnt mit BEGIN CERTIFICATE')
  if (/ENCRYPTED/.test(key)) return refuse('key', 'Der Schlüssel ist mit einem Passwort geschützt. Entfern es vorher')
  let leaf: X509Certificate
  try {
    leaf = new X509Certificate(blocks[0])
    for (const block of blocks.slice(1)) new X509Certificate(block)
  } catch {
    return refuse('chain', 'Das Zertifikat ist nicht lesbar')
  }
  let secret: string
  try {
    const parsed = createPrivateKey(key)
    if (!leaf.checkPrivateKey(parsed)) return refuse('key', 'Der Schlüssel passt nicht zum Zertifikat')
    secret = String(parsed.export({ type: 'pkcs8', format: 'pem' }))
  } catch {
    return refuse('key', 'Der Schlüssel ist nicht lesbar. Er beginnt mit BEGIN PRIVATE KEY')
  }
  const domains = certificateDomains(leaf)
  if (domains.length === 0) return refuse('chain', 'In dem Zertifikat steht keine Domain')
  if (Date.parse(leaf.validTo) < Date.now()) return refuse('chain', 'Das Zertifikat ist schon abgelaufen')
  return { chain: `${blocks.join('\n')}\n`, key: secret, domains }
})

export const certificateDomains = (leaf: X509Certificate): string[] =>
  [...(leaf.subjectAltName ?? '').matchAll(/DNS:([^,\s]+)/g)].map(([, name]) => name!.toLowerCase())

const email = z.email('Trag eine gültige E-Mail-Adresse ein').max(200, 'Höchstens 200 Zeichen')
const password = z.string().min(10, 'Nimm mindestens 10 Zeichen').max(200, 'Höchstens 200 Zeichen')
const person = z.string().trim().min(1, 'Trag einen Namen ein').max(80, 'Höchstens 80 Zeichen')

const share = z
  .number('Trag eine Zahl ein')
  .int('Trag eine ganze Zahl ein')
  .min(0, 'Zwischen 0 und 100')
  .max(100, 'Zwischen 0 und 100')
  .default(0)

export const settingsInput = z
  .object({
    fallback: z.enum(['page', 'close', 'redirect']),
    fallbackUrl: z.string().trim(),
    email: z.union([z.literal(''), email]),
    staging: z.boolean(),
    http3: z.boolean(),
    compress: z.boolean(),
    log: z.enum(['full', 'short', 'off']),
    trusted: z.array(network).max(500, 'Höchstens 500 Netze'),
    warnCpu: share,
    warnMemory: share,
    warnDisk: share,
  })
  .transform((settings, context): GeneralSettings => {
    if (settings.fallback !== 'redirect') return { ...settings, fallbackUrl: '' }
    const parsed = url.safeParse(settings.fallbackUrl)
    if (parsed.success) return { ...settings, fallbackUrl: parsed.data }
    context.addIssue({ code: 'custom', path: ['fallbackUrl'], message: parsed.error.issues[0]!.message })
    return z.NEVER
  })

export const shieldInput = z.object({
  alarm: z.boolean(),
  banAfter: z.number().int().min(0).max(1000),
  banMinutes: z.number().int().min(1).max(525_600),
  friends: z.array(network).max(500, 'Höchstens 500 Netze'),
  bots: z
    .array(
      z
        .string()
        .trim()
        .min(3, 'Mindestens 3 Zeichen')
        .max(80, 'Höchstens 80 Zeichen')
        .regex(/^[^\s#;"'\\]+$/, 'Nimm ein Wort ohne Leerzeichen, zum Beispiel ExampleBot'),
    )
    .max(200, 'Höchstens 200 Namen'),
}) satisfies z.ZodType<ShieldSettings>

export const banInput = z.object({
  network,
  minutes: z.number().int().min(1).max(525_600).nullable(),
  detail: z.string().trim().max(200, 'Höchstens 200 Zeichen').default(''),
})

const LOGO = /^data:image\/(?:svg\+xml|png|webp|jpeg);base64,[A-Za-z0-9+/]+=*$/

export const lookInput = z
  .object({
    name: z.string().trim().max(60, 'Höchstens 60 Zeichen'),
    logo: z.union([z.literal(''), z.string().regex(LOGO, 'Nimm ein Bild als SVG, PNG, WebP oder JPEG')]),
    accent: z.union([z.literal(''), z.string().regex(/^#[\da-f]{6}$/i, 'Trag eine Farbe wie #12a37f ein')]),
    theme: z.enum(['dark', 'light', 'auto']),
    language: z.enum(['auto', 'de', 'en']),
    contact: z.union([z.literal(''), z.email('Trag eine E-Mail oder eine Adresse mit https:// ein'), url]),
    credit: z.boolean(),
    texts: z.partialRecord(
      z.enum(PAGE_KINDS),
      z.object({ title: z.string().max(120, 'Höchstens 120 Zeichen'), text: z.string().max(600, 'Höchstens 600 Zeichen') }),
    ),
    html: z.partialRecord(z.enum(PAGE_KINDS), z.string()),
  })
  .superRefine((look, context) => {
    for (const kind of PAGE_KINDS)
      if (Buffer.byteLength(forProxy(pageHtml(kind, look), statusOf(kind))) > BIGGEST_PAGE)
        context.addIssue({
          code: 'custom',
          path: look.html[kind] ? ['html', kind] : ['logo'],
          message: look.html[kind] ? 'Die Seite ist zu groß, höchstens 26 KB' : 'Das Bild ist zu groß, höchstens etwa 10 KB',
        })
  }) satisfies z.ZodType<PageLook>

export const setupInput = z.object({ code: z.string().trim().toUpperCase(), name: person, email, password })
export const loginInput = z.object({ email: z.string().trim(), password: z.string() })
export const userInput = z.object({ name: person, email, password, role: z.enum(['admin', 'viewer']) })
export const userChange = z.object({
  name: person,
  email,
  role: z.enum(['admin', 'viewer']),
  password: z.union([z.literal(''), password]).default(''),
})
export const passwordInput = z.object({ current: z.string(), next: password })
export const codeInput = z.object({ code: z.string().trim().max(40) })
export const confirmInput = z.object({ password: z.string() })
export const passkeyInput = z.object({ ticket: z.string().max(100), response: z.looseObject({ id: z.string().max(2000) }) })
export const passkeyName = z.object({ name: z.string().trim().max(60, 'Höchstens 60 Zeichen').default('') })

export const providerInput = z
  .object({
    kind: z.enum(['github', 'google', 'discord', 'oidc']),
    name: z.string().trim().max(40, 'Höchstens 40 Zeichen').default(''),
    issuer: z.string().trim().default(''),
    clientId: z.string().trim().min(1, 'Trag die Client-ID ein').max(500, 'Höchstens 500 Zeichen'),
    clientSecret: z.string().trim().max(2000, 'Höchstens 2000 Zeichen').default(''),
    byEmail: z.boolean().default(false),
    enabled: z.boolean().default(true),
  })
  .transform((provider, context): ProviderInput => {
    if (provider.kind !== 'oidc') return { ...provider, name: PROVIDERS[provider.kind], issuer: '' }
    if (!provider.name) context.addIssue({ code: 'custom', path: ['name'], message: 'Trag einen Namen ein, zum Beispiel Authentik' })
    const issuer = provider.issuer.replace(/\/\.well-known\/openid-configuration\/?$/, '')
    if (!URL.canParse(issuer) || !isSafeIssuer(new URL(issuer)))
      context.addIssue({ code: 'custom', path: ['issuer'], message: 'Trag die Adresse des Anbieters ein, sie beginnt mit https://' })
    return { ...provider, issuer }
  })

export const isSafeIssuer = ({ protocol, hostname }: URL) =>
  protocol === 'https:' || (protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(hostname))

export const templateInput = z.object({
  name: z.string().trim().min(1, 'Trag einen Namen ein').max(60, 'Höchstens 60 Zeichen'),
  hostId: z.number().int(),
})
export const measureInput = z.object({ kind: z.enum(['http', 'https', 'handshake']) })
