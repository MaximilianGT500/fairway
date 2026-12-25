import { useNavigate } from '@tanstack/react-router'
import { Plus } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { REASONS, type Ban, type Reason, type Saved, type ShieldBucket, type ShieldSettings, type ShieldView } from '@shared/types.ts'
import { ColumnChart, type Series } from '../charts/columns.tsx'
import { SERIES } from '../charts/tones.ts'
import { ApiError, send, useAdmin, useApi, useSend } from '../lib/api.ts'
import { clock, count, distance, moment } from '../lib/format.ts'
import { announce } from '../lib/live.ts'
import { Button, Field, Input, ListInput, Segments, Select } from '../ui/controls.tsx'
import { Columns, Empty, Figure, Figures, Loaded, Page, Section } from '../ui/layout.tsx'
import { StatusMark } from '../ui/marks.tsx'
import { complain, Confirm, Dialog } from '../ui/overlay.tsx'
import { Table, type Column } from '../ui/table.tsx'
import { AI_TEXT, CHECK_TEXT } from './hosts.tsx'

const TOUCHES = ['shield', 'overview', 'hosts', 'performance']
const GROUPS: Series<Exclude<keyof ShieldBucket, 'at'>>[] = [
  { key: 'bots', label: 'Bots', color: SERIES[0] },
  { key: 'attacks', label: 'Angriffe', color: SERIES[1] },
  { key: 'limits', label: 'Zu viele Anfragen', color: SERIES[2] },
  { key: 'checks', label: 'Prüfungen', color: SERIES[4] },
]
const AFTER = [
  { value: '0', label: 'Nie' },
  { value: '5', label: 'Nach 5 Versuchen' },
  { value: '10', label: 'Nach 10 Versuchen' },
  { value: '25', label: 'Nach 25 Versuchen' },
]
const SPANS = [
  { value: '10', label: '10 Minuten' },
  { value: '60', label: '1 Stunde' },
  { value: '1440', label: '1 Tag' },
  { value: '10080', label: '1 Woche' },
]
const FOR_EVER = [...SPANS, { value: '', label: 'Für immer' }]

const sum = (sums: ShieldView['sums'], ...reasons: Reason[]) => reasons.reduce((total, reason) => total + sums[reason], 0)
const refusedIn = (sums: ShieldView['sums']) => sum(sums, 'ai', 'scraper', 'fake', 'attack', 'scan', 'password', 'limit', 'ban')

function headline({ settings, sums, hosts }: ShieldView): string {
  if (settings.alarm) return 'Alarm ist an. Fairway prüft jeden Besucher.'
  const refused = refusedIn(sums)
  if (refused > 0) return `${count(refused)} ${refused === 1 ? 'Anfrage' : 'Anfragen'} abgewiesen.`
  const guarded = hosts.some(
    (host) => host.blockAttacks || host.scrapers || host.ai !== 'allow' || host.check !== 'off' || host.limit !== null,
  )
  return guarded ? 'Alles ruhig.' : 'Noch schützt hier nichts.'
}

function BanForm({ onDone }: { onDone: () => void }) {
  const [draft, setDraft] = useState({ network: '', minutes: '1440', detail: '' })
  const save = useSend(
    ({ network, minutes, detail }: typeof draft) =>
      send<Saved<Ban>>('POST', 'shield/bans', { network, detail, minutes: minutes === '' ? null : Number(minutes) }),
    TOUCHES,
  )
  const problems = save.error instanceof ApiError ? save.error.fields : {}
  const submit = (event: FormEvent) => {
    event.preventDefault()
    save.mutate(draft, {
      onSuccess: ({ live }) => {
        onDone()
        announce('Adresse gesperrt', live)
      },
      onError: (error) => {
        if (!(error instanceof ApiError) || Object.keys(error.fields).length === 0) complain(error)
      },
    })
  }
  return (
    <form onSubmit={submit} noValidate className="grid gap-5">
      <Field label="Adresse oder Netz" error={problems.network} hint="Gilt für alle Hosts und Streams auf Port 80 und 443.">
        {(id) => (
          <Input
            id={id}
            placeholder="203.0.113.7 oder 203.0.113.0/24"
            value={draft.network}
            aria-invalid={Boolean(problems.network)}
            onChange={(event) => setDraft({ ...draft, network: event.target.value })}
          />
        )}
      </Field>
      <Field label="Wie lange">
        {() => (
          <Select
            label="Wie lange"
            value={draft.minutes}
            options={FOR_EVER}
            onChange={(minutes) => setDraft({ ...draft, minutes })}
            className="h-9"
          />
        )}
      </Field>
      <Field label="Notiz" error={problems.detail} hint="Optional, damit du später noch weißt, warum.">
        {(id) => <Input id={id} value={draft.detail} onChange={(event) => setDraft({ ...draft, detail: event.target.value })} />}
      </Field>
      <div className="flex justify-end">
        <Button type="submit" look="solid" busy={save.isPending}>
          Sperren
        </Button>
      </div>
    </form>
  )
}

