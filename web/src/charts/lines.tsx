import { ChartLine, Table2 } from 'lucide-react'
import { useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { Button } from '../ui/controls.tsx'
import { Table } from '../ui/table.tsx'
import type { Series } from './columns.tsx'
import { TONES } from './tones.ts'

const LEFT = 66
const TOP = 8
const BOTTOM = 24
const LABEL_ROOM = 72

type Values<K extends string> = Partial<Record<K, number | null>>

function niceTop(top: number, base: number): number {
  const power = base ** Math.floor(Math.log(Math.max(1, top)) / Math.log(base))
  const steps = base === 1024 ? [1, 2, 4, 8, 16, 32, 64, 128, 256, 512, 1024] : [1, 2, 4, 8, 10, 20, 40, 80, 100, 200, 400, 800, 1000]
  return power * steps.find((step) => step * power >= top)!
}

export function LineChart<K extends string, T extends Values<K>>({
  label,
  rows,
  series,
  title,
  format,
  top: fixed,
  base = 1000,
  height = 200,
}: {
  label: string
  rows: T[]
  series: Series<K>[]
  title: (row: T) => string
  format: (value: number) => string
  top?: number
  base?: number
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

  const top = fixed ?? niceTop(Math.max(1, ...rows.flatMap((row) => series.map(({ key }) => row[key] ?? 0))), base)
  const plot = height - TOP - BOTTOM
  const room = Math.max(0, width - LEFT)
  const step = room / Math.max(1, rows.length - 1)
  const every = Math.max(1, Math.ceil(LABEL_ROOM / Math.max(0.1, step)))
  const x = (index: number) => LEFT + index * step
  const y = (value: number) => TOP + plot - (Math.min(value, top) / top) * plot
  const last = rows.findLast((row) => series.some(({ key }) => row[key] != null))
  const hovered = active === null ? undefined : rows[active]
  const text = (value: number | null | undefined) => (value == null ? '–' : format(value))

  const pathOf = (key: K) => {
    let open = false
    return rows
      .map((row, index) => {
        const value = row[key]
        if (value == null) {
          open = false
          return ''
        }
        const point = `${open ? 'L' : 'M'}${x(index).toFixed(1)} ${y(value).toFixed(1)}`
        const alone = !open && rows[index + 1]?.[key] == null
        open = true
        return alone ? `${point}h0.1` : point
      })
      .join('')
  }

  const onMove = (event: PointerEvent<SVGRectElement>) => {
    const area = event.currentTarget.getBoundingClientRect()
    setActive(Math.min(rows.length - 1, Math.max(0, Math.round(((event.clientX - area.left) / area.width) * (rows.length - 1)))))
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
              <span className="h-0.5 w-3 rounded-full" style={{ background: entry.color }} />
              {entry.label}
              <span className="num font-medium text-ink">{text(last?.[entry.key])}</span>
            </li>
          ))}
        </ul>
        <Button
          look="quiet"
          aria-label={asTable ? 'Als Diagramm zeigen' : 'Als Tabelle zeigen'}
          onClick={() => setAsTable(!asTable)}
          icon={asTable ? <ChartLine size={15} /> : <Table2 size={15} />}
        />
      </div>
      {asTable ? (
        <Table
          label={label}
          rows={rows}
          id={title}
          dense
          columns={[
            { key: 'title', title: 'Zeit', render: title },
            ...series.map((entry) => ({
              key: entry.key,
              title: entry.label,
              align: 'right' as const,
              render: (row: T) => text(row[entry.key]),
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
              aria-label={`${label}. ${series.map(({ key, label: name }) => `${name} zuletzt ${text(last?.[key])}`).join(', ')}`}
              tabIndex={0}
              onKeyDown={onKey}
              onBlur={() => setActive(null)}
              className="block overflow-visible rounded-sm focus-visible:outline-offset-4"
            >
              {[0, 0.25, 0.5, 0.75, 1].map((share) => (
                <g key={share}>
                  <line
                    x1={LEFT}
                    x2={width}
                    y1={y(share * top)}
                    y2={y(share * top)}
                    stroke={share === 0 ? TONES.base : TONES.grid}
                    shapeRendering="crispEdges"
                  />
                  {share !== 0.25 && share !== 0.75 && (
                    <text x={LEFT - 10} y={y(share * top) + 4} textAnchor="end" fontSize="12" fill={TONES.axis} className="num">
                      {format(share * top)}
                    </text>
                  )}
                </g>
              ))}
              {rows.map(
                (row, index) =>
                  index % every === 0 &&
                  x(index) < width - 24 && (
                    <text key={index} x={x(index)} y={height - 6} textAnchor="middle" fontSize="12" fill={TONES.axis} className="num">
                      {title(row)}
                    </text>
                  ),
              )}
              {active !== null && (
                <line x1={x(active)} x2={x(active)} y1={TOP} y2={TOP + plot} stroke={TONES.base} shapeRendering="crispEdges" />
              )}
              {series.map(({ key, color }) => (
                <path key={key} d={pathOf(key)} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
              ))}
              {active !== null &&
                series.map(({ key, color }) => {
                  const value = hovered?.[key]
                  return value == null ? null : (
                    <circle key={key} cx={x(active)} cy={y(value)} r="4" fill={color} stroke="#000" strokeWidth="2" />
                  )
                })}
              <rect
                x={LEFT}
                width={room}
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
              style={active < rows.length / 2 ? { left: x(active) + 12 } : { right: width - x(active) + 12 }}
            >
              <div className="mb-1 font-medium">{title(hovered)}</div>
              {series.map((entry) => (
                <div key={entry.key} className="flex items-center gap-2 text-soft">
                  <span className="h-0.5 w-3 rounded-full" style={{ background: entry.color }} />
                  {entry.label}
                  <span className="num ml-auto pl-4 text-ink">{text(hovered[entry.key])}</span>
                </div>
              ))}
            </div>
          )}
          <span className="sr-only" aria-live="polite">
            {active !== null &&
              hovered &&
              `${title(hovered)}: ${series.map((entry) => `${entry.label} ${text(hovered[entry.key])}`).join(', ')}`}
          </span>
        </div>
      )}
    </figure>
  )
}
