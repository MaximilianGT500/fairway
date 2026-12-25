import { useNavigate } from '@tanstack/react-router'
import { useState, type DragEvent, type FormEvent, type ReactNode } from 'react'
import type { ImportDone, ImportDraft, ImportItem, ImportVerdict, Saved, Tone } from '@shared/types.ts'
import { ApiError, send, upload, useSend, useSession } from '../lib/api.ts'
import { count, listed, plural } from '../lib/format.ts'
import { announce } from '../lib/live.ts'
import { Button, CopyButton, Field, FileButton, Input, SecretInput, Segments } from '../ui/controls.tsx'
import { cx } from '../ui/cx.ts'
import { Page, Raw, Section } from '../ui/layout.tsx'
import { StatusMark } from '../ui/marks.tsx'
import { complain } from '../ui/overlay.tsx'
import { Table, type Column } from '../ui/table.tsx'

type Way = 'file' | 'address'

const WAYS: { value: Way; label: string }[] = [
  { value: 'file', label: 'Mit einer Datei' },
  { value: 'address', label: 'Über die Adresse' },
]
const VERDICTS: Record<ImportVerdict, { tone: Tone; title: string }> = {
  ready: { tone: 'ok', title: 'Kommt mit' },
  check: { tone: 'wait', title: 'Kommt ausgeschaltet' },
  known: { tone: 'off', title: 'Gibt es schon' },
  never: { tone: 'fail', title: 'Geht nicht' },
}
const ORDER: ImportVerdict[] = ['check', 'never', 'ready', 'known']
const TOUCHES = ['hosts', 'streams', 'access', 'certificates', 'overview', 'settings', 'shield', 'performance']

function FromFile({ onDraft }: { onDraft: (draft: ImportDraft) => void }) {
  const [over, setOver] = useState(false)
  const read = useSend((file: File) => upload<ImportDraft>('import/file', file), [])
  const pick = (file: File | undefined) => file && read.mutate(file, { onSuccess: onDraft })
  const drop = (event: DragEvent) => {
    event.preventDefault()
    setOver(false)
    pick(event.dataTransfer.files[0])
  }
  return (
    <div className="grid gap-8">
      <div
        onDragOver={(event) => {
          event.preventDefault()
          setOver(true)
        }}
        onDragLeave={() => setOver(false)}
        onDrop={drop}
        className={cx('grid justify-items-start gap-4 rounded-lg border border-dashed p-6', over ? 'border-ink bg-sheet' : 'border-edge')}
      >
        <p className="max-w-prose text-soft">
          Nimm die Datei <code className="font-mono text-ink">database.sqlite</code> aus dem Datenordner des NginxProxyManagers. Oder pack
          den Ordner mit <code className="font-mono text-ink">data</code> und <code className="font-mono text-ink">letsencrypt</code> in ein
          Archiv, dann kommen auch die Zertifikate mit.
        </p>
        <FileButton label="Datei wählen" look="solid" busy={read.isPending} onPick={pick} />
        {read.error && (
          <p role="alert" className="text-sm text-fail">
            {read.error.message}
          </p>
        )}
      </div>
      <div>
        <p className="mb-2 max-w-prose text-sm text-soft">
          So packst du alles zusammen, in dem Ordner mit der compose.yaml des NginxProxyManagers:
        </p>
        <Command text="sudo tar -czf npm.tar.gz data letsencrypt" />
      </div>
    </div>
  )
}

function Command({ text }: { text: string }) {
  return (
    <div className="flex items-start gap-2 rounded-md border border-line bg-sheet py-2 pr-2 pl-3">
      <Raw className="min-w-0 flex-1 py-1 text-ink">{text}</Raw>
      <CopyButton text={text} />
    </div>
  )
}

