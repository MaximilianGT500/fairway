import { X } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import type { PageInfo, PageKind, PageLanguage, PageLook, PagesView, PageTheme, Saved } from '@shared/types.ts'
import { ApiError, send, useAdmin, useApi, useSend } from '../lib/api.ts'
import { announce } from '../lib/live.ts'
import { previewOf } from '../lib/preview.ts'
import { useFilters } from '../lib/search.ts'
import { Button, Field, FileButton, Input, Segments, Select, SwitchField, TextArea } from '../ui/controls.tsx'
import { cx } from '../ui/cx.ts'
import { Columns, Loaded, Page, Section } from '../ui/layout.tsx'
import { complain, notify } from '../ui/overlay.tsx'

type Device = 'desktop' | 'handy'

const DEVICES: { value: Device; label: string }[] = [
  { value: 'desktop', label: 'Computer' },
  { value: 'handy', label: 'Handy' },
]
const SIZES: Record<Device, { width: number; height: number }> = {
  desktop: { width: 1200, height: 720 },
  handy: { width: 390, height: 700 },
}
const THEMES: { value: PageTheme; label: string }[] = [
  { value: 'dark', label: 'Dunkel' },
  { value: 'light', label: 'Hell' },
  { value: 'auto', label: 'Wie der Browser' },
]
const LANGUAGES: { value: PageLanguage; label: string }[] = [
  { value: 'auto', label: 'Wie der Browser' },
  { value: 'de', label: 'Deutsch' },
  { value: 'en', label: 'Englisch' },
]

const readImage = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(new Error('Das Bild ist nicht lesbar'))
    reader.readAsDataURL(file)
  })

