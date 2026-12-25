import { Download, KeyRound, Plus } from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'
import { encode } from 'uqr'
import { LOGIN_HINTS, type Account, type Device, type LoginHint, type Session } from '@shared/types.ts'
import { ApiError, send, useApi, useSend, useSession } from '../lib/api.ts'
import { date, distance, plural } from '../lib/format.ts'
import { makePasskey, passkeyProblem } from '../lib/passkey.ts'
import { useConfirmed } from '../ui/confirmed.tsx'
import { Button, CopyButton, Field, Input } from '../ui/controls.tsx'
import { Columns, Loaded, Page, Section } from '../ui/layout.tsx'
import { StatusMark } from '../ui/marks.tsx'
import { complain, Confirm, Dialog, notify } from '../ui/overlay.tsx'
import { PasswordForm } from './settings.tsx'

const TOUCHES = ['me', 'session', 'users']

function QrCode({ text }: { text: string }) {
  const { data, size } = encode(text, { border: 3 })
  const path = data.flatMap((row, y) => row.flatMap((dark, x) => (dark ? [`M${x} ${y}h1v1h-1z`] : []))).join('')
  return (
    <svg
      viewBox={`0 0 ${size} ${size}`}
      role="img"
      aria-label="QR-Code für deine App"
      className="w-52 max-w-full rounded-md bg-white"
      shapeRendering="crispEdges"
    >
      <path d={path} fill="#000" />
    </svg>
  )
}

function Codes({ codes, onDone }: { codes: string[]; onDone: () => void }) {
  const text = codes.join('\n')
  return (
    <div className="grid gap-5">
      <p className="text-soft">
        Mit jedem dieser Codes kommst du einmal hinein, wenn dein Handy weg ist. Bewahr sie getrennt davon auf, Fairway zeigt sie nicht noch
        einmal.
      </p>
      <ul className="grid grid-cols-2 gap-x-8 gap-y-1.5 rounded-md border border-line p-4 font-mono text-sm">
        {codes.map((code) => (
          <li key={code}>{code}</li>
        ))}
      </ul>
      <div className="flex flex-wrap items-center justify-end gap-2">
        <CopyButton text={text} label="Alle kopieren" />
        <a
          href={`data:text/plain;charset=utf-8,${encodeURIComponent(`Ersatzcodes für Fairway\n${location.host}\n\n${text}\n`)}`}
          download="fairway-ersatzcodes.txt"
          className="inline-flex h-8 items-center gap-2 rounded-md border border-edge px-3 text-sm font-medium hover:border-faint hover:bg-raise"
        >
          <Download size={14} />
          Als Datei
        </a>
        <Button look="solid" onClick={onDone}>
          Ich habe sie gesichert
        </Button>
      </div>
    </div>
  )
}

function SecondForm({ plan, onCodes }: { plan: { secret: string; address: string }; onCodes: (codes: string[]) => void }) {
  const [code, setCode] = useState('')
  const save = useSend((input: string) => send<{ codes: string[] }>('POST', 'me/second', { code: input }), TOUCHES)
  const problem = save.error instanceof ApiError ? (save.error.fields.code ?? save.error.message) : save.error?.message
  const submit = (event: FormEvent) => {
    event.preventDefault()
    save.mutate(code, { onSuccess: ({ codes }) => onCodes(codes) })
  }
  return (
    <form onSubmit={submit} noValidate className="grid gap-5">
      <p className="text-soft">
        Lies den Code mit einer App wie Aegis, 2FAS oder deinem Passwortmanager ein. Sie zeigt dir dann alle 30 Sekunden sechs Ziffern.
      </p>
      <QrCode text={plan.address} />
      <div className="flex items-center gap-2">
        <code className="font-mono text-xs break-all text-soft">{plan.secret.match(/.{1,4}/g)?.join(' ')}</code>
        <CopyButton text={plan.secret} label="Schlüssel kopieren" />
      </div>
      <Field label="Sechs Ziffern aus der App" error={problem}>
        {(id) => (
          <Input
            id={id}
            autoFocus
            inputMode="numeric"
            autoComplete="one-time-code"
            className="num w-40"
            value={code}
            aria-invalid={Boolean(problem)}
            onChange={(event) => setCode(event.target.value)}
          />
        )}
      </Field>
      <div className="flex justify-end">
        <Button type="submit" look="solid" busy={save.isPending}>
          Einschalten
        </Button>
      </div>
    </form>
  )
}

