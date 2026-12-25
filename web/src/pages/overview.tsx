import { Link, useNavigate } from '@tanstack/react-router'
import { Plus } from 'lucide-react'
import type { Bucket, Note, Overview, Span } from '@shared/types.ts'
import { ColumnChart, type Series } from '../charts/columns.tsx'
import { LiveChart, useHalt } from '../charts/live.tsx'
import { TONES } from '../charts/tones.ts'
import { useAdmin, useApi } from '../lib/api.ts'
import { clock, count, decimal, duration, plural, weekClock } from '../lib/format.ts'
import { useFilters } from '../lib/search.ts'
import { Button, Segments } from '../ui/controls.tsx'
import { Empty, Figure, Figures, Loaded, Page, Section } from '../ui/layout.tsx'
import { StatusMark } from '../ui/marks.tsx'
import { Table, type Column } from '../ui/table.tsx'

export const SPANS: { value: Span; label: string }[] = [
  { value: 'hour', label: 'Stunde' },
  { value: 'day', label: 'Tag' },
  { value: 'week', label: 'Woche' },
]

export const ANSWERS: Series<'good' | 'refused' | 'failed'>[] = [
  { key: 'good', label: 'Beantwortet', color: TONES.ok },
  { key: 'refused', label: 'Abgewiesen', color: TONES.wait },
  { key: 'failed', label: 'Gescheitert', color: TONES.fail },
]

const RANGES: { value: Span | 'live'; label: string }[] = [{ value: 'live', label: 'Live' }, ...SPANS]

export const spanOf = (value: string | undefined): Span => SPANS.find((span) => span.value === value)?.value ?? 'day'
export const bucketTitle = (span: Span) => (row: Bucket) => (span === 'week' ? weekClock(row.at) : clock(row.at))

function headline({ running, hosts, unreachable, notes }: Overview): string {
  if (!running) return 'Der Proxy steht still.'
  if (hosts === 0) return 'Noch ist kein Host eingerichtet.'
  if (unreachable > 0) return `${plural(unreachable, 'Host braucht', 'Hosts brauchen')} dich.`
  if (notes.length > 0) return `Alles läuft. ${plural(notes.length, 'Sache wartet', 'Sachen warten')} auf dich.`
  return 'Alles läuft.'
}

const Notes = ({ notes }: { notes: Note[] }) => (
  <ul className="grid">
    {notes.map((note) => (
      <li key={`${note.to} ${note.title}`} className="border-b border-line last:border-0">
        <Link
          to={note.to}
          search={(note.open ? { open: note.open } : {}) as never}
          className="-mx-3 grid gap-x-6 gap-y-0.5 rounded-md px-3 py-2.5 text-sm hover:bg-sheet sm:grid-cols-[minmax(12rem,20rem)_1fr]"
        >
          <span className="flex min-w-0 items-center gap-2 font-medium">
            <StatusMark tone={note.tone} title={note.tone === 'fail' ? 'Gestört' : 'Wartet'} label={false} />
            <span className="truncate">{note.title}</span>
          </span>
          <span className="text-soft max-sm:pl-5">{note.detail}</span>
        </Link>
      </li>
    ))}
  </ul>
)

const BUSY: Column<Overview['busiest'][number]>[] = [
  { key: 'name', title: 'Host', render: (row) => <span className="font-medium break-all">{row.name}</span> },
  { key: 'requests', title: 'Anfragen', align: 'right', render: (row) => count(row.requests) },
  { key: 'failures', title: 'Gescheitert', align: 'right', render: (row) => count(row.failures), className: '@max-[32rem]:hidden' },
  {
    key: 'time',
    title: 'Antwortzeit',
    align: 'right',
    render: (row) => (row.time === null ? '–' : duration(row.time)),
    className: '@max-[40rem]:hidden',
  },
]

function Live() {
  const { points } = useHalt()
  return <LiveChart points={points} />
}

export function OverviewPage() {
  const [search, setFilters] = useFilters()
  const navigate = useNavigate()
  const admin = useAdmin()
  const span = spanOf(search.span)
  const overview = useApi<Overview>('overview', { span }, { every: 5000 })
  const range = search.span === 'live' ? 'live' : span
  const add = () => void navigate({ to: '/hosts/$id', params: { id: 'neu' } })
  return (
    <Page title="Übersicht">
      <Loaded query={overview}>
        {(data) => (
          <>
            <p className="pb-10 text-lead font-medium tracking-[-0.03em] text-balance">{headline(data)}</p>
            {data.hosts === 0 ? (
              <Section>
                <Empty
                  title="Leg deinen ersten Host an"
                  action={
                    admin && (
                      <div className="flex flex-wrap gap-2">
                        <Button look="solid" icon={<Plus size={14} />} onClick={add}>
                          Host anlegen
                        </Button>
                        <Button onClick={() => void navigate({ to: '/hosts/import' })}>Aus dem NginxProxyManager übernehmen</Button>
                      </div>
                    )
                  }
                >
                  Ein Host verbindet eine Domain mit einem Dienst in deinem Netz. Um das Zertifikat kümmert sich Fairway.
                </Empty>
              </Section>
            ) : (
              <>
                <Section>
                  <Figures>
                    <Figure label="Anfragen" value={`${decimal(data.rate)} /s`} note="Letzte Minute" />
                    <Figure
                      label="Antwortzeit"
                      value={data.time === null ? '–' : duration(data.time)}
                      note="Vom Ziel bis zu dir, im Schnitt"
                    />
                    <Figure
                      label="Verbindungen"
                      value={count(data.connections)}
                      note={data.sockets > 0 ? `Gerade offen, davon ${plural(data.sockets, 'WebSocket', 'WebSockets')}` : 'Gerade offen'}
                    />
                    <Figure
                      label="Gestört"
                      value={count(data.unreachable)}
                      note={`Von ${plural(data.hosts, 'Host', 'Hosts')}`}
                      tone={data.unreachable > 0 ? 'fail' : undefined}
                    />
                  </Figures>
                </Section>
                {data.notes.length > 0 && (
                  <Section title="Braucht dich">
                    <Notes notes={data.notes} />
                  </Section>
                )}
                <Section
                  title="Anfragen"
                  actions={<Segments label="Zeitraum" value={range} options={RANGES} onChange={(next) => setFilters({ span: next })} />}
                >
                  {range === 'live' ? (
                    <Live />
                  ) : (
                    <ColumnChart label="Anfragen" rows={data.buckets} title={bucketTitle(span)} series={ANSWERS} />
                  )}
                </Section>
                {data.busiest.length > 0 && (
                  <Section title="Meistgenutzt" note="Letzte 24 Stunden">
                    <Table
                      label="Meistgenutzte Hosts"
                      rows={data.busiest}
                      columns={BUSY}
                      id={(row) => String(row.id)}
                      onOpen={(row) => void navigate({ to: '/hosts', search: { open: String(row.id) } as never })}
                    />
                  </Section>
                )}
              </>
            )}
          </>
        )}
      </Loaded>
    </Page>
  )
}
