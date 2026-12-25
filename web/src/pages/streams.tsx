import { Plus } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import type { Saved, StreamInput, StreamView } from '@shared/types.ts'
import { ApiError, send, useAdmin, useApi, useSend } from '../lib/api.ts'
import { count, plural } from '../lib/format.ts'
import { announce } from '../lib/live.ts'
import { useFilters } from '../lib/search.ts'
import { Button, Field, Input, SwitchField } from '../ui/controls.tsx'
import { Empty, Facts, Loaded, Page, Section } from '../ui/layout.tsx'
import { StatusMark } from '../ui/marks.tsx'
import { complain, Confirm, Dialog, Drawer } from '../ui/overlay.tsx'
import { Table, type Column } from '../ui/table.tsx'

const TOUCHES = ['streams', 'overview', 'performance']

const COLUMNS: Column<StreamView>[] = [
  { key: 'name', title: 'Name', render: (row) => <span className="font-medium break-words">{row.name}</span>, sort: (row) => row.name },
  { key: 'port', title: 'Port', render: (row) => row.port, sort: (row) => row.port, cell: 'num' },
  {
    key: 'target',
    title: 'Ziel',
    render: (row) => <span className="font-mono text-xs break-all text-soft">{`${row.host}:${row.targetPort}`}</span>,
    className: '@max-[36rem]:hidden',
  },
  { key: 'state', title: 'Zustand', render: (row) => <StatusMark {...row.state} /> },
  { key: 'connections', title: 'Verbindungen', align: 'right', render: (row) => count(row.connections), className: '@max-[48rem]:hidden' },
]

type Draft = Omit<StreamInput, 'port' | 'targetPort'> & { port: string; targetPort: string }

const numeric = (value: string) => value.replace(/\D/g, '')

function StreamForm({ stream, onDone }: { stream: StreamView | null; onDone: (saved: Saved<StreamView>) => void }) {
  const [draft, setDraft] = useState<Draft>(
    stream
      ? { name: stream.name, port: String(stream.port), host: stream.host, targetPort: String(stream.targetPort), enabled: stream.enabled }
      : { name: '', port: '', host: '', targetPort: '', enabled: true },
  )
  const save = useSend((input: Draft) => {
    const body = {
      ...input,
      port: input.port === '' ? null : Number(input.port),
      targetPort: input.targetPort === '' ? null : Number(input.targetPort),
    }
    return stream ? send<Saved<StreamView>>('PUT', `streams/${stream.id}`, body) : send<Saved<StreamView>>('POST', 'streams', body)
  }, TOUCHES)
  const problems = save.error instanceof ApiError ? save.error.fields : {}
  const change = (patch: Partial<Draft>) => setDraft((before) => ({ ...before, ...patch }))
  const submit = (event: FormEvent) => {
    event.preventDefault()
    save.mutate(draft, {
      onSuccess: onDone,
      onError: (error) => {
        if (!(error instanceof ApiError) || Object.keys(error.fields).length === 0) complain(error)
      },
    })
  }
  return (
    <form onSubmit={submit} noValidate className="grid gap-5">
      <Field label="Name" error={problems.name}>
        {(id) => (
          <Input
            id={id}
            placeholder="Spielserver"
            value={draft.name}
            aria-invalid={Boolean(problems.name)}
            onChange={(event) => change({ name: event.target.value })}
          />
        )}
      </Field>
      <Field label="Port auf diesem Server" error={problems.port} hint="In Docker musst du ihn zusätzlich in der compose.yaml freigeben.">
        {(id) => (
          <Input
            id={id}
            inputMode="numeric"
            placeholder="25565"
            className="num w-28"
            value={draft.port}
            aria-invalid={Boolean(problems.port)}
            onChange={(event) => change({ port: numeric(event.target.value) })}
          />
        )}
      </Field>
      <div className="grid grid-cols-[minmax(0,1fr)_7rem] items-start gap-2">
        <Field label="Ziel" hint="0.0.0.0 steht für den Server, auf dem Fairway läuft." error={problems.host}>
          {(id) => (
            <Input
              id={id}
              placeholder="192.168.1.20"
              autoCapitalize="none"
              value={draft.host}
              aria-invalid={Boolean(problems.host)}
              onChange={(event) => change({ host: event.target.value })}
            />
          )}
        </Field>
        <Field label="Port" error={problems.targetPort}>
          {(id) => (
            <Input
              id={id}
              inputMode="numeric"
              placeholder="25565"
              className="num"
              value={draft.targetPort}
              aria-invalid={Boolean(problems.targetPort)}
              onChange={(event) => change({ targetPort: numeric(event.target.value) })}
            />
          )}
        </Field>
      </div>
      <SwitchField label="Eingeschaltet" checked={draft.enabled} onChange={(enabled) => change({ enabled })} />
      <div className="flex justify-end">
        <Button type="submit" look="solid" busy={save.isPending}>
          {stream ? 'Speichern' : 'Stream anlegen'}
        </Button>
      </div>
    </form>
  )
}