function Bans({ bans }: { bans: Ban[] }) {
  const admin = useAdmin()
  const [form, setForm] = useState(false)
  const free = useSend((network: string) => send<Saved<null>>('DELETE', `shield/bans/${encodeURIComponent(network)}`), TOUCHES)
  const columns: Column<Ban>[] = [
    { key: 'network', title: 'Adresse', render: (row) => <span className="font-mono text-xs">{row.network.replace(/\/32$/, '')}</span> },
    {
      key: 'reason',
      title: 'Warum',
      render: (row) => (
        <span className="break-words">
          {row.reason === 'own' ? 'Von Hand' : REASONS[row.reason]}
          {row.detail && <span className="text-soft">, {row.detail}</span>}
        </span>
      ),
    },
    {
      key: 'since',
      title: 'Seit',
      render: (row) => moment(row.since),
      cell: 'num text-soft whitespace-nowrap',
      className: '@max-[52rem]:hidden',
    },
    {
      key: 'until',
      title: 'Endet',
      render: (row) => (row.until === null ? 'Nie' : distance(row.until)),
      cell: 'text-soft whitespace-nowrap',
      className: '@max-[34rem]:hidden',
    },
    {
      key: 'actions',
      title: '',
      align: 'right',
      render: (row) =>
        admin && (
          <Button
            look="quiet"
            onClick={() => free.mutate(row.network, { onSuccess: ({ live }) => announce('Sperre aufgehoben', live), onError: complain })}
          >
            Freigeben
          </Button>
        ),
    },
  ]
  return (
    <Section
      title="Gesperrte Adressen"
      note={bans.length > 0 ? count(bans.length) : undefined}
      actions={
        admin && (
          <Button icon={<Plus size={14} />} onClick={() => setForm(true)}>
            Adresse sperren
          </Button>
        )
      }
    >
      {bans.length > 0 ? (
        <Table label="Gesperrte Adressen" rows={bans} columns={columns} id={(row) => row.network} />
      ) : (
        <p className="max-w-prose text-soft">
          Gerade ist niemand gesperrt. Gesperrte trennt Fairway, bevor sie überhaupt etwas abfragen können.
        </p>
      )}
      <Dialog open={form} onClose={() => setForm(false)} title="Adresse sperren">
        <BanForm onDone={() => setForm(false)} />
      </Dialog>
    </Section>
  )
}

const inShort = (row: ShieldView['hosts'][number]) =>
  [
    row.ai !== 'allow' && 'KI-Crawler',
    row.check !== 'off' && 'Prüfung',
    row.scrapers && 'Datensammler',
    row.blockAttacks && 'Angriffe',
    row.limit !== null && 'Grenze',
  ]
    .filter(Boolean)
    .join(', ') || 'Ohne Schutz'

const HOSTS: Column<ShieldView['hosts'][number]>[] = [
  {
    key: 'name',
    title: 'Host',
    render: (row) => (
      <>
        <span className="font-medium wrap-anywhere">{row.name}</span>
        <span className="block text-xs text-faint @min-[34rem]:hidden">{inShort(row)}</span>
      </>
    ),
    sort: (row) => row.name,
  },
  {
    key: 'ai',
    title: 'KI-Crawler',
    render: (row) => <Rule on={row.ai !== 'allow'} text={AI_TEXT[row.ai]} />,
    className: '@max-[34rem]:hidden',
  },
  {
    key: 'check',
    title: 'Browser prüfen',
    render: (row) => <Rule on={row.check !== 'off'} text={CHECK_TEXT[row.check]} />,
    className: '@max-[34rem]:hidden',
  },
  {
    key: 'scrapers',
    title: 'Datensammler',
    render: (row) => <Rule on={row.scrapers} text={row.scrapers ? 'Abgewiesen' : 'Erlaubt'} />,
    className: '@max-[52rem]:hidden',
  },
  {
    key: 'attacks',
    title: 'Angriffe',
    render: (row) => <Rule on={row.blockAttacks} text={row.blockAttacks ? 'Abgewiesen' : 'Nicht geprüft'} />,
    className: '@max-[64rem]:hidden',
  },
  {
    key: 'limit',
    title: 'Grenze',
    render: (row) => <Rule on={row.limit !== null} text={row.limit === null ? 'Keine' : `${count(row.limit)} in 10 s`} />,
    className: '@max-[72rem]:hidden',
  },
  { key: 'refused', title: 'Abgewiesen, 24 h', align: 'right', render: (row) => count(row.refused), sort: (row) => row.refused },
]

