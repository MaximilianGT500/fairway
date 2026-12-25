import { useState } from 'react'
import { READY, type ReadyTemplate } from '@shared/templates.ts'
import type { HostTemplate } from '@shared/types.ts'
import { send, useApi, useSend } from '../lib/api.ts'
import { date } from '../lib/format.ts'
import { Button, SearchField } from '../ui/controls.tsx'
import { Drawer, complain, Confirm, notify } from '../ui/overlay.tsx'

const GROUPS = [...new Set(READY.map(({ group }) => group))]

const Entry = ({ name, about, more, onPick }: { name: string; about: string; more: string; onPick: () => void }) => (
  <button
    type="button"
    onClick={onPick}
    className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 rounded-md px-3 py-2.5 text-left hover:bg-sheet"
  >
    <span className="min-w-0">
      <span className="block text-sm font-medium break-words">{name}</span>
      <span className="block text-sm text-soft">{about}</span>
    </span>
    <span className="font-mono text-xs text-faint">{more}</span>
  </button>
)

export function TemplatePicker({
  open,
  onClose,
  onReady,
  onOwn,
}: {
  open: boolean
  onClose: () => void
  onReady: (template: ReadyTemplate) => void
  onOwn: (template: HostTemplate) => void
}) {
  const [wanted, setWanted] = useState('')
  const own = useApi<HostTemplate[]>('templates', {}, { enabled: open })
  const remove = useSend((id: number) => send('DELETE', `templates/${id}`), ['templates'])
  const fits = (...texts: string[]) => texts.join(' ').toLowerCase().includes(wanted.trim().toLowerCase())
  const mine = (own.data ?? []).filter(({ name }) => fits(name))
  const ready = READY.filter(({ name, about }) => fits(name, about))
  return (
    <Drawer open={open} onClose={onClose} title="Vorlage wählen">
      <div className="pt-6 pb-4">
        <SearchField value={wanted} onChange={setWanted} placeholder="Name der App" className="w-full sm:w-72" />
      </div>
      {mine.length > 0 && (
        <section className="border-t border-line py-5">
          <h2 className="mb-2 text-base font-medium">Eigene</h2>
          <ul className="-mx-3">
            {mine.map((template) => (
              <li key={template.id} className="flex items-center gap-1">
                <div className="min-w-0 flex-1">
                  <Entry
                    name={template.name}
                    about={`Angelegt ${date(template.createdAt)}`}
                    more={template.data.target ? `${template.data.target.host}:${template.data.target.port}` : ''}
                    onPick={() => onOwn(template)}
                  />
                </div>
                <Confirm
                  trigger={
                    <Button look="quiet" className="hover:text-fail">
                      Löschen
                    </Button>
                  }
                  title={`Vorlage ${template.name} löschen?`}
                  text="Hosts, die du damit angelegt hast, bleiben, wie sie sind."
                  action="Löschen"
                  onConfirm={() =>
                    remove.mutateAsync(template.id).then(
                      () => notify('Vorlage gelöscht', template.name),
                      (error: Error) => complain(error),
                    )
                  }
                />
              </li>
            ))}
          </ul>
        </section>
      )}
      {GROUPS.map((group) => {
        const entries = ready.filter((template) => template.group === group)
        if (entries.length === 0) return null
        return (
          <section key={group} className="border-t border-line py-5">
            <h2 className="mb-2 text-base font-medium">{group}</h2>
            <ul className="-mx-3 grid sm:grid-cols-2">
              {entries.map((template) => (
                <li key={template.key}>
                  <Entry
                    name={template.name}
                    about={template.about}
                    more={template.port === null ? '' : String(template.port)}
                    onPick={() => onReady(template)}
                  />
                </li>
              ))}
            </ul>
          </section>
        )
      })}
      {mine.length + ready.length === 0 && (
        <p className="border-t border-line py-6 text-soft">
          Dazu gibt es keine Vorlage. Leg den Host von Hand an und speichere ihn danach als eigene.
        </p>
      )}
    </Drawer>
  )
}
