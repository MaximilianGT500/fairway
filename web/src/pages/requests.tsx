import { REASONS, type HostView, type LogRule, type RequestLine, type Settings, type Tone } from '@shared/types.ts'
import { LiveChart, LiveFigures, useHalt } from '../charts/live.tsx'
import { useApi } from '../lib/api.ts'
import { bytes, clockExact, duration } from '../lib/format.ts'
import { useFilters } from '../lib/search.ts'
import { Button, SearchField, Select } from '../ui/controls.tsx'
import { Empty, Loaded, Page, Section } from '../ui/layout.tsx'
import { StatusMark } from '../ui/marks.tsx'
import { Table, type Column } from '../ui/table.tsx'

const STATUS: { value: '' | '2' | '3' | '4' | '5'; label: string }[] = [
  { value: '', label: 'Jede Antwort' },
  { value: '2', label: 'Beantwortet' },
  { value: '3', label: 'Umgeleitet' },
  { value: '4', label: 'Abgewiesen' },
  { value: '5', label: 'Gescheitert' },
]

const NOTES: Record<LogRule | 'mixed', string> = {
  full: 'Sie liegen nur im Arbeitsspeicher und verschwinden von selbst wieder',
  short: 'Zensiert und nur im Arbeitsspeicher',
  mixed: 'Nur im Arbeitsspeicher, bei manchen Hosts zensiert oder gar nicht',
  off: 'Fairway hält gerade nichts fest',
}

const toneOf = (status: number): Tone => (status >= 500 || status <= 0 ? 'fail' : status >= 400 ? 'wait' : 'ok')

const COLUMNS: Column<RequestLine & { key: string }>[] = [
  { key: 'at', title: 'Zeit', render: (row) => clockExact(row.at), cell: 'num whitespace-nowrap text-soft' },
  {
    key: 'status',
    title: 'Antwort',
    render: (row) => (
      <span className="flex flex-wrap items-center gap-x-2">
        <StatusMark tone={toneOf(row.status)} title={row.status > 0 ? String(row.status) : 'Abgebrochen'} />
        {row.status === 101 && <span className="whitespace-nowrap text-faint @max-[40rem]:hidden">WebSocket</span>}
        {row.reason && <span className="whitespace-nowrap text-faint @max-[40rem]:hidden">{REASONS[row.reason]}</span>}
      </span>
    ),
  },
  {
    key: 'address',
    title: 'Anfrage',
    render: (row) => (
      <span className="wrap-anywhere">
        <span className="mr-2 font-mono text-xs text-faint">{row.method}</span>
        {row.host}
        <wbr />
        <span className="text-soft">{row.path}</span>
        {row.reason && <span className="hidden text-faint @max-[40rem]:block">{REASONS[row.reason]}</span>}
      </span>
    ),
  },
  { key: 'client', title: 'Von', render: (row) => row.client, className: '@max-[56rem]:hidden', cell: 'font-mono text-xs text-soft' },
  {
    key: 'protocol',
    title: 'Protokoll',
    render: (row) => row.protocol,
    className: '@max-[72rem]:hidden',
    cell: 'text-soft whitespace-nowrap',
  },
  {
    key: 'bytes',
    title: 'Größe',
    align: 'right',
    render: (row) => bytes(row.bytes),
    className: '@max-[64rem]:hidden',
    cell: 'whitespace-nowrap',
  },
  {
    key: 'ms',
    title: 'Dauer',
    align: 'right',
    render: (row) => duration(row.ms),
    className: '@max-[40rem]:hidden',
    cell: 'whitespace-nowrap',
  },
]

function Live() {
  const { points, button } = useHalt()
  return (
    <Section title="Live" note="Letzte zwei Minuten, jede Sekunde" actions={button}>
      <div className="grid gap-8">
        <LiveFigures points={points} />
        <LiveChart points={points} />
      </div>
    </Section>
  )
}

export function RequestsPage() {
  const [search, setFilters] = useFilters()
  const settings = useApi<Settings>('settings')
  const requests = useApi<RequestLine[]>('requests', { q: search.q, status: search.status }, { every: 3000 })
  const filtered = Boolean(search.q || search.status)
  const hosts = useApi<HostView[]>('hosts')
  const usual = settings.data?.log ?? 'full'
  const rules = new Set([usual, ...(hosts.data ?? []).map(({ log }) => (log === 'same' ? usual : log))])
  const watching = rules.size > 1 || usual !== 'off'
  return (
    <Page title="Anfragen">
      <Live />
      <Section title="Die jüngsten" note={NOTES[rules.size > 1 ? 'mixed' : usual]} className="pb-0">
        {watching && (
          <div className="flex flex-wrap gap-2 pb-5">
            <SearchField
              value={search.q ?? ''}
              onChange={(q) => setFilters({ q })}
              placeholder="Domain, Pfad, IP oder Kennung"
              className="w-full sm:w-72"
            />
            <Select
              label="Antwort"
              value={(search.status ?? '') as (typeof STATUS)[number]['value']}
              options={STATUS}
              onChange={(status) => setFilters({ status })}
              className="min-w-36"
            />
          </div>
        )}
        <Loaded query={requests}>
          {(rows) =>
            rows.length > 0 ? (
              <Table
                label="Anfragen"
                rows={rows.map((row, index) => ({ ...row, key: `${row.at} ${rows.length - index}` }))}
                columns={COLUMNS}
                id={(row) => row.key}
                dense
              />
            ) : !watching ? (
              <Empty title="Das Mitschreiben ist aus">
                Schalte es unter Einstellungen im Abschnitt Datenschutz ein, dann erscheinen Anfragen hier.
              </Empty>
            ) : filtered ? (
              <Empty
                title="Dazu gibt es keine Anfrage"
                action={<Button onClick={() => setFilters({ q: '', status: '' })}>Filter leeren</Button>}
              >
                Probier eine andere Domain oder Antwort.
              </Empty>
            ) : (
              <Empty title="Noch keine Anfragen">Öffne einen deiner Hosts, dann siehst du ihn hier.</Empty>
            )
          }
        </Loaded>
      </Section>
    </Page>
  )
}
