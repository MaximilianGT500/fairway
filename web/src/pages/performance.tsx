import { Gauge } from 'lucide-react'
import { useState } from 'react'
import { MEASURES, type Measure, type MeasureKind, type Performance, type Pulse } from '@shared/types.ts'
import { ColumnChart } from '../charts/columns.tsx'
import { SERIES } from '../charts/tones.ts'
import { send, useAdmin, useApi, useSend } from '../lib/api.ts'
import { bits, bytes, clockExact, count, decimal, duration, exactDuration, moment, percent, plural, uptime } from '../lib/format.ts'
import { liveText } from '../lib/live.ts'
import { Button, Segments } from '../ui/controls.tsx'
import { Columns, Empty, Facts, Figure, Figures, Loaded, Page, Section } from '../ui/layout.tsx'
import { StatusMark } from '../ui/marks.tsx'
import { complain, Dialog, notify } from '../ui/overlay.tsx'
import { Table, type Column } from '../ui/table.tsx'

const KINDS: { value: MeasureKind; label: string }[] = [
  { value: 'http', label: 'HTTP' },
  { value: 'https', label: 'HTTPS' },
  { value: 'handshake', label: 'Neue Verbindungen' },
]

const HINTS: Record<MeasureKind, string> = {
  http: 'Wie viele Anfragen je Sekunde schafft der Proxy ohne Verschlüsselung?',
  https: 'Wie viele Anfragen je Sekunde schafft der Proxy über bestehende HTTPS-Verbindungen?',
  handshake: 'Wie viele neue HTTPS-Verbindungen je Sekunde baut der Proxy auf? Das kostet am meisten Rechenzeit.',
}

const COLUMNS: Column<Measure>[] = [
  { key: 'at', title: 'Wann', render: (row) => moment(row.at), sort: (row) => row.at, cell: 'whitespace-nowrap' },
  { key: 'kind', title: 'Was', render: (row) => MEASURES[row.kind], cell: 'text-soft', className: '@max-[44rem]:hidden' },
  {
    key: 'rate',
    title: 'Je Sekunde',
    align: 'right',
    render: (row) => <span className="font-medium">{count(Math.round(row.rate))}</span>,
    sort: (row) => row.rate,
  },
  {
    key: 'p50',
    title: 'Hälfte unter',
    align: 'right',
    render: (row) => exactDuration(row.p50),
    sort: (row) => row.p50,
    className: '@max-[36rem]:hidden',
  },
  { key: 'p99', title: '99 % unter', align: 'right', render: (row) => exactDuration(row.p99), sort: (row) => row.p99 },
  {
    key: 'cost',
    title: 'Rechenzeit',
    align: 'right',
    render: (row) => (row.cost > 0 ? `${decimal(row.cost)} µs` : '–'),
    sort: (row) => row.cost,
    className: '@max-[52rem]:hidden',
  },
  {
    key: 'errors',
    title: 'Fehler',
    align: 'right',
    render: (row) => (row.errors > 0 ? <span className="text-fail">{count(row.errors)}</span> : '0'),
    className: '@max-[60rem]:hidden',
  },
]

function MeasureForm({ onDone }: { onDone: (measure: Measure) => void }) {
  const [kind, setKind] = useState<MeasureKind>('https')
  const run = useSend((input: MeasureKind) => send<Measure>('POST', 'measures', { kind: input }), ['measures'])
  return (
    <div className="grid gap-5">
      <div className="grid gap-3">
        <div>
          <Segments label="Was messen" value={kind} options={KINDS} onChange={setKind} />
        </div>
        <p className="text-soft">{HINTS[kind]}</p>
      </div>
      <p className="text-sm text-faint">
        Die Messung läuft fünf Sekunden und lastet diesen Server in der Zeit voll aus. Lastgenerator und Antwort laufen auf demselben
        Server, für echten Verkehr ist also noch mehr Luft.
      </p>
      <div className="flex justify-end">
        <Button look="solid" busy={run.isPending} onClick={() => run.mutate(kind, { onSuccess: onDone, onError: complain })}>
          {run.isPending ? 'Läuft fünf Sekunden' : 'Messung starten'}
        </Button>
      </div>
    </div>
  )
}

const STEPS = 60
const STEP = 5000

