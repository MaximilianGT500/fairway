import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import type { ImportDone, ImportDraft, Saved } from '../../shared/types.ts'
import { loginHash } from '../auth.ts'
import type { Control } from '../control.ts'
import { Refusal } from '../refusal.ts'
import type { Store } from '../store.ts'
import { draftFrom, type Draft, type NewList } from './draft.ts'
import type { Found } from './found.ts'

const PATIENCE = 30 * 60 * 1000
const MOST_LISTS = 62

export interface ImportWorld {
  store: Store
  control: Control
  ownPorts: number[]
  uiPort: number
  inContainer?: boolean
}

export function createImports({
  store,
  control,
  ownPorts,
  uiPort,
  inContainer = existsSync('/.dockerenv') || existsSync('/run/.containerenv'),
}: ImportWorld) {
  let current: { id: string; draft: Draft } | null = null
  let forget: NodeJS.Timeout | undefined

  const sameList = (list: NewList) =>
    store
      .all<{ id: number; networks: string; forward_login: number }>(
        'select id, networks, forward_login from access where name = ? and mode = ?',
        list.name,
        list.mode,
      )
      .find((row) => {
        const known = new Map(
          store
            .all<{ name: string; hash: string }>('select name, hash from logins where access_id = ?', row.id)
            .map(({ name, hash }) => [name, hash]),
        )
        return (
          row.networks === JSON.stringify(list.networks) &&
          row.forward_login === (list.forwardLogin ? 1 : 0) &&
          known.size === list.people.length &&
          list.people.every((person) =>
            person.known ? known.get(person.name) === loginHash(store.loginKey, person.name, person.password) : known.has(person.name),
          )
        )
      })?.id

  const saveList = (list: NewList): number => {
    const taken = new Set(store.all<{ slot: number }>('select slot from access').map(({ slot }) => slot))
    const slot = Array.from({ length: MOST_LISTS }, (_, index) => index).find((index) => !taken.has(index))
    if (slot === undefined) throw new Refusal(409, `Mehr als ${MOST_LISTS} Zugriffslisten gehen nicht. Wähl ein paar Hosts ab`)
    const { id } = store.run(
      'insert into access (slot, name, mode, networks, forward_login, created_at) values (?, ?, ?, ?, ?, ?)',
      slot,
      store.one('select 1 as known from access where name = ?', list.name) ? `${list.name} (NginxProxyManager)` : list.name,
      list.mode,
      JSON.stringify(list.networks),
      list.forwardLogin ? 1 : 0,
      Date.now(),
    )
    for (const { name, password } of list.people)
      store.run('insert into logins (access_id, name, hash) values (?, ?, ?)', id, name, loginHash(store.loginKey, name, password))
    return id
  }

  const chosen = (draft: Draft, skip: Set<string>) => {
    const hosts = [...draft.hosts.values()].filter(({ key }) => !skip.has(key))
    const lists = [...new Set(hosts.flatMap(({ listId }) => (listId === null ? [] : [draft.lists.get(listId)!])))]
    const certificates = [
      ...new Set(hosts.flatMap(({ certificateId }) => (certificateId === null ? [] : [draft.certificates.get(certificateId)!]))),
    ]
    const streams = [...draft.streams].filter(([key]) => !skip.has(key)).map(([, stream]) => stream)
    return { hosts, lists, certificates, streams }
  }

  return {
    async look(found: Found): Promise<ImportDraft> {
      const draft = draftFrom(found, {
        takenDomains: new Set(store.all<{ name: string }>('select name from domains').map(({ name }) => name)),
        takenPorts: new Set(control.streams().map(({ port }) => port)),
        ownPorts,
        uiPort,
        inContainer,
        fallback: store.settings().fallback,
      })
      const id = randomBytes(12).toString('base64url')
      current = { id, draft }
      clearTimeout(forget)
      forget = setTimeout(() => (current = null), PATIENCE).unref()

      const { hosts, lists, certificates, streams } = chosen(draft, new Set())
      const machines = [
        ...hosts.flatMap(({ input }) => [...(input.target ? [input.target.host] : []), ...input.paths.map(({ host }) => host)]),
        ...streams.map(({ host }) => host),
      ]
      await control.names.prepare(machines)
      return {
        id,
        items: draft.items,
        lists: lists.map(({ name }) => name),
        certificates: certificates.length,
        fallback: draft.fallback?.kind ?? null,
        unknown: [...new Set(machines)].filter((name) => !control.names.resolve(name)),
        ports: streams.map(({ port }) => port),
        inContainer,
      }
    },
    async take(id: string, skip: string[], user: string): Promise<Saved<ImportDone>> {
      if (current?.id !== id) throw new Refusal(404, 'Diese Auswahl ist nicht mehr da. Lies den NginxProxyManager noch einmal ein')
      const { draft } = current
      const { hosts, lists, certificates, streams } = chosen(draft, new Set(skip))
      if (hosts.length + streams.length === 0) throw new Refusal(400, 'Wähl mindestens einen Host oder Stream aus')
      const notes = new Map(draft.items.map((item) => [item.key, item.notes.join(' ')]))
      const saved = await control.change((): ImportDone => {
        const ids = new Map(lists.map((list) => [list.oldId, sameList(list) ?? saveList(list)]))
        const adopted = certificates.filter((certificate) => control.certificates.adopt(certificate)).length
        for (const { key, input, listId } of hosts) {
          for (const name of input.domains)
            if (store.one('select 1 as known from domains where name = ?', name))
              throw new Refusal(409, `${name} gibt es inzwischen in Fairway. Lies den NginxProxyManager noch einmal ein`)
          control.saveHost({ ...input, accessId: listId === null ? null : ids.get(listId)! })
          store.note(user, 'Host übernommen', input.domains[0]!, notes.get(key))
        }
        for (const { name, port, host, targetPort, enabled } of streams) {
          store.run(
            'insert into streams (name, port, host, target_port, enabled, created_at) values (?, ?, ?, ?, ?, ?)',
            name,
            port,
            host,
            targetPort,
            enabled ? 1 : 0,
            Date.now(),
          )
          store.note(user, 'Stream übernommen', name)
        }
        if (draft.fallback) store.saveSettings({ ...store.settings(), fallback: draft.fallback.kind, fallbackUrl: draft.fallback.url })
        return { hosts: hosts.length, streams: streams.length, lists: lists.length, certificates: adopted }
      })
      current = null
      void control.certificates.care()
      return saved
    },
  }
}

export type Imports = ReturnType<typeof createImports>
