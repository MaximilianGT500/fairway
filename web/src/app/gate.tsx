import { browserSupportsWebAuthnAutofill, WebAuthnAbortService } from '@simplewebauthn/browser'
import { useQueryClient } from '@tanstack/react-query'
import { KeyRound } from 'lucide-react'
import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { DEMO_LOGIN } from '@shared/demo.ts'
import { LOGIN_HINTS, type LoginHint, type Session } from '@shared/types.ts'
import { ApiError, send, useSend, useSession } from '../lib/api.ts'
import { passkeyProblem, passkeyTo } from '../lib/passkey.ts'
import { Button, Field, Input, SecretInput } from '../ui/controls.tsx'
import { Loading, Problem } from '../ui/layout.tsx'
import { Logo } from '../ui/marks.tsx'
import { NAME } from './shell.tsx'

function Front({ title, intro, children }: { title: string; intro?: ReactNode; children: ReactNode }) {
  useEffect(() => {
    document.title = `${title} – ${NAME}`
  }, [title])
  return (
    <main className="mx-auto grid min-h-dvh max-w-sm content-center px-5 py-16">
      <div className="mb-10 flex items-center gap-2.5 text-lg font-medium tracking-[-0.02em]">
        <Logo />
        {NAME}
      </div>
      <h1 className="text-xl font-medium tracking-[-0.015em]">{title}</h1>
      {intro && <p className="mt-2 text-soft">{intro}</p>}
      <div className="mt-8">{children}</div>
    </main>
  )
}

const problemsOf = (error: Error | null) => (error instanceof ApiError ? error.fields : {})

const Alarm = ({ error }: { error: Error | null }) =>
  error && Object.keys(problemsOf(error)).length === 0 ? (
    <p role="alert" className="text-sm text-fail">
      {error.message}
    </p>
  ) : null

const HOW = 'flex items-center gap-3 text-xs text-faint before:h-px before:flex-1 before:bg-line after:h-px after:flex-1 after:bg-line'

const FRESH = 4 * 60 * 1000

function useOfferedPasskey(able: boolean): Error | null {
  const [round, setRound] = useState(0)
  const [problem, setProblem] = useState<Error | null>(null)
  const client = useQueryClient()
  useEffect(() => {
    if (!able) return
    let here = true
    const again = setTimeout(() => setRound((before) => before + 1), FRESH)
    void browserSupportsWebAuthnAutofill()
      .then((supported) => (supported && here ? passkeyTo<Session>('login/passkey', true) : null))
      .then((session) => session && client.invalidateQueries({ queryKey: ['session'] }))
      .catch((error: unknown) => {
        if (!here || !(error instanceof ApiError) || ![401, 429].includes(error.status)) return
        setProblem(error)
        setRound((before) => before + 1)
      })
    return () => {
      here = false
      clearTimeout(again)
    }
  }, [able, client, round])
  useEffect(() => () => WebAuthnAbortService.cancelCeremony(), [])
  return problem
}

const readHint = () => {
  const hint = new URLSearchParams(location.search).get('anmeldung') as LoginHint | null
  return hint && hint in LOGIN_HINTS ? LOGIN_HINTS[hint] : null
}

function Login({ session: { demo, ways } }: { session: Session }) {
  const [draft, setDraft] = useState(demo ? DEMO_LOGIN : { email: '', password: '' })
  const [hint] = useState(readHint)
  const enter = useSend((input: typeof draft) => send<Session>('POST', 'login', input), ['session'])
  const passkey = useSend(() => passkeyTo<Session>('login/passkey'), ['session'])
  const away = useSend((id: number) => send<{ url: string }>('POST', `login/ueber/${id}`), [])
  const able = !demo && passkeyProblem() === null
  const offered = useOfferedPasskey(able && !passkey.isPending)

  useEffect(() => {
    if (hint) history.replaceState(history.state, '', location.pathname)
  }, [hint])

  const submit = (event: FormEvent) => {
    event.preventDefault()
    enter.mutate(draft)
  }
  return (
    <Front title="Anmelden" intro={demo && 'Das ist eine Demo mit erfundenen Daten. Der Zugang ist schon eingetragen.'}>
      {hint && (
        <p role="alert" className="mb-6 text-sm text-fail">
          {hint}
        </p>
      )}
      <form onSubmit={submit} noValidate className="grid gap-5">
        <Field label="E-Mail">
          {(id) => (
            <Input
              id={id}
              type="email"
              autoComplete="username webauthn"
              autoFocus
              value={draft.email}
              onChange={(event) => setDraft({ ...draft, email: event.target.value })}
            />
          )}
        </Field>
        <Field label="Passwort">
          {(id) => (
            <SecretInput
              id={id}
              autoComplete="current-password"
              value={draft.password}
              onChange={(event) => setDraft({ ...draft, password: event.target.value })}
            />
          )}
        </Field>
        <Alarm error={enter.error} />
        <Button type="submit" look="solid" busy={enter.isPending} className="h-9">
          Anmelden
        </Button>
      </form>
      {(able || (ways.length > 0 && !demo)) && (
        <div className="mt-6 grid gap-3">
          <div className={HOW}>oder</div>
          {able && (
            <Button className="h-9" icon={<KeyRound size={15} />} busy={passkey.isPending} onClick={() => passkey.mutate()}>
              Mit Passkey
            </Button>
          )}
          {!demo &&
            ways.map((way) => (
              <Button
                key={way.id}
                className="h-9"
                busy={away.isPending && away.variables === way.id}
                onClick={() => away.mutate(way.id, { onSuccess: ({ url }) => location.assign(url) })}
              >
                Mit {way.name}
              </Button>
            ))}
          <Alarm error={passkey.error ?? away.error ?? (passkey.isPending ? null : offered)} />
        </div>
      )}
    </Front>
  )
}