function StreamDetails({ stream, onClose, onEdit }: { stream: StreamView; onClose: () => void; onEdit: () => void }) {
  const admin = useAdmin()
  const remove = useSend(() => send<Saved<null>>('DELETE', `streams/${stream.id}`), TOUCHES)
  return (
    <>
      <h2 className="pt-8 pb-6 text-xl font-medium tracking-[-0.015em] break-words">{stream.name}</h2>
      <Section title="Angaben">
        <Facts
          items={[
            [
              'Zustand',
              <span key="state">
                <StatusMark {...stream.state} />
                {stream.state.detail && <span className="mt-1 block text-soft">{stream.state.detail}</span>}
              </span>,
            ],
            ['Port', stream.port],
            [
              'Ziel',
              <span key="target" className="font-mono text-xs text-soft">
                {`${stream.host}:${stream.targetPort}`}
              </span>,
            ],
            ['Offen', plural(stream.connections, 'Verbindung', 'Verbindungen')],
          ]}
        />
      </Section>
      {admin && (
        <div className="flex gap-2 border-t border-line pt-5">
          <Button onClick={onEdit}>Bearbeiten</Button>
          <Confirm
            trigger={<Button look="danger">Löschen</Button>}
            title={`${stream.name} löschen?`}
            text={`Port ${stream.port} nimmt danach nichts mehr an, offene Verbindungen laufen noch bis zu zehn Minuten weiter. Das lässt sich nicht zurücknehmen.`}
            action="Löschen"
            onConfirm={() =>
              remove.mutateAsync().then(
                ({ live }) => {
                  onClose()
                  announce('Stream gelöscht', live)
                },
                (error: Error) => complain(error),
              )
            }
          />
        </div>
      )}
    </>
  )
}

export function StreamsPage() {
  const [search, setFilters] = useFilters()
  const [form, setForm] = useState<{ stream: StreamView | null } | null>(null)
  const admin = useAdmin()
  const streams = useApi<StreamView[]>('streams', {}, { every: 5000 })
  const open = streams.data?.find(({ id }) => String(id) === search.open)
  const add = () => setForm({ stream: null })
  const close = () => setFilters({ open: '' })
  return (
    <Page
      title="Streams"
      intro="Leitet einen ganzen Port weiter, für alles, was kein HTTP spricht: Datenbanken, Mailserver oder Spiele über TCP."
      actions={
        admin && (
          <Button look="solid" icon={<Plus size={14} />} onClick={add}>
            Stream anlegen
          </Button>
        )
      }
    >
      <Loaded query={streams}>
        {(rows) =>
          rows.length > 0 ? (
            <Table
              label="Streams"
              rows={rows}
              columns={COLUMNS}
              id={(row) => String(row.id)}
              onOpen={(row) => setFilters({ open: String(row.id) })}
              active={search.open ?? null}
            />
          ) : (
            <Empty title="Noch keine Streams" action={admin && <Button onClick={add}>Stream anlegen</Button>}>
              Für Webseiten brauchst du keinen, die legst du als Host an.
            </Empty>
          )
        }
      </Loaded>
      <Drawer open={Boolean(open)} onClose={close} title="Stream">
        {open && <StreamDetails stream={open} onClose={close} onEdit={() => setForm({ stream: open })} />}
      </Drawer>
      <Dialog open={form !== null} onClose={() => setForm(null)} title={form?.stream ? 'Stream bearbeiten' : 'Stream anlegen'}>
        <StreamForm
          stream={form?.stream ?? null}
          onDone={({ live }) => {
            setForm(null)
            announce(form?.stream ? 'Stream gespeichert' : 'Stream angelegt', live)
          }}
        />
      </Dialog>
    </Page>
  )
}
