import { Plus } from 'lucide-react'
import { useState, type FormEvent, type ReactNode } from 'react'
import { PROVIDERS, type ProviderInput, type ProviderKind, type ProviderView } from '@shared/types.ts'
import { ApiError, send, useApi, useSend } from '../lib/api.ts'
import { count } from '../lib/format.ts'
import { Button, CopyButton, Field, Input, SecretInput, Select, SwitchField } from '../ui/controls.tsx'
import { Empty, Loaded, Section } from '../ui/layout.tsx'
import { StatusMark } from '../ui/marks.tsx'
import { complain, Confirm, Dialog, notify } from '../ui/overlay.tsx'
import { Table, type Column } from '../ui/table.tsx'

const KINDS: { value: ProviderKind; label: string; hint: string }[] = [
  { value: 'github', label: 'GitHub', hint: 'Mit einer eigenen OAuth-App' },
  { value: 'google', label: 'Google', hint: 'Mit einem OAuth-Client aus der Cloud Console' },
  { value: 'discord', label: 'Discord', hint: 'Mit einer eigenen Anwendung' },
  { value: 'oidc', label: 'OpenID Connect', hint: 'Authentik, Keycloak, Pocket ID, Microsoft Entra und andere' },
]
const PLACES: Record<ProviderKind, ReactNode> = {
  github: <Away to="https://github.com/settings/developers">GitHub, Developer settings, OAuth Apps</Away>,
  google: <Away to="https://console.cloud.google.com/apis/credentials">Google Cloud Console, Anmeldedaten</Away>,
  discord: <Away to="https://discord.com/developers/applications">Discord Developer Portal</Away>,
  oidc: 'der Verwaltung deines Anbieters',
}

function Away({ to, children }: { to: string; children: ReactNode }) {
  return (
    <a href={to} target="_blank" rel="noreferrer" className="underline underline-offset-4 hover:text-ink">
      {children}
    </a>
  )
}

interface Listing {
  items: ProviderView[]
  next: number
  home: string
}

function ProviderForm({ provider, listing, onDone }: { provider: ProviderView | null; listing: Listing; onDone: () => void }) {
  const [draft, setDraft] = useState<ProviderInput>({
    kind: 'github',
    name: '',
    issuer: '',
    clientId: '',
    byEmail: false,
    enabled: true,
    ...(provider ?? {}),
    clientSecret: '',
  })
  const save = useSend(
    (input: ProviderInput) => (provider ? send('PUT', `providers/${provider.id}`, input) : send('POST', 'providers', input)),
    ['providers', 'me', 'session'],
  )
  const problems = save.error instanceof ApiError ? save.error.fields : {}
  const change = (patch: Partial<ProviderInput>) => setDraft((before) => ({ ...before, ...patch }))
  const back = `${listing.home}/api/login/ueber/${provider?.id ?? listing.next}/zurueck`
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
    <form onSubmit={submit} noValidate className="grid gap-5">
      {!provider && (
        <Field label="Anbieter">
          {() => <Select label="Anbieter" value={draft.kind} options={KINDS} onChange={(kind) => change({ kind })} className="h-9" />}
        </Field>
      )}
      <div className="grid gap-1.5">
        <span className="text-sm font-medium">Rückkehradresse</span>
        <div className="flex items-center gap-2 rounded-md border border-line py-1 pr-1 pl-3">
          <code className="mr-auto min-w-0 font-mono text-xs break-all">{back}</code>
          <CopyButton text={back} />
        </div>
        <p className="text-xs text-faint">
          Leg zuerst eine Anwendung an, unter {PLACES[draft.kind]}. Trag dort diese Adresse als Callback oder Redirect-URI ein.
          {listing.home.startsWith('http://') && !listing.home.includes('//localhost') && ' Die meisten Anbieter verlangen dafür https.'}
        </p>
      </div>
      {draft.kind === 'oidc' && (
        <>
          <Field label="Name" error={problems.name} hint="So heißt der Knopf auf der Anmeldeseite.">
            {(id) => (
              <Input
                id={id}
                placeholder="Authentik"
                value={draft.name}
                aria-invalid={Boolean(problems.name)}
                onChange={(event) => change({ name: event.target.value })}
              />
            )}
          </Field>
          <Field label="Adresse des Anbieters" error={problems.issuer} hint="Auch Issuer genannt. Fairway liest den Rest von dort.">
            {(id) => (
              <Input
                id={id}
                type="url"
                placeholder="https://auth.example.com/application/o/fairway/"
                value={draft.issuer}
                aria-invalid={Boolean(problems.issuer)}
                onChange={(event) => change({ issuer: event.target.value })}
              />
            )}
          </Field>
        </>
      )}
      <Field label="Client-ID" error={problems.clientId}>
        {(id) => (
          <Input
            id={id}
            value={draft.clientId}
            aria-invalid={Boolean(problems.clientId)}
            onChange={(event) => change({ clientId: event.target.value })}
          />
        )}
      </Field>
      <Field label="Client-Secret" error={problems.clientSecret}>
        {(id) => (
          <SecretInput
            id={id}
            stored={provider !== null}
            value={draft.clientSecret}
            aria-invalid={Boolean(problems.clientSecret)}
            onChange={(event) => change({ clientSecret: event.target.value })}
          />
        )}
      </Field>
      <SwitchField
        label="Gleiche E-Mail von selbst verbinden"
        hint="Wer sich beim Anbieter mit der bestätigten E-Mail eines Zugangs anmeldet, kommt sofort hinein. Lass das aus, wenn beim Anbieter Fremde Konten anlegen können. Neue Zugänge entstehen so nie."
        checked={draft.byEmail}
        onChange={(byEmail) => change({ byEmail })}
      />
      <SwitchField label="Eingeschaltet" checked={draft.enabled} onChange={(enabled) => change({ enabled })} />
      <div className="flex justify-end">
        <Button type="submit" look="solid" busy={save.isPending}>
          {provider ? 'Speichern' : 'Anbieter anlegen'}
        </Button>
      </div>
    </form>
  )
}

