export const LETS_ENCRYPT = 'https://acme-v02.api.letsencrypt.org/directory'
export const LETS_ENCRYPT_STAGING = 'https://acme-staging-v02.api.letsencrypt.org/directory'

export class AcmeError extends Error {
  readonly kind: string
  readonly retryAfter: number | null

  constructor(message: string, kind = 'unknown', retryAfter: number | null = null) {
    super(message)
    this.kind = kind
    this.retryAfter = retryAfter
  }
}

export const orderCertificate = () => Promise.reject(new AcmeError('In der Demo gibt es keine echten Zertifikate'))