function Preview({ look, kind, device }: { look: PageLook; kind: PageKind; device: Device }) {
  const box = useRef<HTMLDivElement>(null)
  const [room, setRoom] = useState(0)
  const [shown, setShown] = useState('jetzt')
  const [address, setAddress] = useState<string>()
  const first = useRef(look)
  useLayoutEffect(() => {
    const element = box.current
    if (!element) return
    const observer = new ResizeObserver(() => setRoom(element.clientWidth))
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  useEffect(() => {
    if (look === first.current) return
    const timer = setTimeout(() => {
      send<{ id: string }>('POST', 'pages/preview', look).then(
        ({ id }) => setShown(id),
        () => undefined,
      )
    }, 350)
    return () => clearTimeout(timer)
  }, [look])
  useEffect(() => {
    let wanted = true
    void previewOf(shown, kind).then((found) => wanted && setAddress(found))
    return () => {
      wanted = false
    }
  }, [shown, kind])
  const { width, height } = SIZES[device]
  const scale = Math.min(1, room / width)
  return (
    <div
      ref={box}
      className={cx('mx-auto overflow-hidden rounded-lg border border-edge', device === 'handy' && 'max-w-[392px]')}
      style={{ height: height * scale }}
    >
      <iframe
        title="Vorschau"
        src={address}
        sandbox="allow-scripts"
        className="block border-0 bg-black"
        style={{
          width,
          height,
          transform: `scale(${scale})`,
          transformOrigin: 'top left',
          marginLeft: Math.max(0, (room - width * scale) / 2),
        }}
      />
    </div>
  )
}

function KindList({
  pages,
  value,
  look,
  onChange,
}: {
  pages: PageInfo[]
  value: PageKind
  look: PageLook
  onChange: (kind: PageKind) => void
}) {
  return (
    <ul className="grid content-start max-lg:hidden">
      {pages.map(({ kind, name }) => (
        <li key={kind}>
          <button
            type="button"
            aria-current={kind === value ? 'true' : undefined}
            onClick={() => onChange(kind)}
            className={cx(
              '-mx-2.5 flex h-8 w-[calc(100%+1.25rem)] items-center justify-between rounded-md px-2.5 text-left text-sm',
              kind === value ? 'bg-raise font-medium text-ink' : 'text-soft hover:text-ink',
            )}
          >
            {name}
            {(look.html[kind] || look.texts[kind]?.title || look.texts[kind]?.text) && <span className="text-xs text-faint">Eigene</span>}
          </button>
        </li>
      ))}
    </ul>
  )
}

function Editor({ view }: { view: PagesView }) {
  const [search, setFilters] = useFilters()
  const [look, setLook] = useState(view.look)
  const [device, setDevice] = useState<Device>(() => (matchMedia('(width < 40rem)').matches ? 'handy' : 'desktop'))
  const admin = useAdmin()
  const kind = view.pages.find((page) => page.kind === search.view)?.kind ?? '502'
  const page = view.pages.find((entry) => entry.kind === kind)!
  const save = useSend((input: PageLook) => send<Saved<PageLook>>('PUT', 'pages', input), ['pages'])
  const problems = save.error instanceof ApiError ? save.error.fields : {}
  const change = (patch: Partial<PageLook>) => setLook((before) => ({ ...before, ...patch }))
  const words = look.texts[kind] ?? { title: '', text: '' }
  const own = look.html[kind]
  const setWords = (patch: Partial<typeof words>) => change({ texts: { ...look.texts, [kind]: { ...words, ...patch } } })
  const setOwn = (html: string | undefined) => {
    const { [kind]: _, ...rest } = look.html
    change({ html: html === undefined ? rest : { ...rest, [kind]: html } })
  }
  const submit = (event: FormEvent) => {
    event.preventDefault()
    save.mutate(look, {
      onSuccess: ({ live }) => announce('Fehlerseiten gespeichert', live),
      onError: (error) => {
        const fields = error instanceof ApiError ? Object.keys(error.fields) : []
        const html = fields.find((key) => key.startsWith('html.'))
        if (html) setFilters({ view: html.slice(5) })
        if (fields.length === 0 || html) complain(error)
      },
    })
  }
  return (
    <form onSubmit={submit} noValidate>
      <fieldset disabled={!admin} className="min-w-0">
        <div className="grid gap-x-12 border-t border-line pt-5 lg:grid-cols-[200px_minmax(0,1fr)]">
          <KindList pages={view.pages} value={kind} look={look} onChange={(next) => setFilters({ view: next })} />
          <div className="min-w-0">
            <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-3">
              <Select
                label="Seite"
                value={kind}
                options={view.pages.map(({ kind: value, name }) => ({ value, label: name }))}
                onChange={(next) => setFilters({ view: next })}
                className="lg:hidden"
              />
              <p className="mr-auto min-w-0 text-sm text-faint">{page.when}</p>
              <Segments label="Gerät" value={device} options={DEVICES} onChange={setDevice} />
            </div>
            <Preview look={look} kind={kind} device={device} />
            <div className="grid gap-5 pt-6 pb-10">
              {own === undefined ? (
                <div className="grid gap-5 xl:grid-cols-2">
                  <Field label="Überschrift" error={problems[`texts.${kind}.title`]}>
                    {(id) => (
                      <Input
                        id={id}
                        placeholder={page.title}
                        value={words.title}
                        onChange={(event) => setWords({ title: event.target.value })}
                      />
                    )}
                  </Field>
                  <Field label="Text" error={problems[`texts.${kind}.text`]}>
                    {(id) => (
                      <TextArea
                        id={id}
                        rows={2}
                        placeholder={page.text}
                        value={words.text}
                        onChange={(event) => setWords({ text: event.target.value })}
                      />
                    )}
                  </Field>
                </div>
              ) : (
                <Field
                  label="HTML"
                  error={problems[`html.${kind}`]}
                  hint={
                    <>
                      Alles muss in dieser einen Datei stehen, höchstens 26 KB. Fairway ersetzt {'{{id}}'}, {'{{ip}}'} und {'{{status}}'}
                      {kind === 'check' && <>. Die Prüfung selbst kommt an die Stelle von {'{{pruefung}}'}, sonst ans Ende</>}.
                    </>
                  }
                >
                  {(id) => (
                    <TextArea
                      id={id}
                      rows={14}
                      className="font-mono text-xs"
                      value={own}
                      aria-invalid={Boolean(problems[`html.${kind}`])}
                      onChange={(event) => setOwn(event.target.value)}
                    />
                  )}
                </Field>
              )}
              <SwitchField
                label="Eigenes HTML"
                hint="Ersetzt die ganze Seite durch deine eigene."
                checked={own !== undefined}
                onChange={(on) =>
                  setOwn(
                    on
                      ? `<!doctype html>\n<html lang="de">\n  <meta charset="utf-8">\n  <title>${page.title}</title>\n  <h1>${page.title}</h1>\n  <p>${page.text}</p>\n</html>\n`
                      : undefined,
                  )
                }
              />
            </div>
          </div>
        </div>
        <Columns>
          <Section title="Aussehen für alle Seiten">
            <div className="grid gap-5">
              <Field label="Name" error={problems.name} hint="Steht oben auf jeder Seite. Ohne Namen steht dort die Domain.">
                {(id) => (
                  <Input
                    id={id}
                    placeholder="Emis Werkstatt"
                    value={look.name}
                    onChange={(event) => change({ name: event.target.value })}
                  />
                )}
              </Field>
              <Field label="Logo" error={problems.logo} hint="Am besten ein kleines SVG. Es steckt in jeder Seite, höchstens etwa 10 KB.">
                {() => (
                  <div className="flex items-center gap-3">
                    {look.logo && <img src={look.logo} alt="Dein Logo" className="h-8 max-w-40 object-contain" />}
                    <FileButton
                      label={look.logo ? 'Ersetzen' : 'Bild wählen'}
                      accept="image/svg+xml,image/png,image/webp,image/jpeg"
                      onPick={(file) =>
                        file.size > 14_000
                          ? notify('Das Bild ist zu groß', 'Es darf höchstens etwa 10 KB haben, sonst passt die Seite nicht mehr.', {
                              tone: 'fail',
                            })
                          : void readImage(file).then((logo) => change({ logo }), complain)
                      }
                    />
                    {look.logo && (
                      <Button look="quiet" aria-label="Logo entfernen" icon={<X size={15} />} onClick={() => change({ logo: '' })} />
                    )}
                  </div>
                )}
              </Field>
              <Field
                label="Farbe"
                error={problems.accent}
                hint="Für den Kreis bei Prüfung, Wartung und Wartezeit. Leer nimmt Fairway die Textfarbe."
              >
                {(id) => (
                  <div className="flex items-center gap-2">
                    <Input
                      id={id}
                      placeholder="#12a37f"
                      className="w-32 font-mono"
                      value={look.accent}
                      aria-invalid={Boolean(problems.accent)}
                      onChange={(event) => change({ accent: event.target.value.trim() })}
                    />
                    {look.accent && (
                      <span aria-hidden="true" className="size-6 rounded-md border border-edge" style={{ background: look.accent }} />
                    )}
                  </div>
                )}
              </Field>
            </div>
          </Section>
          <Section title="Verhalten">
            <div className="grid gap-5">
              <div className="grid gap-1.5">
                <span className="text-sm font-medium">Hell oder dunkel</span>
                <Segments label="Hell oder dunkel" value={look.theme} options={THEMES} onChange={(theme) => change({ theme })} />
              </div>
              <div className="grid gap-1.5">
                <span className="text-sm font-medium">Sprache</span>
                <Segments label="Sprache" value={look.language} options={LANGUAGES} onChange={(language) => change({ language })} />
                <p className="max-w-prose text-xs text-faint">Deine eigenen Texte übersetzt Fairway nicht.</p>
              </div>
              <Field
                label="Kontakt"
                error={problems.contact}
                hint="Optional. Eine E-Mail oder eine Adresse, wenn jemand nicht weiterkommt."
              >
                {(id) => (
                  <Input
                    id={id}
                    placeholder="hilfe@example.com"
                    value={look.contact}
                    aria-invalid={Boolean(problems.contact)}
                    onChange={(event) => change({ contact: event.target.value.trim() })}
                  />
                )}
              </Field>
              <SwitchField
                label="Fairway erwähnen"
                hint="Unten steht dann „Geschützt mit Fairway“."
                checked={look.credit}
                onChange={(credit) => change({ credit })}
              />
            </div>
          </Section>
        </Columns>
        {admin && (
          <div className="flex justify-end border-t border-line pt-5 pb-10">
            <Button type="submit" look="solid" busy={save.isPending}>
              Speichern
            </Button>
          </div>
        )}
      </fieldset>
    </form>
  )
}

export function ErrorsPage() {
  const pages = useApi<PagesView>('pages')
  return (
    <Page title="Fehlerseiten" intro="Das sehen Besucher, wenn etwas nicht klappt oder Fairway sie nicht durchlässt.">
      <Loaded query={pages}>{(view) => <Editor view={view} />}</Loaded>
    </Page>
  )
}
