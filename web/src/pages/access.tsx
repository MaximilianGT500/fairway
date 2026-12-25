import { Plus, X } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import type { AccessInput, AccessMode, AccessView, Saved } from '@shared/types.ts'
import { ApiError, send, useAdmin, useApi, useSend } from '../lib/api.ts'
import { date, plural } from '../lib/format.ts'
import { announce } from '../lib/live.ts'
import { useFilters } from '../lib/search.ts'
import { Button, Field, Input, ListInput, SecretInput, Segments, SwitchField } from '../ui/controls.tsx'
import { Empty, Facts, Loaded, Page, Section } from '../ui/layout.tsx'
import { complain, Confirm, Dialog, Drawer } from '../ui/overlay.tsx'
import { Table, type Column } from '../ui/table.tsx'

const TOUCHES = ['access', 'hosts', 'overview']

const MODES: { value: AccessMode; label: string }[] = [
  { value: 'all', label: 'Beides nötig' },
  { value: 'any', label: 'Eins reicht' },
]

const rule = ({ mode, networks, users }: AccessView) => {
  const net = networks.length > 0 && plural(networks.length, 'Netz', 'Netze')
  const people = users.length > 0 && plural(users.length, 'Person', 'Personen')
  return net && people ? `${net} ${mode === 'any' ? 'oder' : 'und'} ${people}` : net || people || 'Niemand'
}

const COLUMNS: Column<AccessView>[] = [
  { key: 'name', title: 'Name', render: (row) => <span className="font-medium break-words">{row.name}</span>, sort: (row) => row.name },
  { key: 'rule', title: 'Hinein darf', render: rule, cell: 'text-soft' },
  {
    key: 'hosts',
    title: 'Schützt',
    align: 'right',
    render: (row) => (row.hosts.length > 0 ? plural(row.hosts.length, 'Host', 'Hosts') : <span className="text-faint">Nichts</span>),
    sort: (row) => row.hosts.length,
    className: '@max-[34rem]:hidden',
  },
]

type Person = { name: string; password: string; stored: boolean; key: number }
type Draft = Omit<AccessInput, 'users'> & { users: Person[] }

function AccessForm({ list, onDone }: { list: AccessView | null; onDone: (saved: Saved<AccessView>) => void }) {
  const [draft, setDraft] = useState<Draft>(
    list
      ? { ...list, users: list.users.map(({ name }, key) => ({ name, password: '', stored: true, key })) }
      : { name: '', mode: 'all', networks: [], users: [], forwardLogin: false },
  )
  const save = useSend(({ name, mode, networks, users, forwardLogin }: Draft) => {
    const body: AccessInput = {
      name,
      mode,
      networks,
      forwardLogin,
      users: users.map((person) => ({ name: person.name, ...(person.password ? { password: person.password } : {}) })),
    }
    return list ? send<Saved<AccessView>>('PUT', `access/${list.id}`, body) : send<Saved<AccessView>>('POST', 'access', body)
  }, TOUCHES)
  const problems = save.error instanceof ApiError ? save.error.fields : {}
  const change = (patch: Partial<Draft>) => setDraft((before) => ({ ...before, ...patch }))
  const network = Object.entries(problems).filter(([key]) => key === 'networks' || key.startsWith('networks.'))
  const submit = (event: FormEvent) => {
    event.preventDefault()
    save.mutate(draft, {
      onSuccess: onDone,
      onError: (error) => {
        if (!(error instanceof ApiError) || Object.keys(error.fields).length === 0) complain(error)
      },
    })
  }
  return (
    <form onSubmit={submit} noValidate className="grid gap-6">
      <Field label="Name" error={problems.name}>
        {(id) => (
          <Input
            id={id}
            placeholder="Team"
            value={draft.name}
            aria-invalid={Boolean(problems.name)}
            onChange={(event) => change({ name: event.target.value })}
          />
        )}
      </Field>
      <Field label="Erlaubte Netze" error={network[0]?.[1]} hint="Einzelne Adressen oder ganze Netze. Leer heißt: von überall.">
        {(id) => (
          <ListInput
            id={id}
            placeholder="203.0.113.0/24"
            values={draft.networks}
            onChange={(networks) => change({ networks })}
            invalid={network.length > 0}
            problems={network.map(([key]) => Number(key.split('.')[1]))}
          />
        )}
      </Field>
      <div className="grid gap-2">
        <div className="flex items-center justify-between">
          <span className="text-sm font-medium">Personen mit Passwort</span>
          <Button
            icon={<Plus size={14} />}
            onClick={() =>
              change({
                users: [
                  ...draft.users,
                  { name: '', password: '', stored: false, key: Math.max(0, ...draft.users.map(({ key }) => key)) + 1 },
                ],
              })
            }
          >
            Person
          </Button>
        </div>
        {draft.users.length === 0 && <p className="text-xs text-faint">Ohne Personen fragt Fairway nicht nach einem Passwort.</p>}
        <ul className="grid gap-2">
          {draft.users.map((person, index) => {
            const update = (patch: Partial<Person>) =>
              change({ users: draft.users.map((entry) => (entry.key === person.key ? { ...entry, ...patch } : entry)) })
            const problem = problems[`users.${index}`] ?? problems[`users.${index}.name`] ?? problems[`users.${index}.password`]
            return (
              <li key={person.key} className="grid gap-1.5">
                <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)_auto] gap-2">
                  <Input
                    aria-label="Name"
                    placeholder="mia"
                    autoCapitalize="none"
                    value={person.name}
                    aria-invalid={Boolean(problem)}
                    onChange={(event) => update({ name: event.target.value, stored: false })}
                  />
                  <SecretInput
                    aria-label={`Passwort für ${person.name || 'die Person'}`}
                    stored={person.stored}
                    value={person.password}
                    onChange={(event) => update({ password: event.target.value })}
                  />
                  <Button
                    look="quiet"
                    aria-label={`${person.name || 'Person'} entfernen`}
                    icon={<X size={15} />}
                    className="size-9"
                    onClick={() => change({ users: draft.users.filter(({ key }) => key !== person.key) })}
                  />
                </div>
                {problem && <p className="text-xs text-fail">{problem}</p>}
              </li>
            )
          })}
        </ul>
        {problems.users && <p className="text-xs text-fail">{problems.users}</p>}
      </div>
      {draft.networks.length > 0 && draft.users.length > 0 && (
        <Field
          label="Netz und Passwort"
          hint={
            draft.mode === 'all'
              ? 'Nur wer aus einem erlaubten Netz kommt, darf sich anmelden.'
              : 'Aus den erlaubten Netzen geht es ohne Passwort, von überall sonst mit.'
          }
        >
          {() => (
            <div>
              <Segments label="Netz und Passwort" value={draft.mode} options={MODES} onChange={(mode) => change({ mode })} />
            </div>
          )}
        </Field>
      )}
      {draft.users.length > 0 && (
        <SwitchField
          label="Anmeldung an das Ziel weitergeben"
          hint="Nur nötig, wenn der Dienst dahinter dieselben Namen und Passwörter kennt."
          checked={draft.forwardLogin}
          onChange={(forwardLogin) => change({ forwardLogin })}
        />
      )}
      <div className="flex justify-end">
        <Button type="submit" look="solid" busy={save.isPending}>
          {list ? 'Speichern' : 'Liste anlegen'}
        </Button>
      </div>
    </form>
  )
}

