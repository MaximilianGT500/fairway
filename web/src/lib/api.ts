import { QueryCache, QueryClient, keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { Session } from '@shared/types.ts'

export type QueryParams = Record<string, string | number | undefined>

export class ApiError extends Error {
  readonly status: number
  readonly fields: Record<string, string>

  constructor(status: number, message: string, fields: Record<string, string> = {}) {
    super(message)
    this.status = status
    this.fields = fields
  }
}

async function request<T>(address: string, init: RequestInit): Promise<T> {
  const response = await fetch(address, init).catch((error: unknown) => {
    throw init.signal?.aborted ? error : new Error('Der Server ist gerade nicht erreichbar', { cause: error })
  })
  const body = (await response.json().catch(() => null)) as (T & { error?: string; fields?: Record<string, string> }) | null
  if (!response.ok) throw new ApiError(response.status, body?.error ?? `Der Server antwortet mit HTTP ${response.status}`, body?.fields)
  return body as T
}

export function get<T>(path: string, params: QueryParams = {}, signal?: AbortSignal): Promise<T> {
  const query = new URLSearchParams(Object.entries(params).flatMap(([key, value]) => (value ? [[key, String(value)]] : [])))
  return request<T>(`/api/${path}${query.size > 0 ? `?${query}` : ''}`, { signal: signal ?? null })
}

export function send<T = { ok: boolean }>(method: 'POST' | 'PUT' | 'DELETE', path: string, body?: unknown): Promise<T> {
  return request<T>(`/api/${path}`, {
    method,
    headers: { 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
}

export const upload = <T>(path: string, file: Blob): Promise<T> =>
  request<T>(`/api/${path}`, { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: file })

export const queries: QueryClient = new QueryClient({
  queryCache: new QueryCache({
    onError: (error, query) => {
      if (error instanceof ApiError && error.status === 401 && query.queryKey[0] !== 'session')
        void queries.invalidateQueries({ queryKey: ['session'] })
    },
  }),
  defaultOptions: {
    queries: {
      staleTime: 5000,
      placeholderData: keepPreviousData,
      retry: (failures, error) => !(error instanceof ApiError && error.status < 500) && failures < 2,
    },
  },
})

export const useApi = <T>(path: string, params: QueryParams = {}, { enabled = true, every }: { enabled?: boolean; every?: number } = {}) =>
  useQuery<T, Error>({
    queryKey: [path, params],
    queryFn: ({ signal }) => get<T>(path, params, signal),
    enabled,
    ...(every ? { refetchInterval: every } : {}),
  })

export const useSession = () => useApi<Session>('session')

export const useAdmin = () => useSession().data?.user?.role === 'admin'

export function useSend<TInput = void, TOutput = { ok: boolean }>(
  work: (input: TInput) => Promise<TOutput>,
  touches: string[],
  gone?: string,
) {
  const client = useQueryClient()
  return useMutation<TOutput, Error, TInput>({
    mutationFn: work,
    onSuccess: () => {
      if (gone) client.removeQueries({ queryKey: [gone] })
    },
    onSettled: () =>
      client.invalidateQueries({
        predicate: ({ queryKey }) => touches.some((area) => queryKey[0] === area || String(queryKey[0]).startsWith(`${area}/`)),
      }),
  })
}
