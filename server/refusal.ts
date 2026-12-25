import type { ContentfulStatusCode } from 'hono/utils/http-status'

export class Refusal extends Error {
  readonly status: ContentfulStatusCode
  readonly fields: Record<string, string>

  constructor(status: ContentfulStatusCode, message: string, fields: Record<string, string> = {}) {
    super(message)
    this.status = status
    this.fields = fields
  }
}

export const field = (name: string, message: string) => new Refusal(400, message, { [name]: message })
export const gone = (what: string) => new Refusal(404, `${what} gibt es nicht mehr`)