function lastMinutes(pulses: Pulse[]): { at: number; requests: number }[] {
  const start = pulses[0]?.at ?? Date.now()
  const missing = Math.max(0, STEPS - pulses.length)
  return [...Array.from({ length: missing }, (_, index) => ({ at: start - (missing - index) * STEP, requests: 0 })), ...pulses]
}

function Now({ data }: { data: Performance }) {
  const pulse = data.pulses.at(-1)
  const timed = data.pulses.findLast(({ time }) => time !== null)
  return (
    <Figures>
      <Figure label="Anfragen" value={`${decimal(pulse?.rate ?? 0)} /s`} note={`${count(data.handshakes)} neue TLS-Verbindungen\u00a0/s`} />
      <Figure label="Antwortzeit" value={timed?.time == null ? '–' : duration(timed.time)} note="Mit der Zeit, die das Ziel braucht" />
      <Figure label="Verbindungen" value={count(pulse?.connections ?? 0)} note="Gerade offen" />
      <Figure label="Durchsatz" value={pulse?.bits == null ? '–' : bits(pulse.bits)} note="Hinein und hinaus" />
      <Figure
        label="Auslastung"
        value={percent((pulse?.busy ?? 0) / 100)}
        note={data.threads ? `Auf ${plural(data.threads, 'Kern', 'Kernen')}` : undefined}
        tone={(pulse?.busy ?? 0) > 85 ? 'wait' : undefined}
      />
      <Figure label="Arbeitsspeicher" value={data.memory === null ? '–' : bytes(data.memory)} note="Nur der Proxy" />
    </Figures>
  )
}

export function PerformancePage() {
  const [measuring, setMeasuring] = useState(false)
  const admin = useAdmin()
  const performance = useApi<Performance>('performance', {}, { every: 5000 })
  const measures = useApi<Measure[]>('measures')
  return (
    <Page
      title="Leistung"
      actions={
        admin && (
          <Button look="solid" icon={<Gauge size={14} />} onClick={() => setMeasuring(true)}>
            Leistung messen
          </Button>
        )
      }
    >
      <Loaded query={performance}>
        {(data) => (
          <>
            <Section>
              <Now data={data} />
            </Section>
            <Section title="Anfragen" note="Letzte fünf Minuten, alle fünf Sekunden">
              <ColumnChart
                label="Anfragen in den letzten fünf Minuten"
                rows={lastMinutes(data.pulses)}
                title={(row) => clockExact(row.at)}
                series={[{ key: 'requests', label: 'Anfragen', color: SERIES[0] }]}
                height={180}
              />
            </Section>
          </>
        )}
      </Loaded>
      <Section title="Messungen">
        <Loaded query={measures}>
          {(rows) =>
            rows.length > 0 ? (
              <Table label="Messungen" rows={rows} columns={COLUMNS} id={(row) => String(row.id)} />
            ) : (
              <Empty title="Noch keine Messung">Eine Messung zeigt dir in fünf Sekunden, wie viel dieser Server schafft.</Empty>
            )
          }
        </Loaded>
      </Section>
      <Loaded query={performance}>
        {(data) => (
          <Columns>
            <Section title="Unterbau">
              <Facts
                items={[
                  ['Zustand', <StatusMark key="state" tone={data.running ? 'ok' : 'fail'} title={data.running ? 'Läuft' : 'Steht'} />],
                  ['Proxy', data.version ? `HAProxy ${data.version.split('-')[0]}` : '–'],
                  ['Verschlüsselung', data.library ?? '–'],
                  ['Protokolle', data.http3 ? 'HTTP/1.1, HTTP/2, HTTP/3' : 'HTTP/1.1, HTTP/2'],
                  ['Läuft', data.uptime === null ? '–' : uptime(data.uptime)],
                ]}
              />
            </Section>
            <Section title="Letzte Änderung">
              {data.lastChange ? (
                <p className="max-w-prose text-soft">
                  {moment(data.lastChange.at)}. {liveText(data.lastChange)}
                </p>
              ) : (
                <p className="text-soft">Seit dem Start hat sich nichts geändert.</p>
              )}
            </Section>
          </Columns>
        )}
      </Loaded>
      <Dialog open={measuring} onClose={() => setMeasuring(false)} title="Leistung messen">
        <MeasureForm
          onDone={(measure) => {
            setMeasuring(false)
            notify('Messung fertig', `${count(Math.round(measure.rate))} je Sekunde, 99 % unter ${exactDuration(measure.p99)}.`)
          }}
        />
      </Dialog>
    </Page>
  )
}
