import { useNavigate } from '@tanstack/react-router'
import { Plus } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import {
  HOST_KINDS,
  type AiRule,
  type CheckRule,
  type CloudflareRule,
  type Host,
  type HostDetails,
  type HostKind,
  type HostView,
  type Saved,
  type Target,
  type Tone,
} from '@shared/types.ts'
import { ColumnChart } from '../charts/columns.tsx'
import { ApiError, send, useAdmin, useApi, useSend } from '../lib/api.ts'
import { count, date, duration } from '../lib/format.ts'
import { announce } from '../lib/live.ts'
import { useFilters } from '../lib/search.ts'
import { Button, Field, Input, SearchField, Segments, Select } from '../ui/controls.tsx'
import { Empty, Facts, Loaded, Page, Section } from '../ui/layout.tsx'
import { StatusMark } from '../ui/marks.tsx'
import { complain, Confirm, Dialog, Drawer, notify } from '../ui/overlay.tsx'
import { Table, type Column } from '../ui/table.tsx'
import { LOG_TEXT } from './log.ts'
import { ANSWERS, bucketTitle, spanOf, SPANS } from './overview.tsx'

const STATES: { value: Tone | ''; label: string }[] = [
  { value: '', label: 'Jeder Zustand' },
  { value: 'ok', label: 'In Ordnung' },
  { value: 'fail', label: 'Gestört' },
  { value: 'wait', label: 'Wartet' },
  { value: 'off', label: 'Ausgeschaltet' },
]
const KINDS: { value: HostKind | ''; label: string }[] = [
  { value: '', label: 'Jede Art' },
  ...(Object.keys(HOST_KINDS) as HostKind[]).map((value) => ({ value, label: HOST_KINDS[value] })),
]

const targetText = ({ scheme, host, port }: Target) => `${scheme}://${host.includes(':') ? `[${host}]` : host}:${port}`

const Goal = ({ host }: { host: Host }) => {
  if (host.kind === 'closed') return <span className="text-faint">Gesperrt</span>
  const text = host.target ? targetText(host.target) : (host.redirect?.url ?? '')
  return (
    <span className="font-mono text-xs break-all text-soft">
      {host.kind === 'redirect' && <span className="font-sans text-faint">Umleitung zu </span>}
      {text}
    </span>
  )
}

const COLUMNS: Column<HostView>[] = [
  {
    key: 'name',
    title: 'Domain',
    sort: (row) => row.domains[0] ?? '',
    render: (row) => (
      <>
        <span className="font-medium break-all">{row.domains[0]}</span>
        {row.domains.length > 1 && <span className="ml-2 whitespace-nowrap text-soft">+{count(row.domains.length - 1)}</span>}
      </>
    ),
  },
  { key: 'target', title: 'Ziel', render: (row) => <Goal host={row} />, className: '@max-[44rem]:hidden' },
  {
    key: 'secure',
    title: 'HTTPS',
    render: (row) => <StatusMark {...row.secure} title={row.secure.tone === 'ok' ? 'An' : row.secure.title} />,
    className: '@max-[62rem]:hidden',
  },
  {
    key: 'state',
    title: 'Zustand',
    render: (row) => <StatusMark {...row.state} />,
    sort: (row) => ['fail', 'wait', 'ok', 'off'].indexOf(row.state.tone),
  },
  {
    key: 'requests',
    title: 'Anfragen, 24 h',
    align: 'right',
    render: (row) => (row.kind === 'proxy' ? count(row.requests) : <span className="text-faint">–</span>),
    sort: (row) => (row.kind === 'proxy' ? row.requests : null),
    className: '@max-[52rem]:hidden',
  },
  {
    key: 'time',
    title: 'Antwortzeit',
    align: 'right',
    render: (row) => (row.time === null ? <span className="text-faint">–</span> : duration(row.time)),
    sort: (row) => row.time,
    className: '@max-[66rem]:hidden',
  },
]

const yes = (value: boolean) => (value ? 'An' : 'Aus')
export const AI_TEXT: Record<AiRule, string> = { allow: 'Erlaubt', training: 'Training abgewiesen', all: 'Alle abgewiesen' }
export const CHECK_TEXT: Record<CheckRule, string> = { off: 'Nie', suspicious: 'Verdächtige', all: 'Alle' }
const CLOUDFLARE_TEXT: Record<CloudflareRule, string> = { off: 'Nein', on: 'Davor', only: 'Nur darüber' }

