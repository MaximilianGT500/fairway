import { browserSupportsWebAuthn, startAuthentication, startRegistration, WebAuthnError } from '@simplewebauthn/browser'
import { send } from './api.ts'

type Asked<T> = { ticket: string; options: T }
type LoginOptions = Parameters<typeof startAuthentication>[0]['optionsJSON']
type NewOptions = Parameters<typeof startRegistration>[0]['optionsJSON']

const isAddress = (host: string) => /^[\d.]+$/.test(host) || host.startsWith('[')

export const passkeyProblem = (): string | null => {
  if (!window.isSecureContext) return 'Passkeys brauchen HTTPS. Öffne Fairway unter einer eigenen Domain oder über localhost.'
  if (isAddress(location.hostname))
    return 'Passkeys gehen nicht unter einer IP-Adresse. Öffne Fairway unter einer eigenen Domain oder über localhost.'
  if (!browserSupportsWebAuthn()) return 'Dieser Browser kennt keine Passkeys.'
  return null
}

const readable = (error: unknown): never => {
  const cause = error instanceof WebAuthnError && error.cause instanceof Error ? error.cause : error
  if (error instanceof WebAuthnError && error.code === 'ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED')
    throw new Error('Auf diesem Gerät gibt es schon einen Passkey für dich')
  if (cause instanceof Error && (cause.name === 'NotAllowedError' || cause.name === 'AbortError'))
    throw new Error('Abgebrochen oder zu lange gewartet')
  throw error
}

export async function passkeyTo<T>(path: string, quiet = false): Promise<T> {
  const { ticket, options } = await send<Asked<LoginOptions>>('POST', 'login/passkey/options')
  const response = await startAuthentication({ optionsJSON: options, useBrowserAutofill: quiet }).catch(readable)
  return send<T>('POST', path, { ticket, response })
}

export async function makePasskey(name: string) {
  const { ticket, options } = await send<Asked<NewOptions>>('POST', 'me/passkeys/options')
  const response = await startRegistration({ optionsJSON: options }).catch(readable)
  return send('POST', 'me/passkeys', { ticket, name, response })
}
