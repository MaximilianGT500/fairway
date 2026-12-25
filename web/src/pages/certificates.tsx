import { Upload } from 'lucide-react'
import { useId, useState, type FormEvent } from 'react'
import type { CertificateView, Saved } from '@shared/types.ts'
import { ApiError, send, useAdmin, useApi, useSend } from '../lib/api.ts'
import { count, date, distance, moment } from '../lib/format.ts'
import { announce } from '../lib/live.ts'
import { useFilters } from '../lib/search.ts'
import { Button, Field, TextArea } from '../ui/controls.tsx'
import { Empty, Facts, Loaded, Page, Section } from '../ui/layout.tsx'
import { StatusMark } from '../ui/marks.tsx'
import { complain, Confirm, Dialog, Drawer, notify } from '../ui/overlay.tsx'
import { Table, type Column } from '../ui/table.tsx'

const TOUCHES = ['certificates', 'hosts', 'overview']
const ORIGIN = { auto: 'Let’s Encrypt', own: 'Hochgeladen' } as const

const COLUMNS: Column<CertificateView>[] = [
  {
    key: 'domains',
    title: 'Domains',
    sort: (row) => row.domains[0] ?? '',
    render: (row) => (
      <>
        <span className="font-medium break-all">{row.domains[0]}</span>
        {row.domains.length > 1 && <span className="ml-2 whitespace-nowrap text-soft">+{count(row.domains.length - 1)}</span>}
      </>
    ),
  },
  { key: 'kind', title: 'Herkunft', render: (row) => ORIGIN[row.kind], className: '@max-[40rem]:hidden', cell: 'text-soft' },
  { key: 'state', title: 'Zustand', render: (row) => <StatusMark {...row.state} /> },
  {
    key: 'expires',
    title: 'Gültig bis',
    align: 'right',
    sort: (row) => row.expiresAt,
    render: (row) => (row.expiresAt === null ? <span className="text-faint">–</span> : date(row.expiresAt)),
    className: '@max-[32rem]:hidden',
  },
]

function PemField({
  label,
  error,
  value,
  onChange,
  hint,
  accept,
}: {
  label: string
  error?: string | undefined
  value: string
  onChange: (value: string) => void
  hint: string
  accept: string
}) {
  const picker = useId()
  return (
    <Field label={label} error={error} hint={hint}>
      {(id) => (
        <div className="grid gap-2">
          <TextArea
            id={id}
            rows={5}
            className="font-mono text-xs"
            placeholder="-----BEGIN"
            value={value}
            aria-invalid={Boolean(error)}
            onChange={(event) => onChange(event.target.value)}
          />
          <label
            htmlFor={picker}
            className="w-fit cursor-pointer text-xs text-soft underline underline-offset-4 has-focus-visible:outline-2 has-focus-visible:outline-ink hover:text-ink"
          >
            Aus Datei übernehmen
            <input
              id={picker}
              type="file"
              accept={accept}
              className="sr-only"
              onChange={(event) => {
                const file = event.target.files?.[0]
                event.target.value = ''
                if (file) file.text().then(onChange, complain)
              }}
            />
          </label>
        </div>
      )}
    </Field>
  )
}

function UploadForm({ onDone }: { onDone: (saved: Saved<CertificateView>) => void }) {
  const [draft, setDraft] = useState({ chain: '', key: '' })
  const save = useSend((input: typeof draft) => send<Saved<CertificateView>>('POST', 'certificates', input), TOUCHES)
  const problems = save.error instanceof ApiError ? save.error.fields : {}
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
      <PemField
        label="Zertifikat"
        accept=".pem,.crt,.cer"
        hint="Mit allen Zwischenzertifikaten, meistens fullchain.pem."
        error={problems.chain}
        value={draft.chain}
        onChange={(chain) => setDraft((before) => ({ ...before, chain }))}
      />
      <PemField
        label="Privater Schlüssel"
        accept=".pem,.key"
        hint="Bleibt auf diesem Server. Fairway zeigt ihn nie wieder an."
        error={problems.key}
        value={draft.key}
        onChange={(key) => setDraft((before) => ({ ...before, key }))}
      />
      <div className="flex justify-end">
        <Button type="submit" look="solid" busy={save.isPending}>
          Zertifikat hochladen
        </Button>
      </div>
    </form>
  )
}