function SaveTemplate({ host }: { host: HostDetails }) {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const save = useSend((title: string) => send('POST', 'templates', { name: title, hostId: host.id }), ['templates'])
  const problem = save.error instanceof ApiError ? (save.error.fields.name ?? save.error.message) : save.error?.message
  return (
    <>
      <Button onClick={() => setOpen(true)}>Als Vorlage speichern</Button>
      <Dialog open={open} onClose={() => setOpen(false)} title="Als Vorlage speichern">
        <form
          className="grid gap-5"
          noValidate
          onSubmit={(event) => {
            event.preventDefault()
            save.mutate(name, {
              onSuccess: () => {
                setOpen(false)
                setName('')
                notify('Vorlage gespeichert', 'Du findest sie, wenn du einen Host anlegst.')
              },
            })
          }}
        >
          <Field label="Name" error={problem} hint="Gespeichert wird alles außer den Domains.">
            {(id) => (
              <Input
                id={id}
                autoFocus
                placeholder="Interne Apps"
                value={name}
                aria-invalid={Boolean(problem)}
                onChange={(event) => setName(event.target.value)}
              />
            )}
          </Field>
          <div className="flex justify-end">
            <Button type="submit" look="solid" busy={save.isPending}>
              Speichern
            </Button>
          </div>
        </form>
      </Dialog>
    </>
  )
}

