import { z } from 'zod'
import { unzip } from './archive.ts'
import { ImportError, understand, type Found, type Pems, type Rows } from './found.ts'

const PATIENCE = 15_000

export const addressInput = z.object({
  address: z
    .string()
    .trim()
    .transform((value, context) => {
      const full = /^https?:\/\//i.test(value) ? value : `http://${value}`
      if (value !== '' && !/\s/.test(value) && URL.canParse(full)) return new URL(full).origin
      context.addIssue({ code: 'custom', message: 'Trag eine Adresse wie http://192.0.2.10:81 ein' })
      return z.NEVER
    }),
  email: z.string().trim().min(1, 'Trag die E-Mail-Adresse ein, mit der du dich dort anmeldest'),
  password: z.string().min(1, 'Trag das Passwort dazu ein'),
  code: z.string().trim().default(''),
})
export type AddressInput = z.infer<typeof addressInput>

const entrance = z.union([z.object({ token: z.string() }), z.object({ requires_2fa: z.literal(true), challenge_token: z.string() })])

export async function readAddress({ address, email, password, code }: AddressInput): Promise<Found | 'code'> {
  const ask = (path: string, init: RequestInit = {}) =>
    fetch(`${address}/api/${path}`, { redirect: 'error', signal: AbortSignal.timeout(PATIENCE), ...init }).catch((error: Error) => {
      const moved = String((error.cause as Error | undefined)?.message ?? '').includes('redirect')
      throw new ImportError(
        moved ? `${address} leitet weiter. Trag die Adresse ein, bei der du ankommst` : `Unter ${address} antwortet niemand`,
        'address',
      )
    })
  const enter = async (path: string, body: object) => {
    const response = await ask(path, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
    const parsed = entrance.safeParse(await response.json().catch(() => null))
    return response.ok && parsed.success ? parsed.data : null
  }

  const greeting = (await (await ask('')).json().catch(() => null)) as { status?: string; version?: { major?: number } } | null
  if (greeting?.status !== 'OK' || greeting.version?.major === undefined)
    throw new ImportError(`Unter ${address} läuft kein NginxProxyManager`, 'address')

  let entered = await enter('tokens', { identity: email, secret: password })
  if (!entered) throw new ImportError('E-Mail oder Passwort stimmt nicht', 'password')
  if ('requires_2fa' in entered) {
    if (!code) return 'code'
    entered = await enter('tokens/2fa', { challenge_token: entered.challenge_token, code })
    if (!entered || !('token' in entered)) throw new ImportError('Der Code stimmt nicht', 'code')
  }
  const headers = { authorization: `Bearer ${entered.token}` }
  const list = async (path: string) => {
    const response = await ask(path, { headers })
    const rows = (await response.json().catch(() => null)) as unknown
    if (response.ok && Array.isArray(rows)) return rows as Record<string, unknown>[]
    throw new ImportError(`Der NginxProxyManager gibt die Liste ${path.split('?')[0]} nicht heraus`)
  }

  const rows: Rows = {
    proxy_host: await list('nginx/proxy-hosts'),
    redirection_host: await list('nginx/redirection-hosts'),
    dead_host: await list('nginx/dead-hosts'),
    stream: await list('nginx/streams'),
    access_list: await list('nginx/access-lists?expand=items,clients'),
    certificate: await list('nginx/certificates'),
    setting: await list('settings').catch(() => []),
  }

  const pems: Pems = new Map()
  for (const { id, provider } of rows.certificate) {
    if (provider !== 'letsencrypt') continue
    const response = await ask(`nginx/certificates/${Number(id)}/download`, { headers }).catch(() => null)
    if (!response?.ok) continue
    const files = [...unzip(Buffer.from(await response.arrayBuffer()))]
    const part = (name: string) => files.find(([file]) => file.startsWith(name))?.[1] ?? ''
    pems.set(Number(id), { chain: part('fullchain'), key: part('privkey') })
  }
  return understand(rows, pems)
}