function CertificateDetails({ certificate, onClose }: { certificate: CertificateView; onClose: () => void }) {
  const admin = useAdmin()
  const remove = useSend(() => send<Saved<null>>('DELETE', `certificates/${certificate.id}`), TOUCHES)
  const retry = useSend(() => send('POST', `certificates/${certificate.id}/retry`), TOUCHES)
  const { state, hosts } = certificate
  return (
    <>
      <h2 className="pt-8 text-xl font-medium tracking-[-0.015em] break-all">{certificate.domains[0]}</h2>
      <div className="pt-2 pb-6">
        <StatusMark {...state} />
        {state.detail && <p className="mt-1 max-w-prose text-sm text-soft">{state.detail}</p>}
      </div>
      <Section title="Angaben">
        <Facts
          items={[
            [
              certificate.domains.length > 1 ? 'Domains' : 'Domain',
              <ul key="domains" className="grid gap-1">
                {certificate.domains.map((domain) => (
                  <li key={domain} className="break-all">
                    {domain}
                  </li>
                ))}
              </ul>,
            ],
            ['Herkunft', ORIGIN[certificate.kind]],
            ...(certificate.issuer ? [['Aussteller', certificate.issuer] as [string, string]] : []),
            ...(certificate.startsAt ? [['Gültig ab', date(certificate.startsAt)] as [string, string]] : []),
            ...(certificate.expiresAt
              ? [['Gültig bis', `${date(certificate.expiresAt)}, ${distance(certificate.expiresAt)}`] as [string, string]]
              : []),
            ...(certificate.nextTry
              ? [
                  [
                    state.tone === 'ok' ? 'Erneuerung' : 'Nächster Versuch',
                    state.tone === 'ok' ? `ab ${date(certificate.nextTry)}` : moment(certificate.nextTry),
                  ] as [string, string],
                ]
              : []),
            ['Hosts', hosts.length > 0 ? hosts.join(', ') : 'Wird gerade nicht gebraucht'],
          ]}
        />
      </Section>
      {admin && (
        <div className="flex gap-2 border-t border-line pt-5">
          {certificate.kind === 'auto' && state.detail && (
            <Button
              busy={retry.isPending}
              onClick={() =>
                retry.mutate(undefined, {
                  onSuccess: () => notify('Neuer Versuch läuft', 'Das dauert meistens weniger als eine Minute.'),
                  onError: complain,
                })
              }
            >
              Jetzt versuchen
            </Button>
          )}
          {certificate.kind === 'own' && (
            <Confirm
              trigger={<Button look="danger">Löschen</Button>}
              title={`Zertifikat für ${certificate.domains[0]} löschen?`}
              text="Zertifikat und Schlüssel verschwinden von diesem Server. Das lässt sich nicht zurücknehmen."
              action="Löschen"
              onConfirm={() =>
                remove.mutateAsync().then(
                  ({ live }) => {
                    onClose()
                    announce('Zertifikat gelöscht', live)
                  },
                  (error: Error) => complain(error),
                )
              }
            />
          )}
        </div>
      )}
    </>
  )
}

export function CertificatesPage() {
  const [search, setFilters] = useFilters()
  const [uploading, setUploading] = useState(false)
  const admin = useAdmin()
  const certificates = useApi<CertificateView[]>('certificates', {}, { every: 5000 })
  const open = certificates.data?.find(({ id }) => String(id) === search.open)
  const close = () => setFilters({ open: '' })
  return (
    <Page
      title="Zertifikate"
      intro="Zertifikate von Let’s Encrypt holt Fairway von selbst, sobald ein Host sie braucht. Hier lädst du eigene hoch."
      actions={
        admin && (
          <Button look="solid" icon={<Upload size={14} />} onClick={() => setUploading(true)}>
            Zertifikat hochladen
          </Button>
        )
      }
    >
      <Loaded query={certificates}>
        {(rows) =>
          rows.length > 0 ? (
            <Table
              label="Zertifikate"
              rows={rows}
              columns={COLUMNS}
              id={(row) => String(row.id)}
              onOpen={(row) => setFilters({ open: String(row.id) })}
              active={search.open ?? null}
            />
          ) : (
            <Empty title="Noch keine Zertifikate">Leg einen Host mit HTTPS an, dann erscheint sein Zertifikat hier.</Empty>
          )
        }
      </Loaded>
      <Drawer open={Boolean(open)} onClose={close} title="Zertifikat">
        {open && <CertificateDetails certificate={open} onClose={close} />}
      </Drawer>
      <Dialog open={uploading} onClose={() => setUploading(false)} title="Zertifikat hochladen">
        <UploadForm
          onDone={({ live }) => {
            setUploading(false)
            announce('Zertifikat hochgeladen', live)
          }}
        />
      </Dialog>
    </Page>
  )
}