const BROWSERS: [mark: RegExp, name: string][] = [
  [/Edg\//, 'Edge'],
  [/OPR\//, 'Opera'],
  [/Firefox\//, 'Firefox'],
  [/Chrome\//, 'Chrome'],
  [/Safari\//, 'Safari'],
]
const SYSTEMS: [mark: RegExp, name: string][] = [
  [/iPhone/, 'iPhone'],
  [/iPad/, 'iPad'],
  [/Android/, 'Android'],
  [/Windows/, 'Windows'],
  [/Mac OS X/, 'macOS'],
  [/Linux/, 'Linux'],
]
const nameOf = (list: typeof BROWSERS, agent: string) => list.find(([mark]) => mark.test(agent))?.[1]
const describe = ({ agent }: Device) => {
  const browser = nameOf(BROWSERS, agent)
  const system = nameOf(SYSTEMS, agent)
  return browser && system ? `${browser} auf ${system}` : (browser ?? system ?? 'Unbekanntes Gerät')
}

const Line = ({ title, detail, children }: { title: React.ReactNode; detail?: React.ReactNode; children?: React.ReactNode }) => (
  <li className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-line py-2.5 last:border-0">
    <div className="mr-auto min-w-0">
      <div className="text-sm font-medium break-words">{title}</div>
      {detail && <div className="text-xs text-faint">{detail}</div>}
    </div>
    {children}
  </li>
)

function Board({ account }: { account: Account }) {
  const session = useSession().data
  const { sure, dialog } = useConfirmed()
  const [open, setOpen] = useState<'passkey' | 'password' | null>(null)
  const [name, setName] = useState('')
  const [plan, setPlan] = useState<{ secret: string; address: string } | null>(null)
  const [codes, setCodes] = useState<string[] | null>(null)
  const ways = useApi<Session['ways']>('me/ways')
  const add = useSend((title: string) => sure(() => makePasskey(title)), TOUCHES)
  const drop = useSend((path: string) => send('DELETE', path), TOUCHES)
  const problem = passkeyProblem()
  const remove = (path: string, title: string, detail?: string) =>
    drop.mutateAsync(path).then(
      () => notify(title, detail),
      (error: Error) => complain(error),
    )

  const begin = async () => {
    const next = await sure(() => send<{ secret: string; address: string }>('POST', 'me/second/plan'))
    if (next) setPlan(next)
  }
  const renew = async () => {
    const next = await sure(() => send<{ codes: string[] }>('POST', 'me/second/codes'))
    if (next) setCodes(next.codes)
  }
  const link = async (id: number) => {
    const next = await sure(() => send<{ url: string }>('POST', `me/identities/${id}`))
    if (next) location.assign(next.url)
  }
  const free = (ways.data ?? []).filter(({ id }) => !account.identities.some(({ providerId }) => providerId === id))
  const others = account.devices.filter(({ current }) => !current)

  return (
    <>
      <Columns>
        <div>
          <Section
            title="Passkeys"
            actions={
              problem === null && (
                <Button icon={<Plus size={14} />} onClick={() => setOpen('passkey')}>
                  Passkey anlegen
                </Button>
              )
            }
          >
            {account.passkeys.length > 0 && (
              <ul className="mb-3">
                {account.passkeys.map((passkey) => (
                  <Line
                    key={passkey.id}
                    title={passkey.name}
                    detail={`Seit ${date(passkey.createdAt)}, ${passkey.usedAt ? `zuletzt benutzt ${distance(passkey.usedAt)}` : 'noch nicht benutzt'}`}
                  >
                    <Confirm
                      trigger={
                        <Button look="quiet" className="hover:text-fail">
                          Löschen
                        </Button>
                      }
                      title={`${passkey.name} löschen?`}
                      text="Mit diesem Passkey kommst du danach nicht mehr hinein. Lösch ihn auch in deinem Gerät oder Passwortmanager."
                      action="Löschen"
                      onConfirm={() => remove(`me/passkeys/${encodeURIComponent(passkey.id)}`, 'Passkey gelöscht', passkey.name)}
                    />
                  </Line>
                ))}
              </ul>
            )}
            <p className="max-w-prose text-soft">
              {problem ??
                'Damit meldest du dich mit Fingerabdruck, Gesicht oder PIN an, ohne Passwort und ohne Code. Gefälschte Seiten bekommen damit nichts.'}
            </p>
          </Section>
          <Section
            title="Zweiter Faktor"
            actions={
              account.second ? (
                <>
                  <Button onClick={() => void renew()}>Neue Ersatzcodes</Button>
                  <Confirm
                    trigger={<Button look="danger">Ausschalten</Button>}
                    title="Zweiten Faktor ausschalten?"
                    text="Danach reicht dein Passwort allein zum Anmelden. Die Ersatzcodes gelten nicht mehr."
                    action="Ausschalten"
                    onConfirm={async () => {
                      if (await sure(() => drop.mutateAsync('me/second'))) notify('Zweiter Faktor ausgeschaltet')
                    }}
                  />
                </>
              ) : (
                <Button onClick={() => void begin()}>Einschalten</Button>
              )
            }
          >
            <StatusMark tone={account.second ? 'ok' : 'off'} title={account.second ? 'An' : 'Aus'} />
            <p className="mt-2 max-w-prose text-soft">
              {account.second
                ? `Nach dem Passwort fragt Fairway nach einem Code aus deiner App. Du hast noch ${plural(account.codes, 'Ersatzcode', 'Ersatzcodes')}.`
                : 'Nach dem Passwort fragt Fairway dann noch nach einem Code aus einer App. Wer nur dein Passwort kennt, kommt nicht hinein.'}
            </p>
          </Section>
        </div>
        <div>
          <Section title="Passwort" actions={<Button onClick={() => setOpen('password')}>Passwort ändern</Button>}>
            <p className="max-w-prose text-soft">
              Es gilt auch dann weiter, wenn du dich sonst mit einem Passkey oder über einen Anbieter anmeldest.
            </p>
          </Section>
          {(account.identities.length > 0 || free.length > 0) && (
            <Section title="Verbundene Anmeldungen">
              <ul>
                {account.identities.map((identity) => (
                  <Line key={identity.providerId} title={identity.name} detail={`${identity.label}, seit ${date(identity.createdAt)}`}>
                    <Button
                      look="quiet"
                      className="hover:text-fail"
                      onClick={() => void remove(`me/identities/${identity.providerId}`, 'Verbindung getrennt', identity.name)}
                    >
                      Trennen
                    </Button>
                  </Line>
                ))}
                {free.map((way) => (
                  <Line key={way.id} title={way.name} detail="Nicht verbunden">
                    <Button onClick={() => void link(way.id)}>Verbinden</Button>
                  </Line>
                ))}
              </ul>
            </Section>
          )}
          <Section
            title="Angemeldete Geräte"
            actions={
              others.length > 0 && (
                <Button onClick={() => void remove('me/devices', 'Alle anderen Geräte sind abgemeldet')}>Andere abmelden</Button>
              )
            }
          >
            <ul>
              {account.devices.map((device) => (
                <Line
                  key={device.id}
                  title={describe(device)}
                  detail={[device.way, device.address, device.current ? 'dieses Gerät' : `zuletzt da ${distance(device.seenAt)}`]
                    .filter(Boolean)
                    .join(', ')}
                >
                  {!device.current && (
                    <Button look="quiet" onClick={() => void remove(`me/devices/${device.id}`, 'Gerät abgemeldet', describe(device))}>
                      Abmelden
                    </Button>
                  )}
                </Line>
              ))}
            </ul>
          </Section>
        </div>
      </Columns>
      <Dialog open={open === 'passkey'} onClose={() => setOpen(null)} title="Passkey anlegen">
        <form
          className="grid gap-5"
          onSubmit={(event) => {
            event.preventDefault()
            add.mutate(name, {
              onSuccess: (saved) => {
                if (!saved) return
                setOpen(null)
                setName('')
                notify('Passkey angelegt', 'Beim nächsten Mal kommst du damit direkt hinein.')
              },
            })
          }}
        >
          <Field label="Name" hint="Optional, damit du ihn später wiedererkennst.">
            {(id) => <Input id={id} autoFocus placeholder="Mein Laptop" value={name} onChange={(event) => setName(event.target.value)} />}
          </Field>
          <div className="flex justify-end">
            <Button type="submit" look="solid" busy={add.isPending} icon={<KeyRound size={14} />}>
              Weiter
            </Button>
          </div>
        </form>
      </Dialog>
      <Dialog open={open === 'password'} onClose={() => setOpen(null)} title="Passwort ändern">
        <PasswordForm
          onDone={() => {
            setOpen(null)
            notify('Passwort geändert')
          }}
        />
      </Dialog>
      <Dialog open={plan !== null} onClose={() => setPlan(null)} title="Zweiten Faktor einschalten">
        {plan && (
          <SecondForm
            plan={plan}
            onCodes={(fresh) => {
              setPlan(null)
              setCodes(fresh)
            }}
          />
        )}
      </Dialog>
      <Dialog open={codes !== null} onClose={() => setCodes(null)} title="Deine Ersatzcodes">
        {codes && <Codes codes={codes} onDone={() => setCodes(null)} />}
      </Dialog>
      {dialog}
      {session?.demo && (
        <p className="border-t border-line pt-5 text-sm text-faint">In der Demo lässt sich an der Anmeldung nichts ändern.</p>
      )}
    </>
  )
}

export function AccountPage() {
  const account = useApi<Account>('me')
  useEffect(() => {
    const hint = new URLSearchParams(location.search).get('anmeldung') as LoginHint | null
    if (!hint || !(hint in LOGIN_HINTS)) return
    history.replaceState(history.state, '', location.pathname)
    notify(LOGIN_HINTS[hint], undefined, hint === 'verbunden' ? {} : { tone: 'fail' })
  }, [])
  return (
    <Page title="Konto" intro="Wie du dich bei Fairway anmeldest.">
      <Loaded query={account}>{(data) => <Board account={data} />}</Loaded>
    </Page>
  )
}