function Rule({ on, text }: { on: boolean; text: string }) {
  return <StatusMark tone={on ? 'ok' : 'off'} title={text} />
}

function Rules({ settings, known }: Pick<ShieldView, 'settings' | 'known'>) {
  const [draft, setDraft] = useState(settings)
  const [list, setList] = useState<keyof ShieldView['known'] | null>(null)
  const admin = useAdmin()
  const save = useSend((input: ShieldSettings) => send<Saved<ShieldSettings>>('PUT', 'shield', input), TOUCHES)
  const problems = save.error instanceof ApiError ? save.error.fields : {}
  const of = (name: string) => Object.entries(problems).filter(([key]) => key === name || key.startsWith(`${name}.`))
  const change = (patch: Partial<ShieldSettings>) => setDraft((before) => ({ ...before, ...patch }))
  const submit = (event: FormEvent) => {
    event.preventDefault()
    save.mutate(
      { ...draft, alarm: settings.alarm },
      {
        onSuccess: ({ live }) => announce('Schutz gespeichert', live),
        onError: (error) => {
          if (!(error instanceof ApiError) || Object.keys(error.fields).length === 0) complain(error)
        },
      },
    )
  }
  return (
    <form onSubmit={submit} noValidate>
      <fieldset disabled={!admin} className="min-w-0">
        <Columns>
          <Section title="Angreifer sperren">
            <div className="grid gap-5">
              <Field
                label="Von selbst sperren"
                hint="Zählt Angriffe, falsche Passwörter und falsche Suchmaschinen innerhalb von zehn Minuten. Private Adressen sperrt Fairway nie von selbst."
              >
                {() => (
                  <Select
                    label="Von selbst sperren"
                    value={String(draft.banAfter)}
                    options={
                      AFTER.some(({ value }) => value === String(draft.banAfter))
                        ? AFTER
                        : [...AFTER, { value: String(draft.banAfter), label: `Nach ${draft.banAfter} Versuchen` }]
                    }
                    onChange={(value) => change({ banAfter: Number(value) })}
                    className="h-9"
                  />
                )}
              </Field>
              {draft.banAfter > 0 && (
                <div className="grid gap-1.5">
                  <span className="text-sm font-medium">Wie lange</span>
                  <Segments
                    label="Wie lange"
                    value={String(draft.banMinutes)}
                    options={SPANS}
                    onChange={(value) => change({ banMinutes: Number(value) })}
                  />
                </div>
              )}
            </div>
          </Section>
          <Section title="Ausnahmen">
            <div className="grid gap-5">
              <Field
                label="Diese Netze immer durchlassen"
                error={of('friends')[0]?.[1]}
                hint="Zum Beispiel dein Büro oder deine Überwachung. Sie werden nie geprüft, begrenzt oder gesperrt und sehen Hosts auch in der Wartung."
              >
                {(id) => (
                  <ListInput
                    id={id}
                    placeholder="203.0.113.0/24"
                    values={draft.friends}
                    onChange={(friends) => change({ friends })}
                    invalid={of('friends').length > 0}
                    problems={of('friends').map(([key]) => Number(key.split('.')[1]))}
                  />
                )}
              </Field>
              <Field
                label="Weitere Datensammler"
                error={of('bots')[0]?.[1]}
                hint={
                  <>
                    Ein Wort aus ihrem User-Agent reicht. Fairway kennt schon{' '}
                    {(
                      [
                        ['training', `${known.training.length} fürs KI-Training`],
                        ['ai', `${known.ai.length} für KI-Suche und Assistenten`],
                        ['scraper', `${known.scraper.length} Datensammler`],
                      ] as const
                    ).map(([key, text], index) => (
                      <span key={key}>
                        {index === 0 ? '' : index === 1 ? ', ' : ' und '}
                        <button type="button" onClick={() => setList(key)} className="underline underline-offset-4 hover:text-ink">
                          {text}
                        </button>
                      </span>
                    ))}
                    .
                  </>
                }
              >
                {(id) => (
                  <ListInput
                    id={id}
                    placeholder="ExampleBot"
                    values={draft.bots}
                    onChange={(bots) => change({ bots })}
                    invalid={of('bots').length > 0}
                    problems={of('bots').map(([key]) => Number(key.split('.')[1]))}
                  />
                )}
              </Field>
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
      <Dialog open={list !== null} onClose={() => setList(null)} title="Diese Bots kennt Fairway">
        <p className="font-mono text-xs leading-6 text-soft">{list ? known[list].join(', ') : ''}</p>
      </Dialog>
    </form>
  )
}