function Details({ host, onClose }: { host: HostDetails; onClose: () => void }) {
  const [search, setFilters] = useFilters()
  const navigate = useNavigate()
  const admin = useAdmin()
  const span = spanOf(search.span)
  const touches = ['hosts', 'overview', 'certificates', 'access', 'performance']
  const toggle = useSend(() => send<Saved<HostView>>('POST', `hosts/${host.id}/switch`), touches)
  const remove = useSend(() => send<Saved<null>>('DELETE', `hosts/${host.id}`), touches, `hosts/${host.id}`)
  const secure = host.https !== 'off' && host.secure.tone === 'ok'
  return (
    <>
      <h2 className="pt-8 text-xl font-medium tracking-[-0.015em] break-all">{host.domains[0]}</h2>
      <div className="pt-2 pb-6">
        <StatusMark {...host.state} />
        {host.state.detail && <p className="mt-1 max-w-prose text-sm text-soft">{host.state.detail}</p>}
      </div>
      <Section title="Angaben">
        <Facts
          items={[
            [
              host.domains.length > 1 ? 'Domains' : 'Domain',
              <ul key="domains" className="grid gap-1">
                {host.domains.map((domain) =>
                  domain.startsWith('*.') ? (
                    <li key={domain}>{domain}</li>
                  ) : (
                    <li key={domain}>
                      <a
                        href={`${secure ? 'https' : 'http'}://${domain}`}
                        target="_blank"
                        rel="noreferrer"
                        className="break-all underline decoration-edge underline-offset-4 hover:decoration-ink"
                      >
                        {domain}
                      </a>
                    </li>
                  ),
                )}
              </ul>,
            ],
            [host.kind === 'redirect' ? 'Umleitung' : 'Ziel', <Goal key="goal" host={host} />],
            ...host.paths.map((path): [string, ReactNode] => [
              path.path,
              <span key={path.path} className="font-mono text-xs text-soft">
                {targetText(path)}
              </span>,
            ]),
            [
              'HTTPS',
              <span key="secure">
                <StatusMark {...host.secure} title={host.secure.tone === 'ok' ? 'An' : host.secure.title} />
                {host.secure.detail && <span className="mt-1 block text-soft">{host.secure.detail}</span>}
              </span>,
            ],
            ...(host.https === 'off' ? [] : [['Immer HTTPS', yes(host.forceHttps)] as [string, string]]),
            ...(host.cloudflare === 'off' ? [] : [['Cloudflare', CLOUDFLARE_TEXT[host.cloudflare]] as [string, string]]),
            ...(host.kind === 'proxy'
              ? ([
                  ['Zugriff', host.access ?? 'Für alle offen'],
                  ['Angriffe abweisen', yes(host.blockAttacks)],
                  ['KI-Crawler', AI_TEXT[host.ai]],
                  ['Browser prüfen', CHECK_TEXT[host.check]],
                  ...(host.scrapers ? [['Datensammler', 'Abgewiesen']] : []),
                  ...(host.limit === null ? [] : [['Höchstens', `${count(host.limit)} Anfragen in 10 Sekunden`]]),
                  ['Zwischenspeicher', yes(host.cache)],
                  ['WebSockets', host.sockets ? (host.openSockets > 0 ? `${count(host.openSockets)} offen` : 'Erlaubt') : 'Gesperrt'],
                ] as [string, string][])
              : []),
            ...(host.log === 'same' ? [] : [['Mitschreiben', LOG_TEXT[host.log]] as [string, string]]),
            ['Angelegt', date(host.createdAt)],
          ]}
        />
      </Section>
      {host.kind === 'proxy' && (
        <Section
          title="Anfragen"
          note={host.time === null ? undefined : `Antwortzeit ${duration(host.time)}`}
          actions={<Segments label="Zeitraum" value={span} options={SPANS} onChange={(next) => setFilters({ span: next })} />}
        >
          <ColumnChart
            label={`Anfragen an ${host.domains[0]}`}
            rows={host.buckets}
            title={bucketTitle(span)}
            series={ANSWERS}
            height={180}
          />
        </Section>
      )}
      {admin && (
        <div className="flex flex-wrap gap-2 border-t border-line pt-5">
          <Button onClick={() => void navigate({ to: '/hosts/$id', params: { id: String(host.id) } })}>Bearbeiten</Button>
          <Button
            busy={toggle.isPending}
            onClick={() =>
              toggle.mutate(undefined, {
                onSuccess: ({ live }) => announce(host.enabled ? 'Host ausgeschaltet' : 'Host eingeschaltet', live),
                onError: complain,
              })
            }
          >
            {host.enabled ? 'Ausschalten' : 'Einschalten'}
          </Button>
          <SaveTemplate host={host} />
          <Confirm
            trigger={<Button look="danger">Löschen</Button>}
            title={`${host.domains[0]} löschen?`}
            text="Die Domain führt danach ins Leere, die Zahlen zu diesem Host verschwinden. Das lässt sich nicht zurücknehmen."
            action="Löschen"
            onConfirm={() =>
              remove.mutateAsync().then(
                ({ live }) => {
                  onClose()
                  announce('Host gelöscht', live)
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

function HostDrawer({ id, onClose }: { id: string | undefined; onClose: () => void }) {
  const [search] = useFilters()
  const host = useApi<HostDetails>(`hosts/${id}`, { span: spanOf(search.span) }, { enabled: Boolean(id), every: 5000 })
  return (
    <Drawer open={Boolean(id)} onClose={onClose} title="Host">
      <Loaded query={host}>{(data) => <Details host={data} onClose={onClose} />}</Loaded>
    </Drawer>
  )
}

export function HostsPage() {
  const [search, setFilters] = useFilters()
  const navigate = useNavigate()
  const admin = useAdmin()
  const hosts = useApi<HostView[]>('hosts', { q: search.q, status: search.status, view: search.view }, { every: 5000 })
  const filtered = Boolean(search.q || search.status || search.view)
  const add = () => void navigate({ to: '/hosts/$id', params: { id: 'neu' } })
  const bring = () => void navigate({ to: '/hosts/import' })
  return (
    <Page
      title="Hosts"
      actions={
        admin && (
          <>
            <Button onClick={bring}>Importieren</Button>
            <Button look="solid" icon={<Plus size={14} />} onClick={add}>
              Host anlegen
            </Button>
          </>
        )
      }
    >
      <div className="flex flex-wrap gap-2 pb-5">
        <SearchField value={search.q ?? ''} onChange={(q) => setFilters({ q })} placeholder="Domain oder Ziel" className="w-full sm:w-72" />
        <Select
          label="Zustand"
          value={(search.status ?? '') as Tone | ''}
          options={STATES}
          onChange={(status) => setFilters({ status })}
          className="min-w-36"
        />
        <Select
          label="Art"
          value={(search.view ?? '') as HostKind | ''}
          options={KINDS}
          onChange={(view) => setFilters({ view })}
          className="min-w-32"
        />
      </div>
      <Loaded query={hosts}>
        {(rows) =>
          rows.length > 0 ? (
            <Table
              label="Hosts"
              rows={rows}
              columns={COLUMNS}
              id={(row) => String(row.id)}
              onOpen={(row) => setFilters({ open: String(row.id) })}
              active={search.open ?? null}
            />
          ) : filtered ? (
            <Empty
              title="Dazu gibt es keinen Host"
              action={<Button onClick={() => setFilters({ q: '', status: '', view: '' })}>Filter leeren</Button>}
            >
              Probier eine andere Domain oder einen anderen Zustand.
            </Empty>
          ) : (
            <Empty
              title="Noch keine Hosts"
              action={
                admin && (
                  <div className="flex flex-wrap gap-2">
                    <Button onClick={add}>Host anlegen</Button>
                    <Button onClick={bring}>Aus dem NginxProxyManager übernehmen</Button>
                  </div>
                )
              }
            >
              Ein Host verbindet eine Domain mit einem Dienst in deinem Netz.
            </Empty>
          )
        }
      </Loaded>
      <HostDrawer id={search.open} onClose={() => setFilters({ open: '' })} />
    </Page>
  )
}
