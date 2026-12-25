import { createHash, createPublicKey, sign, type KeyObject } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'
import { certificateRequest, freshKey, keyText } from './der.ts'

export const LETS_ENCRYPT = 'https://acme-v02.api.letsencrypt.org/directory'
export const LETS_ENCRYPT_STAGING = 'https://acme-staging-v02.api.letsencrypt.org/directory'

export interface Order {
  directory: string
  email: string
  account: KeyObject
  domains: string[]
  publish: (token: string, answer: string) => Promise<unknown>
  retract: (token: string) => Promise<unknown>
  pause?: (ms: number) => Promise<unknown>
}

interface Problem {
  type?: string
  detail?: string
  identifier?: { value: string }
  subproblems?: Problem[]
}

interface Challenge {
  type: string
  url: string
  token: string
  error?: Problem
}

interface Authorization {
  status: string
  identifier: { value: string }
  challenges: Challenge[]
}

interface OrderAnswer {
  status: string
  authorizations: string[]
  finalize: string
  certificate?: string
  error?: Problem
}

export class AcmeError extends Error {
  readonly kind: string
  readonly retryAfter: number | null

  constructor(message: string, kind = 'unknown', retryAfter: number | null = null) {
    super(message)
    this.kind = kind
    this.retryAfter = retryAfter
  }
}

const REASONS: Record<string, (domain: string) => string> = {
  dns: (domain) => `Für ${domain} gibt es noch keinen DNS-Eintrag, der auf diesen Server zeigt`,
  connection: (domain) => `Let’s Encrypt erreicht ${domain} nicht auf Port 80`,
  unauthorized: (domain) => `Unter ${domain} antwortet ein anderer Server`,
  caa: (domain) => `Ein CAA-Eintrag von ${domain} erlaubt Let’s Encrypt nicht`,
  rejectedIdentifier: (domain) => `Let’s Encrypt stellt für ${domain} kein Zertifikat aus`,
  rateLimited: () => 'Let’s Encrypt nimmt gerade keine weiteren Anfragen für diese Domains an',
  invalidContact: () => 'Let’s Encrypt nimmt die E-Mail-Adresse aus den Einstellungen nicht an',
}

function explain(problem: Problem | undefined, domains: string[], retryAfter: number | null = null): AcmeError {
  const real = problem?.subproblems?.[0] ?? problem
  const kind = real?.type?.split(':').at(-1) ?? 'unknown'
  const reason = REASONS[kind]?.(real?.identifier?.value ?? domains[0] ?? 'diese Domain')
  return new AcmeError(reason ?? `Let’s Encrypt meldet: ${real?.detail ?? 'unbekannter Fehler'}`, kind, retryAfter)
}

const encode = (value: Uint8Array | string) => Buffer.from(value).toString('base64url')

export function thumbprint(account: KeyObject): string {
  const { crv, kty, x, y } = createPublicKey(account).export({ format: 'jwk' })
  return createHash('sha256').update(JSON.stringify({ crv, kty, x, y })).digest('base64url')
}

export async function orderCertificate({ directory, email, account, domains, publish, retract, pause = sleep }: Order) {
  const reach = (url: string, init?: RequestInit) =>
    fetch(url, { ...init, signal: AbortSignal.timeout(30_000) }).catch(() => {
      throw new AcmeError('Let’s Encrypt ist gerade nicht erreichbar', 'offline')
    })
  const places = (await (await reach(directory)).json()) as { newNonce: string; newAccount: string; newOrder: string }
  let nonce: string | null = null
  let name: string | null = null

  const post = async (url: string, payload: unknown, tries = 4): Promise<Response> => {
    nonce ??= (await reach(places.newNonce, { method: 'HEAD' })).headers.get('replay-nonce')
    const { crv, kty, x, y } = createPublicKey(account).export({ format: 'jwk' })
    const head = encode(JSON.stringify({ alg: 'ES256', nonce, url, ...(name ? { kid: name } : { jwk: { crv, kty, x, y } }) }))
    const body = payload === null ? '' : encode(JSON.stringify(payload))
    const signature = encode(sign('sha256', Buffer.from(`${head}.${body}`), { key: account, dsaEncoding: 'ieee-p1363' }))
    const answer = await reach(url, {
      method: 'POST',
      headers: { 'content-type': 'application/jose+json' },
      body: JSON.stringify({ protected: head, payload: body, signature }),
    })
    nonce = answer.headers.get('replay-nonce')
    if (answer.ok) return answer
    const problem = (await answer.json().catch(() => ({}))) as Problem
    if (problem.type?.endsWith(':badNonce') && tries > 0) return post(url, payload, tries - 1)
    throw explain(problem, domains, Number(answer.headers.get('retry-after')) || null)
  }

  const settle = async <T extends { status: string }>(url: string, open: string[]): Promise<T> => {
    for (let round = 0; round < 40; round++) {
      const answer = await post(url, null)
      const state = (await answer.json()) as T
      if (!open.includes(state.status)) return state
      await pause((Number(answer.headers.get('retry-after')) || Math.min(1 + round, 5)) * 1000)
    }
    throw new AcmeError('Let’s Encrypt braucht gerade zu lange', 'timeout')
  }

  const joined = await post(places.newAccount, { termsOfServiceAgreed: true, ...(email ? { contact: [`mailto:${email}`] } : {}) })
  name = joined.headers.get('location')
  const placed = await post(places.newOrder, { identifiers: domains.map((value) => ({ type: 'dns', value })) })
  const address = placed.headers.get('location')!
  const order = (await placed.json()) as OrderAnswer
  const tokens: string[] = []
  try {
    for (const url of order.authorizations) {
      const permit = (await (await post(url, null)).json()) as Authorization
      if (permit.status === 'valid') continue
      const challenge = permit.challenges.find(({ type }) => type === 'http-01')
      if (!challenge) throw new AcmeError(`Let’s Encrypt bietet für ${permit.identifier.value} keine Prüfung über Port 80 an`, 'challenge')
      tokens.push(challenge.token)
      await publish(challenge.token, `${challenge.token}.${thumbprint(account)}`)
      await post(challenge.url, {})
      const result = await settle<Authorization>(url, ['pending', 'processing'])
      if (result.status !== 'valid')
        throw explain({ identifier: result.identifier, ...result.challenges.find(({ error }) => error)?.error }, [permit.identifier.value])
    }
    const key = freshKey()
    await settle<OrderAnswer>(address, ['pending'])
    await post(order.finalize, { csr: encode(certificateRequest(domains, key)) })
    const finished = await settle<OrderAnswer>(address, ['ready', 'processing'])
    if (finished.status !== 'valid' || !finished.certificate) throw explain(finished.error, domains)
    const chain = await (await post(finished.certificate, null)).text()
    return { chain, key: keyText(key) }
  } finally {
    for (const token of tokens) await retract(token)
  }
}
