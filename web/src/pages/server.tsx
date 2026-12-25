import type { LivePoint, Machine, MachineBucket, MachineView, Span } from '@shared/types.ts'
import type { Series } from '../charts/columns.tsx'
import { LineChart } from '../charts/lines.tsx'
import { SERIES } from '../charts/tones.ts'
import { useApi } from '../lib/api.ts'
import { bits, bytes, clock, clockExact, decimal, percent, plural, uptime, weekClock } from '../lib/format.ts'
import { useFilters } from '../lib/search.ts'
import { filled, useLive } from '../lib/stream.ts'
import { Segments } from '../ui/controls.tsx'
import { Columns, Empty, Facts, Figure, Figures, Loaded, Page, Section } from '../ui/layout.tsx'

type Range = Span | 'live'
const RANGES: { value: Range; label: string }[] = [
  { value: 'live', label: 'Live' },
  { value: 'hour', label: 'Stunde' },
  { value: 'day', label: 'Tag' },
  { value: 'week', label: 'Woche' },
]

const share = ({ used, total }: { used: number; total: number }) => (total > 0 ? used / total : 0)

const LOAD: Series<'cpu' | 'memory'>[] = [
  { key: 'cpu', label: 'Prozessor', color: SERIES[1] },
  { key: 'memory', label: 'Arbeitsspeicher', color: SERIES[4] },
]
const FLOW: Series<'received' | 'sent'>[] = [
  { key: 'received', label: 'Hinein', color: SERIES[4] },
  { key: 'sent', label: 'Hinaus', color: SERIES[2] },
]

interface Row {
  at: number
  cpu: number | null
  memory: number | null
  received: number | null
  sent: number | null
}

const NOTHING = { cpu: null, memory: null, received: null, sent: null }

const fromLive = ({ at, machine }: LivePoint): Row =>
  machine
    ? { at, cpu: machine.cpu, memory: share(machine.memory), received: machine.received * 8, sent: machine.sent * 8 }
    : { at, ...NOTHING }

const fromPast =
  (size: number) =>
  (row: MachineBucket | { at: number; cpu: null }): Row =>
    row.cpu === null
      ? { at: row.at, ...NOTHING }
      : { at: row.at, cpu: row.cpu, memory: row.memory, received: (row.received * 8) / size, sent: (row.sent * 8) / size }

function Now({ machine }: { machine: Machine }) {
  const disk = machine.disk
  return (
    <Figures>
      <Figure
        label="Prozessor"
        value={percent(machine.cpu)}
        note={`${plural(machine.cores, 'Kern', 'Kerne')}, Last ${decimal(machine.load)}`}
        tone={machine.cpu > 0.9 ? 'wait' : undefined}
      />
      <Figure
        label="Arbeitsspeicher"
        value={percent(share(machine.memory))}
        note={`${bytes(machine.memory.used)} von ${bytes(machine.memory.total)}`}
        tone={share(machine.memory) > 0.95 ? 'wait' : undefined}
      />
      <Figure
        label="Festplatte"
        value={disk ? percent(share(disk)) : '–'}
        note={disk ? `${bytes(disk.total - disk.used)} frei` : undefined}
        tone={disk && share(disk) > 0.9 ? 'wait' : undefined}
      />
      <Figure label="Netz" value={bits((machine.received + machine.sent) * 8)} note="Hinein und hinaus" />
    </Figures>
  )
}

export function ServerPage() {
  const [search, setFilters] = useFilters()
  const range = RANGES.find(({ value }) => value === search.span)?.value ?? 'live'
  const live = useLive()
  const view = useApi<MachineView>('machine', { span: range === 'live' ? 'hour' : range }, { every: 10_000 })
  const machine = live.at(-1)?.machine ?? view.data?.now ?? null
  const rows = range === 'live' ? filled(live).map(fromLive) : (view.data?.rows ?? []).map(fromPast(view.data?.size ?? 60))
  const title = (row: Row) => (range === 'live' ? clockExact(row.at) : range === 'week' ? weekClock(row.at) : clock(row.at))
  return (
    <Page title="Server">
      <Loaded query={view}>
        {(data) =>
          machine ? (
            <>
              <Section>
                <Now machine={machine} />
              </Section>
              <Section
                title="Auslastung"
                actions={<Segments label="Zeitraum" value={range} options={RANGES} onChange={(span) => setFilters({ span })} />}
              >
                <LineChart label="Auslastung" rows={rows} series={LOAD} title={title} format={percent} top={1} />
              </Section>
              <Section title="Netz">
                <LineChart label="Netz" rows={rows} series={FLOW} title={title} format={bits} />
              </Section>
              <Columns>
                <Section title="Mehr">
                  <Facts
                    items={[
                      ['Läuft seit', uptime(machine.uptime)],
                      ['Temperatur', machine.heat === null ? 'Kein Fühler' : `${decimal(machine.heat)} °C`],
                      ['Auslagerung', machine.swap ? `${bytes(machine.swap.used)} von ${bytes(machine.swap.total)}` : 'Keine'],
                      ['HAProxy belegt', data.own.proxy === null ? '–' : bytes(data.own.proxy)],
                      ['Fairway belegt', bytes(data.own.fairway)],
                    ]}
                  />
                </Section>
                <Section title="Gut zu wissen">
                  <p className="max-w-prose text-soft">
                    Prozessor und Arbeitsspeicher gelten für den ganzen Server. In Docker zählt beim Netz nur, was durch Fairway läuft. Ab
                    wann Fairway warnt, stellst du unter Einstellungen ein.
                  </p>
                </Section>
              </Columns>
            </>
          ) : (
            <Empty title="Hier gibt es keine Werte">Fairway liest sie aus /proc. Das gibt es nur unter Linux.</Empty>
          )
        }
      </Loaded>
    </Page>
  )
}
