import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { DEMO_LOGIN } from '@shared/demo.ts'
import type { Session } from '@shared/types.ts'
import { ApiError, send, useSend, useSession } from '../lib/api.ts'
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

function Login({ demo }: { demo: boolean }) {
  const [draft, setDraft] = useState(demo ? DEMO_LOGIN : { email: '', password: '' })
  const enter = useSend((input: typeof draft) => send<Session>('POST', 'login', input), ['session'])
  const submit = (event: FormEvent) => {
    event.preventDefault()
    enter.mutate(draft)
  }
  return (
    <Front title="Anmelden" intro={demo && 'Das ist eine Demo mit erfundenen Daten. Der Zugang ist schon eingetragen.'}>
      <form onSubmit={submit} noValidate className="grid gap-5">
        <Field label="E-Mail">
          {(id) => (
            <Input
              id={id}
              type="email"
              autoComplete="username"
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
  if (session.data) return session.data.user ? children : <Login demo={session.data.demo} />
  return (
    <main className="mx-auto grid min-h-dvh max-w-sm content-center px-5">
      {session.error ? <Problem error={session.error} retry={() => void session.refetch()} /> : <Loading />}
    </main>
  )
}
