import { Link, useNavigate } from '@tanstack/react-router'
import { Plus } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { ROLES, type FallbackKind, type HostView, type LogRule, type Role, type Saved, type Settings, type User } from '@shared/types.ts'
import { ApiError, send, useAdmin, useApi, useSend, useSession } from '../lib/api.ts'
import { date, distance } from '../lib/format.ts'
import { announce } from '../lib/live.ts'
import { Button, Choice, CopyButton, Field, Input, ListInput, SecretInput, Segments, SwitchField } from '../ui/controls.tsx'
import { Columns, Loaded, Page, Raw, Section } from '../ui/layout.tsx'
import { StatusMark } from '../ui/marks.tsx'
import { complain, Confirm, Dialog, Drawer, notify } from '../ui/overlay.tsx'
import { Table, type Column } from '../ui/table.tsx'
import { Metrics, Providers } from './access-ways.tsx'
import { LOG_HINTS, LOG_TEXT } from './log.ts'

const FALLBACKS: { value: FallbackKind; label: string }[] = [
  { value: 'page', label: 'Hinweis zeigen' },
  { value: 'close', label: 'Trennen' },
  { value: 'redirect', label: 'Umleiten' },
]
const FALLBACK_HINTS: Record<FallbackKind, string> = {
  page: 'Besucher sehen eine schlichte Seite, dass hier noch nichts eingerichtet ist.',
  close: 'Fairway trennt die Verbindung ohne Antwort. Scanner erfahren so am wenigsten.',
  redirect: 'Besucher landen auf einer Adresse deiner Wahl.',
}
const LOGS = (Object.keys(LOG_TEXT) as LogRule[]).map((value) => ({ value, label: LOG_TEXT[value] }))
const ROLE_OPTIONS = (Object.keys(ROLES) as Role[]).map((value) => ({ value, label: ROLES[value] }))

const LIMITS = [
  { key: 'warnCpu', label: 'Prozessor' },
  { key: 'warnMemory', label: 'Speicher' },
  { key: 'warnDisk', label: 'Festplatte' },
] as const

const problemsOf = (error: Error | null) => (error instanceof ApiError ? error.fields : {})
const complainAloud = (error: Error) => {
  if (Object.keys(problemsOf(error)).length === 0) complain(error)
}

const NAMED = 5

function Exceptions({ usual }: { usual: LogRule }) {
  const hosts = useApi<HostView[]>('hosts').data ?? []
  const own = hosts.filter(({ log }) => log !== 'same' && log !== usual)
  if (own.length === 0) return null
  return (
    <div className="mt-4 grid gap-1.5 text-sm">
      <span className="font-medium">Hier gilt etwas anderes</span>
      <ul className="grid gap-1">
        {own.slice(0, NAMED).map(({ id, domains, log }) => (
          <li key={id} className="text-soft">
            <Link
              to="/hosts/$id"
              params={{ id: String(id) }}
              className="break-all text-ink underline decoration-edge underline-offset-4 hover:decoration-ink"
            >
              {domains[0]}
            </Link>{' '}
            {log !== 'same' && LOG_TEXT[log].toLowerCase()}
          </li>
        ))}
        {own.length > NAMED && <li className="text-faint">und {own.length - NAMED} weitere</li>}
      </ul>
    </div>
  )
}