function FromAddress({ onDraft }: { onDraft: (draft: ImportDraft) => void }) {
  const [draft, setDraft] = useState({ address: '', email: '', password: '', code: '' })
  const [asked, setAsked] = useState(false)
  const read = useSend((input: typeof draft) => send<ImportDraft | { code: true }>('POST', 'import/address', input), [])
  const problems = read.error instanceof ApiError ? read.error.fields : {}
  const field = (name: keyof typeof draft) => ({
    value: draft[name],
    'aria-invalid': Boolean(problems[name]),
    onChange: (event: { target: { value: string } }) => setDraft({ ...draft, [name]: event.target.value }),
  })
  const submit = (event: FormEvent) => {
    event.preventDefault()
    read.mutate(draft, {
      onSuccess: (answer) => ('code' in answer ? setAsked(true) : onDraft(answer)),
      onError: (error) => {
        if (Object.keys(error instanceof ApiError ? error.fields : {}).length === 0) complain(error)
      },
    })
  }
  return (
    <form onSubmit={submit} noValidate className="grid max-w-md gap-5">
      <Field
        label="Adresse"
        error={problems.address}
        hint="So, wie Fairway ihn erreicht. Läuft er auf demselben Server, ist das meist http://host.docker.internal:81."
      >
        {(id) => <Input id={id} type="url" placeholder="http://192.0.2.10:81" {...field('address')} />}
      </Field>
      <Field label="E-Mail" error={problems.email}>
        {(id) => <Input id={id} type="email" {...field('email')} />}
      </Field>
      <Field label="Passwort" error={problems.password} hint="Fairway meldet sich damit einmal an und merkt es sich nicht.">
        {(id) => <SecretInput id={id} autoComplete="off" {...field('password')} />}
      </Field>
      {asked && (
        <Field label="Code" error={problems.code} hint="Aus der App für die Anmeldung in zwei Schritten.">
          {(id) => <Input id={id} autoFocus inputMode="numeric" autoComplete="one-time-code" className="num w-40" {...field('code')} />}
        </Field>
      )}
      <p className="text-xs text-faint">
        Passwörter aus Zugriffslisten und die Schlüssel hochgeladener Zertifikate gibt er so nicht heraus. Mit der Datei kommen sie mit.
      </p>
      <div>
        <Button type="submit" look="solid" busy={read.isPending}>
          Einlesen
        </Button>
      </div>
    </form>
  )
}

const COLUMNS: Column<ImportItem>[] = [
  {
    key: 'name',
    title: 'Name',
    render: (row) => (
      <>
        <span className="font-medium break-all">{row.name}</span>
        {row.others > 0 && <span className="ml-2 whitespace-nowrap text-soft">+{count(row.others)}</span>}
        {row.notes.length > 0 && (
          <ul className="mt-1 grid max-w-prose gap-1 text-soft">
            {row.notes.map((note) => (
              <li key={note} className="break-words">
                {note}
              </li>
            ))}
          </ul>
        )}
      </>
    ),
  },
  {
    key: 'more',
    title: 'Ziel',
    render: (row) => <span className="inline-block min-w-48 font-mono text-xs break-all text-soft">{row.more}</span>,
    className: '@max-[44rem]:hidden',
  },
  {
    key: 'verdict',
    title: 'Was passiert',
    render: (row) => (
      <StatusMark
        {...(row.verdict === 'ready' && !row.enabled
          ? { tone: 'off' as const, title: 'Ist dort aus, bleibt aus' }
          : row.verdict === 'ready' && row.notes.length > 0
            ? { tone: 'ok' as const, title: 'Kommt mit, mit Hinweis' }
            : VERDICTS[row.verdict])}
      />
    ),
  },
]

const Todo = ({ title, children }: { title: string; children: ReactNode }) => (
  <li className="grid gap-1.5 border-b border-line py-4 first:pt-0 last:border-0">
    <span className="font-medium">{title}</span>
    <div className="max-w-prose text-soft">{children}</div>
  </li>
)

function Todos({ draft, skipped }: { draft: ImportDraft; skipped: Set<string> }) {
  const streams = draft.items.filter(({ key, group, verdict }) => group === 'streams' && verdict === 'ready' && !skipped.has(key))
  const ports = draft.ports.filter((port) => streams.some(({ name }) => name === `Port ${port}`))
  if (draft.unknown.length === 0 && !(draft.inContainer && ports.length > 0)) return null
  return (
    <Section title="Danach">
      <ul>
        {draft.unknown.length > 0 && (
          <Todo title={`${plural(draft.unknown.length, 'Ziel', 'Ziele')} findet Fairway noch nicht`}>
            Es geht um <span className="text-ink">{draft.unknown.join(', ')}</span>. Das sind wohl Container. Häng sie an das Docker-Netz{' '}
            <code className="font-mono text-ink">fairway</code>, dann erreicht er sie unter diesem Namen.
          </Todo>
        )}
        {draft.inContainer && ports.length > 0 && (
          <Todo title="Gib die Ports deiner Streams frei">
            <p className="mb-2">Leg dafür eine compose.override.yaml neben die compose.yaml von Fairway:</p>
            <Command text={`services:\n  fairway:\n    ports:\n${ports.map((port) => `      - ${port}:${port}`).join('\n')}`} />
          </Todo>
        )}
      </ul>
    </Section>
  )
}