function CodeStep() {
  const [code, setCode] = useState('')
  const enter = useSend((input: string) => send<Session>('POST', 'login/code', { code: input }), ['session'])
  const back = useSend(() => send('POST', 'login/back'), ['session'])
  const problem = problemsOf(enter.error).code
  const submit = (event: FormEvent) => {
    event.preventDefault()
    enter.mutate(code)
  }
  return (
    <Front title="Noch ein Code" intro="Gib die sechs Ziffern aus deiner App ein. Ein Ersatzcode geht auch.">
      <form onSubmit={submit} noValidate className="grid gap-5">
        <Field label="Code" error={problem}>
          {(id) => (
            <Input
              id={id}
              autoFocus
              autoComplete="one-time-code"
              autoCapitalize="none"
              className="font-mono"
              value={code}
              aria-invalid={Boolean(problem)}
              onChange={(event) => setCode(event.target.value)}
            />
          )}
        </Field>
        <Alarm error={enter.error} />
        <Button type="submit" look="solid" busy={enter.isPending} className="h-9">
          Weiter
        </Button>
        <Button look="quiet" className="h-9" onClick={() => back.mutate()}>
          Zurück
        </Button>
      </form>
    </Front>
  )
}

function Setup() {
  const [draft, setDraft] = useState({ code: '', name: '', email: '', password: '' })
  const begin = useSend((input: typeof draft) => send<Session>('POST', 'setup', input), ['session'])
  const problems = problemsOf(begin.error)
  const change = (patch: Partial<typeof draft>) => setDraft((before) => ({ ...before, ...patch }))
  const submit = (event: FormEvent) => {
    event.preventDefault()
    begin.mutate(draft)
  }
  return (
    <Front title="Fairway einrichten" intro="Leg den ersten Zugang an. Danach richtest du deinen ersten Host ein.">
      <form onSubmit={submit} noValidate className="grid gap-5">
        <Field
          label="Code"
          error={problems.code}
          hint={
            <>
              Ihn zeigt <code className="font-mono text-soft">sudo fairway code</code>, er steht auch im Protokoll.
            </>
          }
        >
          {(id) => (
            <Input
              id={id}
              autoFocus
              autoCapitalize="characters"
              className="font-mono"
              value={draft.code}
              aria-invalid={Boolean(problems.code)}
              onChange={(event) => change({ code: event.target.value })}
            />
          )}
        </Field>
        <Field label="Name" error={problems.name}>
          {(id) => (
            <Input
              id={id}
              autoComplete="name"
              value={draft.name}
              aria-invalid={Boolean(problems.name)}
              onChange={(event) => change({ name: event.target.value })}
            />
          )}
        </Field>
        <Field
          label="E-Mail"
          error={problems.email}
          hint="Damit meldest du dich an. Let’s Encrypt schreibt dir hierhin, wenn es ein Problem gibt."
        >
          {(id) => (
            <Input
              id={id}
              type="email"
              autoComplete="username"
              value={draft.email}
              aria-invalid={Boolean(problems.email)}
              onChange={(event) => change({ email: event.target.value })}
            />
          )}
        </Field>
        <Field label="Passwort" error={problems.password} hint="Mindestens 10 Zeichen.">
          {(id) => (
            <SecretInput
              id={id}
              value={draft.password}
              aria-invalid={Boolean(problems.password)}
              onChange={(event) => change({ password: event.target.value })}
            />
          )}
        </Field>
        <Alarm error={begin.error} />
        <Button type="submit" look="solid" busy={begin.isPending} className="h-9">
          Zugang anlegen
        </Button>
      </form>
    </Front>
  )
}

export function Gate({ children }: { children: ReactNode }) {
  const session = useSession()
  if (session.data?.setup) return <Setup />
  if (session.data?.code) return <CodeStep />
  if (session.data) return session.data.user ? children : <Login session={session.data} />
  return (
    <main className="mx-auto grid min-h-dvh max-w-sm content-center px-5">
      {session.error ? <Problem error={session.error} retry={() => void session.refetch()} /> : <Loading />}
    </main>
  )
}