function SettingsForm({ settings }: { settings: Settings }) {
  const [draft, setDraft] = useState(settings)
  const admin = useAdmin()
  const save = useSend(
    (input: Settings) => send<Saved<Settings>>('PUT', 'settings', input),
    ['settings', 'performance', 'requests', 'overview'],
  )
  const problems = problemsOf(save.error)
  const change = (patch: Partial<Settings>) => setDraft((before) => ({ ...before, ...patch }))
  const trusted = Object.entries(problems).filter(([key]) => key === 'trusted' || key.startsWith('trusted.'))
  const submit = (event: FormEvent) => {
    event.preventDefault()
    save.mutate(draft, { onSuccess: ({ live }) => announce('Einstellungen gespeichert', live), onError: complainAloud })
  }
  return (
    <form onSubmit={submit} noValidate>
      <fieldset disabled={!admin} className="min-w-0">
        <Columns>
          <Section title="Unbekannte Domains">
            <div className="grid gap-5">
              <div className="grid gap-2">
                <div>
                  <Segments
                    label="Unbekannte Domains"
                    value={draft.fallback}
                    options={FALLBACKS}
                    onChange={(fallback) => change({ fallback })}
                  />
                </div>
                <p className="max-w-prose text-xs text-faint">{FALLBACK_HINTS[draft.fallback]}</p>
              </div>
              {draft.fallback === 'redirect' && (
                <Field label="Umleiten zu" error={problems.fallbackUrl}>
                  {(id) => (
                    <Input
                      id={id}
                      type="url"
                      placeholder="https://www.example.com"
                      value={draft.fallbackUrl}
                      aria-invalid={Boolean(problems.fallbackUrl)}
                      onChange={(event) => change({ fallbackUrl: event.target.value })}
                    />
                  )}
                </Field>
              )}
            </div>
          </Section>
          <Section title="Let’s Encrypt">
            <div className="grid gap-5">
              <Field
                label="E-Mail"
                error={problems.email}
                hint="Optional. Let’s Encrypt schreibt dir, wenn etwas mit deinem Konto nicht stimmt."
              >
                {(id) => (
                  <Input
                    id={id}
                    type="email"
                    placeholder="emi@example.com"
                    value={draft.email}
                    aria-invalid={Boolean(problems.email)}
                    onChange={(event) => change({ email: event.target.value })}
                  />
                )}
              </Field>
              <SwitchField
                label="Nur Testzertifikate"
                hint="Zum Ausprobieren. Browser warnen davor, dafür gibt es keine strengen Obergrenzen."
                checked={draft.staging}
                onChange={(staging) => change({ staging })}
              />
            </div>
          </Section>
          <Section title="Verbindungen">
            <div className="grid gap-5">
              <SwitchField
                label="HTTP/3"
                hint="Hilft bei wackeligem Mobilfunk, kostet aber mehr Rechenzeit. Gib dafür auch UDP auf Port 443 frei."
                checked={draft.http3}
                onChange={(http3) => change({ http3 })}
              />
              <SwitchField
                label="Texte komprimieren"
                hint="Verkleinert HTML, CSS, JavaScript und JSON, wenn der Dienst es nicht schon selbst tut."
                checked={draft.compress}
                onChange={(compress) => change({ compress })}
              />
            </div>
          </Section>
          <Section title="Datenschutz">
            <Choice
              label="Anfragen mitschreiben"
              value={draft.log}
              options={LOGS}
              hint={`${LOG_HINTS[draft.log]} Für einzelne Hosts stellst du es dort anders ein, auf die Festplatte kommt nie etwas.`}
              onChange={(log) => change({ log })}
            />
            <Exceptions usual={draft.log} />
          </Section>
          <Section title="Vorgeschaltete Proxys">
            <Field
              label="Vertrauen"
              error={trusted[0]?.[1]}
              hint="Steht noch ein eigener Proxy oder ein Tunnel vor Fairway, trag hier sein Netz ein. Nur von dort übernimmt Fairway die echte IP-Adresse. Für Cloudflare gibt es einen eigenen Schalter bei jedem Host."
            >
              {(id) => (
                <ListInput
                  id={id}
                  placeholder="203.0.113.0/24"
                  values={draft.trusted}
                  onChange={(networks) => change({ trusted: networks })}
                  invalid={trusted.length > 0}
                  problems={trusted.map(([key]) => Number(key.split('.')[1]))}
                />
              )}
            </Field>
          </Section>
          <Section title="Warnungen">
            <div className="grid gap-5">
              <p className="max-w-prose text-soft">
                Ab diesen Werten steht der Server in der Übersicht unter „Braucht dich“. Mit 0 bleibt die Warnung aus.
              </p>
              <div className="grid grid-cols-3 gap-3">
                {LIMITS.map(({ key, label }) => (
                  <Field key={key} label={label} error={problems[key]}>
                    {(id) => (
                      <span className="flex items-center gap-2 text-sm text-soft">
                        <Input
                          id={id}
                          inputMode="numeric"
                          className="num w-16"
                          value={String(draft[key])}
                          aria-invalid={Boolean(problems[key])}
                          onChange={(event) => change({ [key]: Number(event.target.value.replace(/\D/g, '').slice(0, 3)) })}
                        />
                        %
                      </span>
                    )}
                  </Field>
                ))}
              </div>
            </div>
          </Section>
        </Columns>
        {admin && (
          <div className="flex justify-end border-t border-line pt-5 pb-10">
            <Button type="submit" look="solid" busy={save.isPending}>
              Speichern
            </Button>
          </div>
        )}
      </fieldset>
    </form>
  )
}

