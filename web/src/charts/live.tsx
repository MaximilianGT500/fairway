import { Pause, Play } from 'lucide-react'
import { useState } from 'react'
import type { LivePoint } from '@shared/types.ts'
import { bits, clockExact, count, decimal } from '../lib/format.ts'
import { filled, useLive } from '../lib/stream.ts'
import { ANSWERS } from '../pages/overview.tsx'
import { Button } from '../ui/controls.tsx'
import { Figure, Figures } from '../ui/layout.tsx'
import { ColumnChart } from './columns.tsx'

const RECENT = 5
const mean = (points: LivePoint[], value: (point: LivePoint) => number) =>
  points.length > 0 ? points.reduce((sum, point) => sum + value(point), 0) / points.length : 0

export function useHalt() {
  const points = useLive()
  const [halted, setHalted] = useState<LivePoint[] | null>(null)
  return {
    points: halted ?? points,
    button: (
      <Button icon={halted ? <Play size={14} /> : <Pause size={14} />} onClick={() => setHalted(halted ? null : points)}>
        {halted ? 'Weiter' : 'Anhalten'}
      </Button>
    ),
  }
}

export function LiveFigures({ points }: { points: LivePoint[] }) {
  const recent = points.slice(-RECENT)
  const last = points.at(-1)
  return (
    <Figures>
      <Figure label="Anfragen" value={`${decimal(mean(recent, ({ good, refused, failed }) => good + refused + failed))} /s`} />
      <Figure label="Durchsatz" value={bits(mean(recent, ({ bytes }) => bytes) * 8)} />
      <Figure label="Verbindungen" value={count(last?.connections ?? 0)} />
      <Figure label="WebSockets" value={count(last?.sockets ?? 0)} />
    </Figures>
  )
}

export const LiveChart = ({ points }: { points: LivePoint[] }) => (
  <ColumnChart
    label="Anfragen je Sekunde in den letzten zwei Minuten"
    rows={filled(points)}
    title={(row) => clockExact(row.at)}
    series={ANSWERS}
  />
)
