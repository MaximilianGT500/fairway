import type { EventLine } from '@shared/types.ts'
import { useApi } from '../lib/api.ts'
import { moment } from '../lib/format.ts'
import { useFilters } from '../lib/search.ts'
import { Button, SearchField } from '../ui/controls.tsx'
import { Empty, Loaded, Page } from '../ui/layout.tsx'
import { Table, type Column } from '../ui/table.tsx'

const COLUMNS: Column<EventLine>[] = [
  { key: 'at', title: 'Wann', render: (row) => moment(row.at), cell: 'num whitespace-nowrap text-soft' },
  { key: 'action', title: 'Was', render: (row) => <span className="font-medium">{row.action}</span> },
  {
    key: 'subject',
    title: 'Betrifft',
    render: (row) => (
      <span className="break-words">
        {row.subject}
        {row.detail && <span className="block text-soft">{row.detail}</span>}
      </span>
    ),
  },
  {
    key: 'user',
    title: 'Wer',
    render: (row) => <span className="block max-w-40 truncate">{row.user}</span>,
    className: '@max-[40rem]:hidden',
    cell: 'text-soft',
  },
]

export function EventsPage() {
  const [search, setFilters] = useFilters()
  const events = useApi<EventLine[]>('events', { q: search.q })
  return (
    <Page title="Protokoll" intro="Wer hat wann etwas geändert? Fairway merkt sich die letzten 5.000 Einträge.">
      <div className="pb-5">
        <SearchField
          value={search.q ?? ''}
          onChange={(q) => setFilters({ q })}
          placeholder="Name, Domain oder Aktion"
          className="w-full sm:w-72"
        />
      </div>
      <Loaded query={events}>
        {(rows) =>
          rows.length > 0 ? (
            <Table label="Protokoll" rows={rows} columns={COLUMNS} id={(row) => String(row.id)} />
          ) : search.q ? (
            <Empty title="Dazu steht nichts im Protokoll" action={<Button onClick={() => setFilters({ q: '' })}>Suche leeren</Button>} />
          ) : (
            <Empty title="Noch ist nichts passiert" />
          )
        }
      </Loaded>
    </Page>
  )
}