function UserForm({ user, onDone }: { user: User | null; onDone: () => void }) {
  const [draft, setDraft] = useState({
    name: user?.name ?? '',
    email: user?.email ?? '',
    password: '',
    role: user?.role ?? ('admin' as Role),
  })
  const save = useSend(
    (input: typeof draft) => (user ? send('PUT', `users/${user.id}`, input) : send('POST', 'users', input)),
    ['users', 'session'],
  )
  const problems = problemsOf(save.error)
  const change = (patch: Partial<typeof draft>) => setDraft((before) => ({ ...before, ...patch }))
  const submit = (event: FormEvent) => {
    event.preventDefault()
    save.mutate(draft, { onSuccess: onDone, onError: complainAloud })
  }
  return (
    <form onSubmit={submit} noValidate className="grid gap-5">
      <Field label="Name" error={problems.name}>
        {(id) => (
          <Input
            id={id}
            placeholder="Lea"
            value={draft.name}
            aria-invalid={Boolean(problems.name)}
            onChange={(event) => change({ name: event.target.value })}
          />
        )}
      </Field>
      <Field label="E-Mail" error={problems.email}>
        {(id) => (
          <Input
            id={id}
            type="email"
            placeholder="lea@example.com"
            value={draft.email}
            aria-invalid={Boolean(problems.email)}
            onChange={(event) => change({ email: event.target.value })}
          />
        )}
      </Field>
      <Field
        label="Passwort"
        error={problems.password}
        hint={user ? 'Nur ausfüllen, wenn es sich ändern soll. Danach muss sich die Person neu anmelden.' : 'Mindestens 10 Zeichen.'}
      >
        {(id) => (
          <SecretInput
            id={id}
            stored={user !== null}
            value={draft.password}
            aria-invalid={Boolean(problems.password)}
            onChange={(event) => change({ password: event.target.value })}
          />
        )}
      </Field>
      <Field label="Darf" error={problems.role}>
        {() => (
          <div>
            <Segments label="Darf" value={draft.role} options={ROLE_OPTIONS} onChange={(role) => change({ role })} />
          </div>
        )}
      </Field>
      <div className="flex justify-end">
        <Button type="submit" look="solid" busy={save.isPending}>
          {user ? 'Speichern' : 'Zugang anlegen'}
        </Button>
      </div>
    </form>
  )
}

export function PasswordForm({ onDone }: { onDone: () => void }) {
  const [draft, setDraft] = useState({ current: '', next: '' })
  const save = useSend((input: typeof draft) => send('PUT', 'password', input), [])
  const problems = problemsOf(save.error)
  const submit = (event: FormEvent) => {
    event.preventDefault()
    save.mutate(draft, { onSuccess: onDone, onError: complainAloud })
  }
  return (
    <form onSubmit={submit} noValidate className="grid gap-5">
      <Field label="Aktuelles Passwort" error={problems.current}>
        {(id) => (
          <SecretInput
            id={id}
            autoComplete="current-password"
            value={draft.current}
            aria-invalid={Boolean(problems.current)}
            onChange={(event) => setDraft({ ...draft, current: event.target.value })}
          />
        )}
      </Field>
      <Field label="Neues Passwort" error={problems.next} hint="Mindestens 10 Zeichen. Alle anderen Geräte werden abgemeldet.">
        {(id) => (
          <SecretInput
            id={id}
            value={draft.next}
            aria-invalid={Boolean(problems.next)}
            onChange={(event) => setDraft({ ...draft, next: event.target.value })}
          />
        )}
      </Field>
      <div className="flex justify-end">
        <Button type="submit" look="solid" busy={save.isPending}>
          Passwort ändern
        </Button>
      </div>
    </form>
  )
}

