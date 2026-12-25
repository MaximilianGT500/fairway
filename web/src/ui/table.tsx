import { ArrowDown, ArrowUp } from 'lucide-react'
import { useMemo, useState, type ReactNode } from 'react'
import { Checkbox } from './controls.tsx'
import { cx } from './cx.ts'

export interface Column<T> {
  key: string
  title: string
  render: (row: T) => ReactNode
  align?: 'right' | 'center'
  className?: string
  cell?: string
  sort?: (row: T) => number | string | null
}

export interface Selection {
  ids: Set<string>
  onChange: (ids: Set<string>) => void
  only?: Set<string>
}

interface TableProps<T> {
  rows: T[]
  columns: Column<T>[]
  id: (row: T) => string
  onOpen?: (row: T) => void
  selection?: Selection
  label: string
  active?: string | null
  dense?: boolean
  fixed?: boolean
  detail?: (row: T) => ReactNode
  tall?: boolean
}

function compare(a: number | string | null, b: number | string | null): number {
  if (a === null) return b === null ? 0 : 1
  if (b === null) return -1
  return typeof a === 'number' && typeof b === 'number' ? a - b : String(a).localeCompare(String(b), 'de')
}

export function rowClass(clickable: boolean, active: boolean): string {
  return cx(
    'focus-visible:-outline-offset-2',
    clickable && 'cursor-pointer',
    active ? 'row-lit [--row:var(--color-raise)]' : clickable && '[--row:var(--color-sheet)] hover:row-lit',
  )
}

const alignment = (align?: 'right' | 'center') => (align === 'right' ? 'text-right' : align === 'center' ? 'text-center' : 'text-left')

export function Table<T>({
  rows,
  columns,
  id,
  onOpen,
  selection,
  label,
  active,
  dense = false,
  fixed = false,
  detail,
  tall = false,
}: TableProps<T>) {
  const [order, setOrder] = useState<{ key: string; down: boolean } | null>(null)
  const sorted = useMemo(() => {
    const column = columns.find((entry) => entry.key === order?.key)
    if (!order || !column?.sort) return rows
    const by = column.sort
    return rows.toSorted((a, b) => compare(by(a), by(b)) * (order.down ? -1 : 1))
  }, [rows, columns, order])
  const open = selection ? rows.filter((row) => selection.only?.has(id(row)) ?? true) : []
  const all = open.length > 0 && open.every((row) => selection!.ids.has(id(row)))
  const some = open.some((row) => selection!.ids.has(id(row)))
  const pad = dense ? 'py-1.5' : 'py-2.5'

  const toggle = (key: string) =>
    setOrder((before) => (before?.key !== key ? { key, down: true } : before.down ? { key, down: false } : null))

  return (
    <div className="@container relative -mx-4 overflow-x-auto px-4 lg:-mx-3 lg:px-3">
      <table aria-label={label} className={cx('w-full text-sm', fixed && 'table-fixed')}>
        <thead>
          <tr>
            {selection && (
              <th scope="col" className="w-7 border-b border-line pb-2 text-left">
                <Checkbox
                  label="Alle auswählen"
                  checked={all}
                  partial={some && !all}
                  onChange={(next) => selection.onChange(new Set(next ? open.map(id) : []))}
                />
              </th>
            )}
            {columns.map((column) => (
              <th
                key={column.key}
                scope="col"
                aria-sort={order?.key === column.key ? (order.down ? 'descending' : 'ascending') : undefined}
                className={cx(
                  'border-b border-line pr-4 pb-2 font-normal whitespace-nowrap text-faint not-last:@max-[26rem]:pr-2.5 not-last:@min-[72rem]:pr-5 last:pr-0',
                  alignment(column.align),
                  column.className,
                )}
              >
                {column.sort ? (
                  <button
                    type="button"
                    onClick={() => toggle(column.key)}
                    className={cx('inline-flex items-center gap-1 hover:text-ink', order?.key === column.key && 'text-ink')}
                  >
                    {column.title}
                    {order?.key === column.key && (order.down ? <ArrowDown size={12} /> : <ArrowUp size={12} />)}
                  </button>
                ) : (
                  column.title || <span className="sr-only">Aktionen</span>
                )}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {sorted.map((row) => {
            const key = id(row)
            const extra = detail?.(row)
            return [
              <tr
                key={key}
                tabIndex={onOpen ? 0 : undefined}
                onClick={onOpen ? () => onOpen(row) : undefined}
                onKeyDown={
                  onOpen
                    ? (event) => {
                        if (event.target !== event.currentTarget) return
                        if (event.key === 'Enter' || event.key === ' ') {
                          event.preventDefault()
                          onOpen(row)
                        }
                        if (event.key === 'ArrowDown') (event.currentTarget.nextElementSibling as HTMLElement | null)?.focus()
                        if (event.key === 'ArrowUp') (event.currentTarget.previousElementSibling as HTMLElement | null)?.focus()
                      }
                    : undefined
                }
                className={rowClass(Boolean(onOpen), active === key)}
              >
                {selection && (
                  <td className={cx('border-b border-line', pad, tall ? 'pt-3 align-top' : 'align-middle')}>
                    {(selection.only?.has(key) ?? true) && (
                      <Checkbox
                        label="Auswählen"
                        checked={selection.ids.has(key)}
                        onChange={(next) => {
                          const ids = new Set(selection.ids)
                          if (next) ids.add(key)
                          else ids.delete(key)
                          selection.onChange(ids)
                        }}
                      />
                    )}
                  </td>
                )}
                {columns.map((column) => (
                  <td
                    key={column.key}
                    className={cx(
                      'border-b border-line pr-4 not-last:@max-[26rem]:pr-2.5 not-last:@min-[72rem]:pr-5 last:pr-0',
                      pad,
                      tall ? 'align-top' : 'align-middle',
                      alignment(column.align),
                      column.align === 'right' && 'num',
                      fixed && 'truncate',
                      column.className,
                      column.cell,
                    )}
                  >
                    {column.render(row)}
                  </td>
                ))}
              </tr>,
              extra ? (
                <tr key={`${key}-detail`}>
                  <td colSpan={columns.length + (selection ? 1 : 0)} className="border-b border-line">
                    {extra}
                  </td>
                </tr>
              ) : null,
            ]
          })}
        </tbody>
      </table>
    </div>
  )
}
