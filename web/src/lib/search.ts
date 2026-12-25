import { useNavigate, useSearch } from '@tanstack/react-router'
import { useCallback } from 'react'

const KEYS = ['q', 'status', 'open', 'view', 'span'] as const

export type Search = Partial<Record<(typeof KEYS)[number], string>>

export function readSearch(raw: Record<string, unknown>): Search {
  const search: Search = {}
  for (const key of KEYS) {
    const value = raw[key]
    if (typeof value === 'string' && value !== '') search[key] = value
  }
  return search
}

export const parseSearch = (text: string) => Object.fromEntries(new URLSearchParams(text))

export function stringifySearch(search: Record<string, unknown>): string {
  const query = new URLSearchParams(Object.entries(readSearch(search)))
  return query.size > 0 ? `?${query}` : ''
}

export function useFilters(): [Search, (patch: Search) => void] {
  const search = useSearch({ strict: false }) as Search
  const navigate = useNavigate()
  const update = useCallback(
    (patch: Search) => {
      void navigate({
        to: '.',
        resetScroll: false,
        search: (before: Search) => readSearch({ ...before, ...patch }),
      } as Parameters<typeof navigate>[0])
    },
    [navigate],
  )
  return [search, update]
}
