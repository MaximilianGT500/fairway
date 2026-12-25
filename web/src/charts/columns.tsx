import { ChartColumn, Table2 } from 'lucide-react'
import { useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { count } from '../lib/format.ts'
import { Button } from '../ui/controls.tsx'
import { Table } from '../ui/table.tsx'
import { TONES } from './tones.ts'

export interface Series<K extends string> {
  key: K
  label: string
  color: string
}

const LEFT = 36
const TOP = 8
const BOTTOM = 24
const LABEL_ROOM = 64

function niceStep(top: number): number {
  const rough = top / 3
  const power = 10 ** Math.floor(Math.log10(rough))
  return Math.max(1, Math.ceil([1, 2, 2.5, 5, 10].find((unit) => unit * power >= rough)! * power))
}

function roundedTop(x: number, y: number, width: number, height: number): string {
  const radius = Math.min(3, width / 2, height)
  return `M${x} ${y + height}V${y + radius}Q${x} ${y} ${x + radius} ${y}H${x + width - radius}Q${x + width} ${y} ${x + width} ${y + radius}V${y + height}Z`
}

export function ColumnChart<K extends string, T extends Record<K, number>>({
  label,
  rows,
  series,
  title,
  height = 220,
}: {
  label: string
  rows: T[]
  series: Series<K>[]
  title: (row: T) => string
  height?: number
}) {
  const box = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  const [active, setActive] = useState<number | null>(null)
  const [asTable, setAsTable] = useState(false)

  useLayoutEffect(() => {
    const element = box.current
    if (!element) return
    const observer = new ResizeObserver(() => setWidth(element.clientWidth))
    observer.observe(element)
    return () => observer.disconnect()
  }, [asTable])

  const sum = (row: T) => series.reduce((total, { key }) => total + row[key], 0)
  const step = niceStep(Math.max(1, ...rows.map(sum)))
  const top = Math.ceil(Math.max(1, ...rows.map(sum)) / step) * step
  const plot = height - TOP - BOTTOM
  const band = Math.max(0, width - LEFT) / Math.max(1, rows.length)
  const thick = Math.min(24, Math.max(1, band * 0.76))
  const every = Math.max(1, Math.ceil(LABEL_ROOM / Math.max(1, band)))
  const hovered = active === null ? undefined : rows[active]
  const totals = series.map(({ key, label: name }) => `${name}: ${count(rows.reduce((total, row) => total + row[key], 0))}`).join(', ')

  const onMove = (event: PointerEvent<SVGRectElement>) => {
    const area = event.currentTarget.getBoundingClientRect()
    setActive(Math.min(rows.length - 1, Math.max(0, Math.floor(((event.clientX - area.left) / area.width) * rows.length))))
  }
  const onKey = (event: KeyboardEvent) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    event.preventDefault()
    setActive((before) => Math.min(rows.length - 1, Math.max(0, (before ?? rows.length) + (event.key === 'ArrowLeft' ? -1 : 1))))
  }

  return (
    <figure className="min-w-0">
      <div className="mb-3 flex min-h-8 items-center justify-between gap-4">
        <ul className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
          {series.map((entry) => (
            <li key={entry.key} className="flex items-center gap-2 text-soft">
              <span className="size-2 rounded-[2px]" style={{ background: entry.color }} />
              {entry.label}
              <span className="num font-medium text-ink">{count(rows.reduce((total, row) => total + row[entry.key], 0))}</span>
            </li>
          ))}
        </ul>
        <Button
          look="quiet"
          aria-label={asTable ? 'Als Diagramm zeigen' : 'Als Tabelle zeigen'}
          onClick={() => setAsTable(!asTable)}
          icon={asTable ? <ChartColumn size={15} /> : <Table2 size={15} />}
        />
      </div>
      {asTable ? (
        <Table
          label={label}
          rows={rows}
          id={title}
          dense
          columns={[
            { key: 'title', title: 'Zeitraum', render: title },
            ...series.map((entry) => ({
              key: entry.key,
              title: entry.label,
              align: 'right' as const,
              render: (row: T) => count(row[entry.key]),
            })),
          ]}
        />
      ) : (
        <div ref={box} className="relative" style={{ height }}>
          {width > 0 && (
            <svg
              width={width}
              height={height}
              role="img"
              aria-label={`${label}. ${totals}`}
              tabIndex={0}
              onKeyDown={onKey}
              onBlur={() => setActive(null)}
              className="block overflow-visible rounded-sm focus-visible:outline-offset-4"
            >
              {Array.from({ length: top / step + 1 }, (_, index) => index * step).map((tick) => {
                const y = TOP + plot - (tick / top) * plot
                return (
                  <g key={tick}>
                    <line x1={LEFT} x2={width} y1={y} y2={y} stroke={tick === 0 ? TONES.base : TONES.grid} shapeRendering="crispEdges" />
                    <text x={LEFT - 10} y={y + 4} textAnchor="end" fontSize="12" fill={TONES.axis} className="num">
                      {count(tick)}
                    </text>
                  </g>
                )
              })}
              {active !== null && (
                <rect x={LEFT + active * band} y={TOP} width={band} height={plot} fill={TONES.hover} fillOpacity="0.07" />
              )}
              {rows.map((row, index) => {
                const x = LEFT + index * band + (band - thick) / 2
                const shown = series.filter(({ key }) => row[key] > 0)
                let floor = TOP + plot
                return (
                  <g key={title(row)}>
                    {shown.map((entry, order) => {
                      const gap = order > 0 ? 2 : 0
                      const size = Math.max(1.5, (row[entry.key] / top) * plot - gap)
                      floor -= gap + size
                      return order === shown.length - 1 ? (
                        <path key={entry.key} d={roundedTop(x, floor, thick, size)} fill={entry.color} />
                      ) : (
                        <rect key={entry.key} x={x} y={floor} width={thick} height={size} fill={entry.color} />
                      )
                    })}
                    {index % every === 0 && (
                      <text x={x + thick / 2} y={height - 6} textAnchor="middle" fontSize="12" fill={TONES.axis} className="num">
                        {title(row)}
                      </text>
                    )}
                  </g>
                )
              })}
              <rect
                x={LEFT}
                width={Math.max(0, width - LEFT)}
                height={height}
                fill="transparent"
                onPointerMove={onMove}
                onPointerLeave={() => setActive(null)}
              />
            </svg>
          )}
          {hovered && active !== null && (
            <div
              className="pointer-events-none absolute top-0 z-10 min-w-36 rounded-md border border-edge bg-sheet px-3 py-2 text-xs shadow-xl shadow-black"
              style={active < rows.length / 2 ? { left: LEFT + (active + 1) * band + 8 } : { right: width - LEFT - active * band + 8 }}
            >
              <div className="mb-1 font-medium">{title(hovered)}</div>
              {series.map((entry) => (
                <div key={entry.key} className="flex items-center gap-2 text-soft">
                  <span className="size-2 rounded-[2px]" style={{ background: entry.color }} />
                  {entry.label}
                  <span className="num ml-auto pl-4 text-ink">{count(hovered[entry.key])}</span>
                </div>
              ))}
            </div>
          )}
          <span className="sr-only" aria-live="polite">
            {hovered && `${title(hovered)}: ${series.map((entry) => `${entry.label} ${count(hovered[entry.key])}`).join(', ')}`}
          </span>
        </div>
      )}
    </figure>
  )
}
