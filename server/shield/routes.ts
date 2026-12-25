import { randomBytes } from 'node:crypto'
import type { Hono } from 'hono'
import type { PageKind, PageLook, PagesView, User } from '../../shared/types.ts'
import type { Control } from '../control.ts'
import { forPreview, PAGE_KINDS, pageHtml, pageList, statusOf } from '../proxy/pages.ts'
import { gone } from '../refusal.ts'
import { banInput, lookInput, shieldInput } from '../rules.ts'
import type { Store } from '../store.ts'
import type { Shield } from './watch.ts'

type Api = Hono<{ Variables: { user: User } }>

const PREVIEWS = 12
const PREVIEW_POLICY =
  "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:; frame-ancestors 'self'; sandbox allow-scripts"

export const PREVIEW_PATH = '/api/pages/preview/'

export function addShieldRoutes(api: Api, { store, control, shield }: { store: Store; control: Control; shield: Shield }) {
  api.get('/shield', (c) => c.json(shield.view()))
  api.put('/shield', async (c) => {
    const input = shieldInput.parse(await c.req.json())
    const { live } = await control.change(() => {
      const before = store.settings()
      store.saveSettings({ ...before, ...input })
      store.note(
        c.get('user').name,
        before.alarm === input.alarm ? 'Schutz geändert' : input.alarm ? 'Alarm eingeschaltet' : 'Alarm ausgeschaltet',
        'Schutz',
      )
    })
    return c.json({ item: input, live })
  })
  api.post('/shield/bans', async (c) => {
    const { network, minutes, detail } = banInput.parse(await c.req.json())
    const { live } = await control.change(() => {
      shield.ban(network, minutes, detail)
      store.note(c.get('user').name, 'Adresse gesperrt', network, detail)
    })
    return c.json({ item: shield.bans().find((ban) => ban.network === network), live }, 201)
  })
  api.delete('/shield/bans/:network', async (c) => {
    const network = decodeURIComponent(c.req.param('network'))
    await shield.forgive(network)
    const { live } = await control.change(() => {
      if (!shield.free(network)) throw gone('Diese Sperre')
      store.note(c.get('user').name, 'Sperre aufgehoben', network)
    })
    return c.json({ item: null, live })
  })

  const previews = new Map<string, PageLook>()
  api.get('/pages', (c) => c.json({ look: store.settings().look, pages: pageList() } satisfies PagesView))
  api.put('/pages', async (c) => {
    const look = lookInput.parse(await c.req.json())
    const { live } = await control.change(() => {
      store.saveSettings({ ...store.settings(), look })
      store.note(c.get('user').name, 'Fehlerseiten geändert', 'Fehlerseiten')
    })
    return c.json({ item: look, live })
  })
  api.post('/pages/preview', async (c) => {
    const look = lookInput.parse(await c.req.json())
    const id = randomBytes(9).toString('base64url')
    previews.set(id, look)
    for (const old of [...previews.keys()].slice(0, -PREVIEWS)) previews.delete(old)
    return c.json({ id })
  })
  api.get('/pages/preview/:id/:kind', (c) => {
    const kind = c.req.param('kind') as PageKind
    const look = c.req.param('id') === 'jetzt' ? store.settings().look : previews.get(c.req.param('id'))
    if (!look || !PAGE_KINDS.includes(kind)) throw gone('Diese Vorschau')
    return c.html(forPreview(pageHtml(kind, look), statusOf(kind)), 200, { 'content-security-policy': PREVIEW_POLICY })
  })
}
