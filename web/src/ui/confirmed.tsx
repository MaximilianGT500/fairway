import { useRef, useState, type FormEvent, type ReactNode } from 'react'
import { ApiError, send } from '../lib/api.ts'
import { passkeyProblem, passkeyTo } from '../lib/passkey.ts'
import { Button, Field, SecretInput } from './controls.tsx'
import { complain, Dialog } from './overlay.tsx'

const asks = (error: unknown) => error instanceof ApiError && error.fields.confirm !== undefined

export function useConfirmed(): { sure: <T>(work: () => Promise<T>) => Promise<T | null>; dialog: ReactNode } {
  const [open, setOpen] = useState(false)
  const [password, setPassword] = useState('')
  const [problem, setProblem] = useState('')
  const [busy, setBusy] = useState(false)
  const answer = useRef<(sure: boolean) => void>(() => undefined)

  const finish = (sure: boolean) => {
    setOpen(false)
    setPassword('')
    setProblem('')
    answer.current(sure)
  }
  const prove = async (work: () => Promise<unknown>) => {
    setBusy(true)
    try {
      await work()
      finish(true)
    } catch (error) {
      setProblem((error as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const submit = (event: FormEvent) => {
    event.preventDefault()
    event.stopPropagation()
    void prove(() => send('POST', 'me/confirm', { password }))
  }

  return {
    async sure(work) {
      try {
        return await work()
      } catch (error) {
        if (!asks(error)) {
          complain(error as Error)
          return null
        }
      }
      const proven = await new Promise<boolean>((resolve) => {
        answer.current = resolve
        setOpen(true)
      })
      if (!proven) return null
      return work().catch((error: Error) => {
        complain(error)
        return null
      })
    },
    dialog: (
      <Dialog open={open} onClose={() => finish(false)} title="Bist du es wirklich?">
        <form onSubmit={submit} noValidate className="grid gap-5">
          <p className="text-soft">
            Du hast dich vor mehr als 15 Minuten angemeldet. Bestätige es kurz, bevor sich an deiner Anmeldung etwas ändert.
          </p>
          <Field label="Passwort" error={problem}>
            {(id) => (
              <SecretInput
                id={id}
                autoFocus
                autoComplete="current-password"
                value={password}
                aria-invalid={Boolean(problem)}
                onChange={(event) => setPassword(event.target.value)}
              />
            )}
          </Field>
          <div className="flex flex-wrap justify-end gap-2">
            {passkeyProblem() === null && (
              <Button disabled={busy} onClick={() => void prove(() => passkeyTo('me/confirm/passkey'))}>
                Mit Passkey
              </Button>
            )}
            <Button type="submit" look="solid" busy={busy}>
              Bestätigen
            </Button>
          </div>
        </form>
      </Dialog>
    ),
  }
}
