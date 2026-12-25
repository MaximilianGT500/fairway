import { Dialog } from '@base-ui/react/dialog'
import { Link, Outlet, useLocation } from '@tanstack/react-router'
import { LogOut, Menu, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { send, useSend, useSession } from '../lib/api.ts'
import { Button, Tip } from '../ui/controls.tsx'
import { cx } from '../ui/cx.ts'
import { Logo } from '../ui/marks.tsx'
import { complain } from '../ui/overlay.tsx'
import { NAV, pageFor } from './nav.ts'

export const NAME = 'Fairway'

const Brand = ({ className }: { className?: string }) => (
  <Link to="/" className={cx('flex w-fit items-center gap-2.5 text-lg font-medium tracking-[-0.02em]', className)}>
    <Logo />
    {NAME}
  </Link>
)

function NavList({ onPick }: { onPick?: () => void }) {
  const { pathname } = useLocation()
  const current = pageFor(pathname)
  return (
    <nav aria-label="Hauptnavigation" className="grid gap-4">
      {NAV.map((group) => (
        <ul key={group[0]!.to} className="grid">
          {group.map((page) => {
            const active = page === current
            return (
              <li key={page.to}>
                <Link
                  to={page.to}
                  onClick={onPick}
                  aria-current={active ? 'page' : undefined}
                  className={cx(
                    '-mx-2.5 flex h-8 items-center rounded-md px-2.5 text-sm max-lg:h-10 max-lg:text-base',
                    active ? 'bg-raise font-medium text-ink' : 'text-soft hover:text-ink',
                  )}
                >
                  {page.title}
                </Link>
              </li>
            )
          })}
        </ul>
      ))}
    </nav>
  )
}

function Person({ onPick }: { onPick?: () => void }) {
  const session = useSession().data
  const leave = useSend(() => send('POST', 'logout'), ['session'])
  if (!session?.user) return null
  return (
    <div className="mt-auto flex items-center gap-2 border-t border-line pt-4">
      <Link to="/konto" onClick={onPick} className="-mx-2.5 mr-auto min-w-0 flex-1 rounded-md px-2.5 py-1.5 hover:bg-raise">
        <div className="truncate text-sm">
          <span className="sr-only">Konto von </span>
          {session.user.name}
        </div>
        <div className="truncate text-xs text-faint">{session.demo ? 'Nur Beispieldaten' : session.user.email}</div>
      </Link>
      <Tip text="Abmelden">
        <Button
          look="quiet"
          aria-label="Abmelden"
          busy={leave.isPending}
          icon={<LogOut size={15} />}
          onClick={() => leave.mutate(undefined, { onError: complain })}
        />
      </Tip>
    </div>
  )
}

export function Shell() {
  const { pathname } = useLocation()
  const [menu, setMenu] = useState(false)
  const title = pageFor(pathname)?.title

  useEffect(() => {
    document.title = title ? `${title} – ${NAME}` : NAME
  }, [title])

  return (
    <div className="lg:grid lg:grid-cols-[232px_minmax(0,1fr)]">
      <a
        href="#inhalt"
        className="sr-only z-50 rounded-md bg-white px-3 py-2 text-black focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        Zum Inhalt springen
      </a>
      <aside className="sticky top-0 hidden h-dvh flex-col overflow-y-auto border-r border-line px-6 pt-7 pb-5 lg:flex">
        <Brand className="mb-6" />
        <NavList />
        <Person />
      </aside>
      <header className="sticky top-0 z-30 flex h-14 items-center border-b border-line bg-black px-4 lg:hidden">
        <Brand className="mr-auto" />
        <Button look="quiet" aria-label="Menü öffnen" onClick={() => setMenu(true)} icon={<Menu size={18} />} className="size-10" />
      </header>
      <Dialog.Root open={menu} onOpenChange={setMenu}>
        <Dialog.Portal>
          <Dialog.Popup className="fixed inset-0 z-40 flex flex-col bg-black outline-hidden lg:hidden">
            <div className="flex h-14 shrink-0 items-center border-b border-line px-4">
              <Dialog.Title className="mr-auto text-lg font-medium">Menü</Dialog.Title>
              <Dialog.Close render={<Button look="quiet" aria-label="Menü schließen" icon={<X size={18} />} className="size-10" />} />
            </div>
            <div className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto px-6 py-5">
              <NavList onPick={() => setMenu(false)} />
              <Person onPick={() => setMenu(false)} />
            </div>
          </Dialog.Popup>
        </Dialog.Portal>
      </Dialog.Root>
      <main id="inhalt" className="min-w-0 px-4 pb-20 sm:px-6 lg:px-10">
        <div className="mx-auto max-w-[1480px]">
          <Outlet />
        </div>
      </main>
    </div>
  )
}
