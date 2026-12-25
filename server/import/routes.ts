import { bodyLimit } from 'hono/body-limit'
import type { Hono } from 'hono'
import { z } from 'zod'
import type { User } from '../../shared/types.ts'
import { addressInput, readAddress } from './address.ts'
import { readUpload } from './archive.ts'
import { readDatabase } from './database.ts'
import { ImportError } from './found.ts'
import type { Imports } from './index.ts'

type Api = Hono<{ Variables: { user: User } }>

export const UPLOAD_PATH = '/api/import/file'
const BIGGEST_UPLOAD = 2 * 1024 * 1024 * 1024

const takeInput = z.object({ skip: z.array(z.string().max(80)).max(20_000).default([]) })

export function addImportRoutes(api: Api, imports: Imports) {
  api.post('/import/file', async (c) => {
    if (Number(c.req.header('content-length') ?? 0) > BIGGEST_UPLOAD) throw new ImportError('Die Datei ist größer als 2 GB')
    const body = c.req.raw.body
    if (!body) throw new ImportError('Die Datei ist leer')
    const { database, pems } = await readUpload(body)
    return c.json(await imports.look(readDatabase(database, pems)))
  })
  api.post('/import/address', bodyLimit({ maxSize: 16 * 1024 }), async (c) => {
    const found = await readAddress(addressInput.parse(await c.req.json()))
    return c.json(found === 'code' ? { code: true } : await imports.look(found))
  })
  api.post('/import/:id', async (c) => {
    const { skip } = takeInput.parse(await c.req.json())
    return c.json(await imports.take(c.req.param('id'), skip, c.get('user').name), 201)
  })
}