function Users() {
  const [form, setForm] = useState<{ user: User | null } | null>(null)
  const session = useSession().data
  const admin = useAdmin()
  const users = useApi<User[]>('users')
  const remove = useSend((id: number) => send('DELETE', `users/${id}`), ['users'])
  const reset = useSend((id: number) => send('DELETE', `users/${id}/second`), ['users'])
  const columns: Column<User>[] = [
    { key: 'name', title: 'Name', render: (row) => <span className="font-medium break-words">{row.name}</span> },
    { key: 'email', title: 'E-Mail', render: (row) => row.email, cell: 'text-soft break-all', className: '@max-[40rem]:hidden' },
    { key: 'role', title: 'Darf', render: (row) => ROLES[row.role] },
    {
      key: 'second',
      title: 'Zweiter Faktor',
      render: (row) => <StatusMark tone={row.second ? 'ok' : 'off'} title={row.second ? 'An' : 'Aus'} />,
      className: '@max-[58rem]:hidden',
    },
    {
      key: 'seen',
      title: 'Zuletzt da',
      render: (row) => (row.lastSeen === null ? <span className="text-faint">Noch nie</span> : distance(row.lastSeen)),
      className: '@max-[52rem]:hidden',
      cell: 'text-soft',
    },
    { key: 'created', title: 'Seit', render: (row) => date(row.createdAt), className: '@max-[64rem]:hidden', cell: 'text-soft' },
    {
      key: 'actions',
      title: '',
      align: 'right',
      render: (row) =>
        admin && (
          <span className="flex justify-end gap-1">
            <Button look="quiet" onClick={() => setForm({ user: row })}>
              Ändern
            </Button>
            {row.second && row.id !== session?.user?.id && (
              <Confirm
                trigger={<Button look="quiet">Zweiten Faktor zurücksetzen</Button>}
                title={`Zweiten Faktor von ${row.name} zurücksetzen?`}
                text="Danach reicht das Passwort zum Anmelden. Mach das nur, wenn die Person ihr Handy und ihre Ersatzcodes verloren hat."
                action="Zurücksetzen"
                onConfirm={() =>
                  reset.mutateAsync(row.id).then(
                    () => notify('Zweiter Faktor zurückgesetzt', row.name),
                    (error: Error) => complain(error),
                  )
                }
              />
            )}
            {row.id !== session?.user?.id && (
              <Confirm
                trigger={
                  <Button look="quiet" className="hover:text-fail">
                    Löschen
                  </Button>
                }
                title={`${row.name} löschen?`}
                text="Der Zugang ist sofort weg, die Person wird abgemeldet. Das lässt sich nicht zurücknehmen."
                action="Löschen"
                onConfirm={() =>
                  remove.mutateAsync(row.id).then(
                    () => notify('Zugang gelöscht', row.name),
                    (error: Error) => complain(error),
                  )
                }
              />
            )}
          </span>
        ),
    },
  ]
  return (
    <Section
      title="Zugänge"
      note="Wer sich hier anmelden darf"
      actions={
        admin && (
          <Button icon={<Plus size={14} />} onClick={() => setForm({ user: null })}>
            Zugang anlegen
          </Button>
        )
      }
    >
      <Loaded query={users}>{(rows) => <Table label="Zugänge" rows={rows} columns={columns} id={(row) => String(row.id)} />}</Loaded>
      <Dialog open={form !== null} onClose={() => setForm(null)} title={form?.user ? 'Zugang ändern' : 'Zugang anlegen'}>
        <UserForm
          user={form?.user ?? null}
          onDone={() => {
            setForm(null)
            notify(form?.user ? 'Zugang gespeichert' : 'Zugang angelegt')
          }}
        />
      </Dialog>
    </Section>
  )
}

export function SettingsPage() {
  const settings = useApi<Settings>('settings')
  const session = useSession().data
  const admin = useAdmin()
  const [config, setConfig] = useState(false)
  const navigate = useNavigate()
  const text = useApi<{ text: string }>('config', {}, { enabled: config })
  return (
    <Page title="Einstellungen">
      <Loaded query={settings}>{(data) => <SettingsForm settings={data} />}</Loaded>
      <Users />
      {admin && <Providers />}
      {admin && <Metrics />}
      <Section title="Mehr">
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => void navigate({ to: '/konto' })}>Dein Konto</Button>
          {admin && <Button onClick={() => setConfig(true)}>HAProxy-Konfiguration ansehen</Button>}
        </div>
        {session && <p className="mt-6 text-xs text-faint">Fairway {session.version}</p>}
      </Section>
      <Drawer open={config} onClose={() => setConfig(false)} title="HAProxy-Konfiguration">
        <Loaded query={text}>
          {(data) => (
            <>
              <div className="flex items-center justify-between gap-4 pt-6 pb-4">
                <p className="text-sm text-soft">Fairway schreibt diese Datei selbst. Änderungen von Hand gehen verloren.</p>
                <CopyButton text={data.text} />
              </div>
              <Raw className="pb-4">{data.text}</Raw>
            </>
          )}
        </Loaded>
      </Drawer>
    </Page>
  )
}