function Alarm({ settings }: { settings: ShieldSettings }) {
  const flip = useSend((alarm: boolean) => send<Saved<ShieldSettings>>('PUT', 'shield', { ...settings, alarm }), TOUCHES)
  const turn = (alarm: boolean) =>
    flip.mutateAsync(alarm).then(
      ({ live }) => announce(alarm ? 'Alarm eingeschaltet' : 'Alarm ausgeschaltet', live),
      (error: Error) => complain(error),
    )
  if (settings.alarm)
    return (
      <Button look="solid" busy={flip.isPending} onClick={() => void turn(false)}>
        Alarm ausschalten
      </Button>
    )
  return (
    <Confirm
      trigger={<Button>Alarm einschalten</Button>}
      title="Alle Besucher prüfen?"
      text="Fairway zeigt dann auf jedem Host kurz die Prüfung. Das hilft bei einer Flut von Bots. Apps und Schnittstellen kommen so lange nicht durch, außer über Pfade ohne Prüfung."
      action="Einschalten"
      onConfirm={() => turn(true)}
    />
  )
}

export function ShieldPage() {
  const navigate = useNavigate()
  const admin = useAdmin()
  const shield = useApi<ShieldView>('shield', {}, { every: 5000 })
  return (
    <Page title="Schutz" actions={admin && shield.data && <Alarm settings={shield.data.settings} />}>
      <Loaded query={shield}>
        {(data) => (
          <>
            <p className="pb-10 text-lead font-medium tracking-[-0.03em] text-balance">{headline(data)}</p>
            <Section title="Letzte 24 Stunden">
              <Figures className="mb-8">
                <Figure label="Bots" value={count(sum(data.sums, 'ai', 'scraper', 'fake'))} note={`${count(data.sums.ai)} davon für KI`} />
                <Figure
                  label="Angriffe"
                  value={count(sum(data.sums, 'attack', 'scan', 'password'))}
                  note={`${count(data.sums.password)} falsche Passwörter`}
                />
                <Figure label="Zu viele Anfragen" value={count(data.sums.limit)} note="Über der Grenze" />
                <Figure label="Prüfungen" value={count(data.sums.check)} note={`${count(data.sums.passed)} bestanden`} />
                <Figure label="Gesperrte" value={count(data.sums.ban)} note="Verbindungen getrennt" />
              </Figures>
              <ColumnChart label="Abgewiesen und geprüft" rows={data.buckets} title={(row) => clock(row.at)} series={GROUPS} height={200} />
            </Section>
            <Bans bans={data.bans} />
            <Section title="Hosts">
              {data.hosts.length > 0 ? (
                <Table
                  label="Schutz je Host"
                  rows={data.hosts}
                  columns={HOSTS}
                  id={(row) => String(row.id)}
                  {...(admin
                    ? { onOpen: (row: ShieldView['hosts'][number]) => void navigate({ to: '/hosts/$id', params: { id: String(row.id) } }) }
                    : {})}
                />
              ) : (
                <Empty title="Noch keine Hosts">Leg einen Host an, dann stellst du hier seinen Schutz ein.</Empty>
              )}
            </Section>
            {data.crawlers.length > 0 && (
              <Section title="Suchmaschinen" note="Letzte 7 Tage">
                <p className="mb-4 max-w-prose text-soft">
                  Fairway fragt im DNS nach, ob eine Adresse wirklich zu der Suchmaschine gehört, für die sie sich ausgibt.
                </p>
                <Table
                  label="Suchmaschinen"
                  rows={data.crawlers}
                  id={(row) => row.name}
                  columns={[
                    { key: 'name', title: 'Name', render: (row) => <span className="font-medium">{row.name}</span> },
                    { key: 'real', title: 'Echte Adressen', align: 'right', render: (row) => count(row.real) },
                    {
                      key: 'fake',
                      title: 'Falsche',
                      align: 'right',
                      render: (row) => <span className={row.fake > 0 ? 'text-fail' : ''}>{count(row.fake)}</span>,
                    },
                  ]}
                />
              </Section>
            )}
            <Rules settings={data.settings} known={data.known} />
          </>
        )}
      </Loaded>
    </Page>
  )
}