function AccessDetails({ list, onClose, onEdit }: { list: AccessView; onClose: () => void; onEdit: () => void }) {
  const admin = useAdmin()
  const remove = useSend(() => send<Saved<null>>('DELETE', `access/${list.id}`), TOUCHES)
  return (
    <>
      <h2 className="pt-8 pb-6 text-xl font-medium tracking-[-0.015em] break-words">{list.name}</h2>
      <Section title="Angaben">
        <Facts
          items={[
            ['Hinein darf', rule(list)],
            [
              'Netze',
              list.networks.length > 0 ? (
                <ul key="networks" className="grid gap-1 font-mono text-xs text-soft">
                  {list.networks.map((network) => (
                    <li key={network}>{network}</li>
                  ))}
                </ul>
              ) : (
                'Alle'
              ),
            ],
            ['Personen', list.users.length > 0 ? list.users.map(({ name }) => name).join(', ') : 'Ohne Passwort'],
            ['Schützt', list.hosts.length > 0 ? list.hosts.join(', ') : 'Noch keinen Host'],
            ['Angelegt', date(list.createdAt)],
          ]}
        />
      </Section>
      {admin && (
        <div className="flex gap-2 border-t border-line pt-5">
          <Button onClick={onEdit}>Bearbeiten</Button>
          <Confirm
            trigger={<Button look="danger">Löschen</Button>}
            title={`${list.name} löschen?`}
            text="Netze und Personen dieser Liste verschwinden. Das lässt sich nicht zurücknehmen."
            action="Löschen"
            onConfirm={() =>
              remove.mutateAsync().then(
                ({ live }) => {
                  onClose()
                  announce('Zugriffsliste gelöscht', live)
                },
                (error: Error) => complain(error),
              )
            }
          />
        </div>
      )}
    </>
  )
}

export function AccessPage() {
  const [search, setFilters] = useFilters()
  const [form, setForm] = useState<{ list: AccessView | null } | null>(null)
  const admin = useAdmin()
  const lists = useApi<AccessView[]>('access')
  const open = lists.data?.find(({ id }) => String(id) === search.open)
  const add = () => setForm({ list: null })
  const close = () => setFilters({ open: '' })
  return (
    <Page
      title="Zugriffslisten"
      intro="Bestimmt, wer einen Host öffnen darf: nach Netz, nach Passwort oder nach beidem."
      actions={
        admin && (
          <Button look="solid" icon={<Plus size={14} />} onClick={add}>
            Liste anlegen
          </Button>
        )
      }
    >
      <Loaded query={lists}>
        {(rows) =>
          rows.length > 0 ? (
            <Table
              label="Zugriffslisten"
              rows={rows}
              columns={COLUMNS}
              id={(row) => String(row.id)}
              onOpen={(row) => setFilters({ open: String(row.id) })}
              active={search.open ?? null}
            />
          ) : (
            <Empty title="Noch keine Zugriffslisten" action={admin && <Button onClick={add}>Liste anlegen</Button>}>
              Ohne Liste sind deine Hosts für alle offen.
            </Empty>
          )
        }
      </Loaded>
      <Drawer open={Boolean(open)} onClose={close} title="Zugriffsliste">
        {open && <AccessDetails list={open} onClose={close} onEdit={() => setForm({ list: open })} />}
      </Drawer>
      <Dialog open={form !== null} onClose={() => setForm(null)} title={form?.list ? 'Liste bearbeiten' : 'Liste anlegen'} width="max-w-xl">
        <AccessForm
          list={form?.list ?? null}
          onDone={({ live }) => {
            setForm(null)
            announce(form?.list ? 'Zugriffsliste gespeichert' : 'Zugriffsliste angelegt', live)
          }}
        />
      </Dialog>
    </Page>
  )
}