export function Providers() {
  const [form, setForm] = useState<{ provider: ProviderView | null } | null>(null)
  const listing = useApi<Listing>('providers')
  const remove = useSend((id: number) => send('DELETE', `providers/${id}`), ['providers', 'me'])
  const columns: Column<ProviderView>[] = [
    { key: 'name', title: 'Name', render: (row) => <span className="font-medium">{row.name}</span> },
    {
      key: 'issuer',
      title: 'Anbieter',
      render: (row) => (row.kind === 'oidc' ? row.issuer : PROVIDERS[row.kind]),
      cell: 'text-soft break-all',
      className: '@max-[44rem]:hidden',
    },
    { key: 'people', title: 'Verbunden', align: 'right', render: (row) => count(row.people), className: '@max-[32rem]:hidden' },
    {
      key: 'state',
      title: 'Zustand',
      render: (row) => <StatusMark tone={row.enabled ? 'ok' : 'off'} title={row.enabled ? 'An' : 'Aus'} />,
    },
    {
      key: 'actions',
      title: '',
      align: 'right',
      render: (row) => (
        <span className="flex justify-end gap-1">
          <Button look="quiet" onClick={() => setForm({ provider: row })}>
            Ändern
          </Button>
          <Confirm
            trigger={
              <Button look="quiet" className="hover:text-fail">
                Löschen
              </Button>
            }
            title={`${row.name} löschen?`}
            text="Der Knopf auf der Anmeldeseite verschwindet, und alle Verbindungen dazu gehen verloren. Die Zugänge selbst bleiben."
            action="Löschen"
            onConfirm={() =>
              remove.mutateAsync(row.id).then(
                () => notify('Anbieter gelöscht', row.name),
                (error: Error) => complain(error),
              )
            }
          />
        </span>
      ),
    },
  ]
  return (
    <Section
      title="Anmelden über andere Dienste"
      actions={
        <Button icon={<Plus size={14} />} onClick={() => setForm({ provider: null })}>
          Anbieter anlegen
        </Button>
      }
    >
      <Loaded query={listing}>
        {(data) => (
          <>
            {data.items.length > 0 ? (
              <Table label="Anbieter" rows={data.items} columns={columns} id={(row) => String(row.id)} />
            ) : (
              <Empty title="Noch kein Anbieter">
                GitHub, Google, Discord oder dein eigener Dienst mit OpenID Connect. Verbinden kann sich nur, wer hier schon einen Zugang
                hat.
              </Empty>
            )}
            <Dialog open={form !== null} onClose={() => setForm(null)} title={form?.provider ? 'Anbieter ändern' : 'Anbieter anlegen'}>
              {form && (
                <ProviderForm
                  provider={form.provider}
                  listing={data}
                  onDone={() => {
                    setForm(null)
                    notify(
                      form.provider ? 'Anbieter gespeichert' : 'Anbieter angelegt',
                      form.provider ? undefined : 'Verbinde ihn jetzt unter Konto mit deinem Zugang.',
                    )
                  }}
                />
              )}
            </Dialog>
          </>
        )}
      </Loaded>
    </Section>
  )
}

export function Metrics() {
  const [key, setKey] = useState<string | null>(null)
  const state = useApi<{ on: boolean }>('metrics-key')
  const make = useSend(() => send<{ key: string }>('POST', 'metrics-key'), ['metrics-key'])
  const drop = useSend(() => send('DELETE', 'metrics-key'), ['metrics-key'])
  const on = state.data?.on ?? false
  const create = () => make.mutate(undefined, { onSuccess: (made) => setKey(made.key), onError: complain })
  const example = `scrape_configs:\n  - job_name: fairway\n    authorization:\n      credentials: ${key}\n    static_configs:\n      - targets: ['${location.host}']${location.protocol === 'https:' ? '\n    scheme: https' : ''}`
  return (
    <Section
      title="Messwerte für Prometheus"
      actions={
        on ? (
          <>
            <Confirm
              trigger={<Button>Neuer Schlüssel</Button>}
              title="Neuen Schlüssel erzeugen?"
              text="Der bisherige gilt ab sofort nicht mehr. Trag den neuen in Prometheus ein."
              action="Erzeugen"
              onConfirm={create}
            />
            <Button onClick={() => drop.mutate(undefined, { onError: complain })}>Ausschalten</Button>
          </>
        ) : (
          <Button busy={make.isPending} onClick={create}>
            Einschalten
          </Button>
        )
      }
    >
      <StatusMark tone={on ? 'ok' : 'off'} title={on ? 'An' : 'Aus'} />
      <p className="mt-2 max-w-prose text-soft">
        Unter <code className="font-mono text-ink">/metrics</code> stehen Anfragen, Hosts, WebSockets, Zertifikate und die Werte des
        Servers. Ohne Schlüssel gibt es sie nicht.
      </p>
      <Dialog open={key !== null} onClose={() => setKey(null)} title="Dein Schlüssel">
        <p className="mb-4 text-soft">Fairway zeigt ihn nur jetzt. So trägst du ihn in Prometheus ein:</p>
        <div className="flex items-start gap-2 rounded-md border border-line p-3">
          <pre className="mr-auto min-w-0 overflow-x-auto font-mono text-xs leading-5">{example}</pre>
          <CopyButton text={example} />
        </div>
      </Dialog>
    </Section>
  )
}