function Review({ draft, onDone, onBack }: { draft: ImportDraft; onDone: (done: ImportDone) => void; onBack: () => void }) {
  const possible = draft.items.filter(({ verdict }) => verdict === 'ready' || verdict === 'check')
  const [chosen, setChosen] = useState(() => new Set(possible.map(({ key }) => key)))
  const take = useSend(
    () =>
      send<Saved<ImportDone>>('POST', `import/${draft.id}`, { skip: possible.filter(({ key }) => !chosen.has(key)).map(({ key }) => key) }),
    TOUCHES,
  )
  const picked = possible.filter(({ key }) => chosen.has(key))
  const rows = draft.items.toSorted((a, b) => ORDER.indexOf(a.verdict) - ORDER.indexOf(b.verdict) || b.notes.length - a.notes.length)
  const extras = [
    draft.lists.length > 0 && plural(draft.lists.length, 'Zugriffsliste', 'Zugriffslisten'),
    draft.certificates > 0 && plural(draft.certificates, 'Zertifikat', 'Zertifikate'),
    draft.fallback && 'die Einstellung für unbekannte Domains',
  ].filter((part) => typeof part === 'string')
  const start = () =>
    take.mutate(undefined, {
      onSuccess: ({ item, live }) => {
        onDone(item)
        announce('Übernommen', live)
      },
      onError: complain,
    })
  return (
    <>
      <p className="pb-4 text-lead font-medium tracking-[-0.03em] text-balance">
        {possible.length === 0
          ? 'Hier gibt es nichts mehr zu übernehmen.'
          : `${count(possible.length)} von ${count(draft.items.length)} kommen mit.`}
      </p>
      <p className="max-w-prose pb-8 text-soft">
        {extras.length > 0 && <>Dazu kommen {listed(extras)}. </>}Am NginxProxyManager ändert Fairway nichts.
      </p>
      <Section
        title="Hosts und Streams"
        actions={
          <>
            <Button look="quiet" onClick={onBack}>
              Andere Quelle
            </Button>
            {possible.length > 0 && (
              <Button look="solid" busy={take.isPending} disabled={picked.length === 0} onClick={start}>
                {picked.length === possible.length ? 'Alle übernehmen' : `${count(picked.length)} übernehmen`}
              </Button>
            )}
          </>
        }
      >
        <Table
          label="Hosts und Streams"
          rows={rows}
          columns={COLUMNS}
          id={(row) => row.key}
          tall
          selection={{ ids: chosen, onChange: setChosen, only: new Set(possible.map(({ key }) => key)) }}
        />
      </Section>
      <Todos draft={draft} skipped={new Set(possible.filter(({ key }) => !chosen.has(key)).map(({ key }) => key))} />
    </>
  )
}

export function ImportPage() {
  const navigate = useNavigate()
  const demo = useSession().data?.demo
  const [way, setWay] = useState<Way>('file')
  const [draft, setDraft] = useState<ImportDraft | null>(null)
  const [done, setDone] = useState<ImportDone | null>(null)
  const open = draft?.items.filter(({ verdict, notes }) => verdict === 'check' || (verdict === 'ready' && notes.length > 0)) ?? []
  return (
    <Page title="Aus dem NginxProxyManager übernehmen" back={{ to: '/hosts', label: 'Hosts' }}>
      {done && draft ? (
        <>
          <p className="pb-4 text-lead font-medium tracking-[-0.03em] text-balance">
            {listed([
              ...(done.hosts > 0 ? [plural(done.hosts, 'Host', 'Hosts')] : []),
              ...(done.streams > 0 ? [plural(done.streams, 'Stream', 'Streams')] : []),
            ])}{' '}
            übernommen.
          </p>
          <p className="max-w-prose pb-8 text-soft">
            Prüf sie jetzt in Ruhe. Erst wenn Fairway die Ports 80 und 443 bekommt, landen Besucher hier. Stopp dafür den NginxProxyManager.
          </p>
          <div className="pb-10">
            <Button look="solid" onClick={() => void navigate({ to: '/hosts' })}>
              Zu den Hosts
            </Button>
          </div>
          <Todos draft={draft} skipped={new Set()} />
          {open.length > 0 && (
            <Section title="Schau dir das an" note="Steht auch im Protokoll">
              <Table label="Hinweise" rows={open} columns={COLUMNS} id={(row) => row.key} tall />
            </Section>
          )}
        </>
      ) : draft ? (
        <Review draft={draft} onDone={setDone} onBack={() => setDraft(null)} />
      ) : (
        <Section>
          <div className="grid gap-8 xl:max-w-3xl">
            <p className="max-w-prose text-soft">
              Fairway liest Hosts, Umleitungen, Streams, Zugriffslisten und Zertifikate und zeigt dir erst, was daraus wird. Übernommen wird
              nichts, bevor du zustimmst.
              {demo && ' In der Demo kannst du es gefahrlos ausprobieren, nichts davon bleibt gespeichert.'}
            </p>
            <Segments label="Woher" value={way} options={WAYS} onChange={setWay} />
            {way === 'file' ? <FromFile onDraft={setDraft} /> : <FromAddress onDraft={setDraft} />}
          </div>
        </Section>
      )}
    </Page>
  )
}
