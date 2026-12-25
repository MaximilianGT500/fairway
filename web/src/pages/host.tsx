import { useNavigate, useParams } from '@tanstack/react-router'
import { LayoutTemplate, Plus, X } from 'lucide-react'
import { useState, type FormEvent, type ReactNode } from 'react'
import {
  OPEN,
  type AccessView,
  type AiRule,
  type CheckRule,
  type CloudflareRule,
  type Host,
  type HostInput,
  type HostKind,
  type HostTemplate,
  type HostView,
  type Hsts,
  type HttpsMode,
  type LogRule,
  type RedirectCode,
  type Saved,
  type Scheme,
  type Settings,
  type Target,
} from '@shared/types.ts'
import type { ReadyTemplate } from '@shared/templates.ts'
import { ApiError, send, useApi, useSend } from '../lib/api.ts'
import { announce } from '../lib/live.ts'
import { Button, Choice, Field, Input, ListInput, Segments, Select, SwitchField } from '../ui/controls.tsx'
import { Columns, Loaded, Page, Section } from '../ui/layout.tsx'
import { complain } from '../ui/overlay.tsx'
import { LOG_HINTS, LOG_TEXT } from './log.ts'
import { TemplatePicker } from './template-picker.tsx'

type Place = Omit<Target, 'port'> & { port: string }

interface Draft extends Omit<HostInput, 'target' | 'paths' | 'redirect' | 'limit' | 'idle'> {
  idle: `${number}`
  limit: string | null
  target: Place
  paths: (Place & { path: string; key: number })[]
  redirect: { url: string; code: RedirectCode; keepPath: boolean }
}

type Problems = Record<string, string>

const KINDS: { value: HostKind; label: string }[] = [
  { value: 'proxy', label: 'An ein Ziel' },
  { value: 'redirect', label: 'Umleiten' },
  { value: 'closed', label: 'Sperren' },
]
const SCHEMES: { value: Scheme; label: string }[] = [
  { value: 'http', label: 'http' },
  { value: 'https', label: 'https' },
]
const CODES: { value: `${RedirectCode}`; label: string; hint: string }[] = [
  { value: '301', label: 'Dauerhaft (301)', hint: 'Suchmaschinen übernehmen die neue Adresse' },
  { value: '302', label: 'Vorübergehend (302)', hint: 'Die alte Adresse bleibt die richtige' },
  { value: '308', label: 'Dauerhaft, auch Formulare (308)', hint: 'Abgeschickte Daten wandern mit' },
  { value: '307', label: 'Vorübergehend, auch Formulare (307)', hint: 'Abgeschickte Daten wandern mit' },
]
const HTTPS: { value: HttpsMode; label: string }[] = [
  { value: 'auto', label: 'Let’s Encrypt' },
  { value: 'own', label: 'Eigenes Zertifikat' },
  { value: 'off', label: 'Aus' },
]
const HTTPS_HINTS: Record<HttpsMode, ReactNode> = {
  auto: (
    <>
      Fairway holt und erneuert das Zertifikat selbst. Die Domain muss auf diesen Server zeigen und Port 80 erreichbar sein. Mit dem
      Speichern stimmst du den{' '}
      <a
        href="https://letsencrypt.org/repository/"
        target="_blank"
        rel="noreferrer"
        className="underline underline-offset-4 hover:text-ink"
      >
        Bedingungen von Let’s Encrypt
      </a>{' '}
      zu.
    </>
  ),
  own: 'Fairway nimmt das hochgeladene Zertifikat, das zu den Domains passt.',
  off: 'Der Host ist nur über HTTP erreichbar. Nimm das nur für Dienste in deinem eigenen Netz.',
}
const HSTS: { value: Hsts; label: string }[] = [
  { value: 'off', label: 'Nein' },
  { value: 'host', label: 'Für diese Domains' },
  { value: 'all', label: 'Auch für alle Unterdomains' },
]

const AI: { value: AiRule; label: string }[] = [
  { value: 'allow', label: 'Erlauben' },
  { value: 'training', label: 'Nur Training abweisen' },
  { value: 'all', label: 'Alle abweisen' },
]
const AI_HINTS: Record<AiRule, string> = {
  allow: 'Crawler von OpenAI, Anthropic, Google und anderen dürfen alles lesen.',
  training: 'Wer Texte fürs Training sammelt, bleibt draußen. Suche und Assistenten kommen weiter hinein.',
  all: 'Auch KI-Suche und Assistenten bleiben draußen. Deine Seite taucht dort dann nicht mehr auf.',
}
const CHECKS: { value: CheckRule; label: string }[] = [
  { value: 'off', label: 'Nie' },
  { value: 'suspicious', label: 'Verdächtige' },
  { value: 'all', label: 'Alle' },
]
const CHECK_HINTS: Record<CheckRule, string> = {
  off: 'Besucher kommen ohne Umweg hinein.',
  suspicious: 'Wer nicht nach einem normalen Browser aussieht, löst erst eine kleine Rechenaufgabe. Programme wie curl kommen nicht durch.',
  all: 'Jeder Besucher sieht einmal in zwölf Stunden kurz die Prüfung. Apps und Schnittstellen kommen nicht durch, echte Suchmaschinen schon.',
}

const CLOUDFLARE: { value: CloudflareRule; label: string }[] = [
  { value: 'off', label: 'Nein' },
  { value: 'on', label: 'Ja' },
  { value: 'only', label: 'Ja, nur darüber' },
]
const CLOUDFLARE_HINTS: Record<CloudflareRule, string> = {
  off: 'Schalte es ein, wenn der DNS-Eintrag bei Cloudflare auf Proxied steht. Sonst sieht Fairway statt der Besucher nur Cloudflare.',
  on: 'Fairway übernimmt die echte IP-Adresse der Besucher. Das glaubt es nur Anfragen aus den Netzen von Cloudflare.',
  only: 'Wie Ja. Wer an Cloudflare vorbei direkt zu deinem Server kommt, wird abgewiesen. Nur die Ausnahmen unter Schutz dürfen das.',
}
const LOGS: { value: LogRule | 'same'; label: string }[] = [
  { value: 'same', label: 'Wie in den Einstellungen' },
  { value: 'full', label: LOG_TEXT.full },
  { value: 'short', label: LOG_TEXT.short },
  { value: 'off', label: LOG_TEXT.off },
]

const IDLE: { value: `${number}`; label: string }[] = [
  { value: '10', label: '10 Minuten' },
  { value: '120', label: '2 Stunden' },
  { value: '720', label: '12 Stunden' },
  { value: '1440', label: '1 Tag' },
  { value: '10080', label: '1 Woche' },
]

const EMPTY: Place = { scheme: 'http', host: '', port: '', verify: false }
const place = (target: Target | null): Place => (target ? { ...target, port: String(target.port) } : EMPTY)
const target = ({ scheme, host, port, verify }: Place) => ({ scheme, host, port: port.trim() === '' ? null : Number(port), verify })

const draftOf = (host: Partial<Host> | null): Draft => ({
  cloudflare: host?.cloudflare ?? OPEN.cloudflare,
  log: host?.log ?? OPEN.log,
  sockets: host?.sockets ?? OPEN.sockets,
  idle: `${host?.idle ?? OPEN.idle}`,
  ai: host?.ai ?? OPEN.ai,
  scrapers: host?.scrapers ?? OPEN.scrapers,
  check: host?.check ?? OPEN.check,
  free: host?.free ?? OPEN.free,
  limit: host?.limit ? String(host.limit) : null,
  harden: host?.harden ?? OPEN.harden,
  ownErrors: host?.ownErrors ?? OPEN.ownErrors,
  pause: host?.pause ?? OPEN.pause,
  kind: host?.kind ?? 'proxy',
  domains: host?.domains ?? [],
  target: place(host?.target ?? null),
  paths: (host?.paths ?? []).map((path, key) => ({ ...place(path), path: path.path, key })),
  redirect: host?.redirect ?? { url: '', code: 301, keepPath: true },
  https: host?.https ?? 'auto',
  forceHttps: host?.forceHttps ?? true,
  hsts: host?.hsts ?? 'off',
  blockAttacks: host?.blockAttacks ?? false,
  cache: host?.cache ?? false,
  accessId: host?.accessId ?? null,
  enabled: host?.enabled ?? true,
})

const inputOf = ({ target: goal, paths, redirect, limit, idle, ...rest }: Draft) => ({
  ...rest,
  idle: Number(idle),
  limit: limit === null ? null : Number(limit),
  target: rest.kind === 'proxy' ? target(goal) : null,
  paths: rest.kind === 'proxy' ? paths.map(({ path, ...entry }) => ({ path, ...target(entry) })) : [],
  redirect: rest.kind === 'redirect' ? redirect : null,
})

function TargetFields({
  value,
  onChange,
  problems,
  prefix,
  name,
  label,
}: {
  value: Place
  onChange: (value: Place) => void
  problems: Problems
  prefix: string
  name: string
  label?: string
}) {
  const host = problems[`${prefix}.host`]
  const port = problems[`${prefix}.port`]
  return (
    <div className="grid gap-1.5">
      {label && <span className="text-sm font-medium">{label}</span>}
      <div className="grid grid-cols-[auto_minmax(0,1fr)_5.5rem] gap-2">
        <Select
          label={`${name}: Protokoll`}
          value={value.scheme}
          options={SCHEMES}
          onChange={(scheme) => onChange({ ...value, scheme })}
          className="h-9 min-w-22"
        />
        <Input
          aria-label={`${name}: Name oder IP-Adresse`}
          placeholder="192.168.1.20 oder webapp"
          autoCapitalize="none"
          value={value.host}
          aria-invalid={Boolean(host)}
          onChange={(event) => onChange({ ...value, host: event.target.value })}
        />
        <Input
          aria-label={`${name}: Port`}
          placeholder="Port"
          inputMode="numeric"
          className="num"
          value={value.port}
          aria-invalid={Boolean(port)}
          onChange={(event) => onChange({ ...value, port: event.target.value.replace(/\D/g, '') })}
        />
      </div>
      {host || port ? (
        <p className="text-xs text-fail">{host ?? port}</p>
      ) : (
        label && <p className="text-xs text-faint">0.0.0.0 steht für den Server, auf dem Fairway läuft.</p>
      )}
    </div>
  )
}

function Form({ host }: { host: Host | null }) {
  const navigate = useNavigate()
  const [draft, setDraft] = useState(() => draftOf(host))
  const [picking, setPicking] = useState(false)
  const [chosen, setChosen] = useState<{ name: string; hint?: string | undefined } | null>(null)
  const lists = useApi<AccessView[]>('access')
  const usual = useApi<Settings>('settings').data?.log ?? 'full'
  const save = useSend(
    (input: Draft) =>
      host ? send<Saved<HostView>>('PUT', `hosts/${host.id}`, inputOf(input)) : send<Saved<HostView>>('POST', 'hosts', inputOf(input)),
    ['hosts', 'overview', 'certificates', 'access', 'performance'],
  )
  const problems: Problems = save.error instanceof ApiError ? save.error.fields : {}
  const change = (patch: Partial<Draft>) => setDraft((before) => ({ ...before, ...patch }))
  const domainProblems = Object.entries(problems).filter(([key]) => key === 'domains' || key.startsWith('domains.'))
  const freeProblems = Object.entries(problems).filter(([key]) => key === 'free' || key.startsWith('free.'))
  const secure = draft.https !== 'off'
  const close = (open?: number) => void navigate({ to: '/hosts', search: (open ? { open: String(open) } : {}) as never })

  const takeReady = ({ name, hint, port, scheme = 'http', host: machine = '', set = {} }: ReadyTemplate) => {
    setDraft((before) => ({
      ...draftOf({ ...set, target: { scheme, host: machine || before.target.host, port: port ?? 0, verify: false } }),
      domains: before.domains,
      https: before.https,
      forceHttps: before.forceHttps,
      hsts: before.hsts,
      accessId: before.accessId,
      cloudflare: before.cloudflare,
      log: before.log,
    }))
    setChosen({ name, hint })
    setPicking(false)
  }
  const takeOwn = ({ name, data }: HostTemplate) => {
    const known = lists.data?.some(({ id }) => id === data.accessId) ?? false
    setDraft((before) => ({ ...draftOf({ ...data, accessId: known ? data.accessId : null }), domains: before.domains }))
    setChosen({
      name,
      hint:
        data.accessId !== null && !known
          ? 'Die Zugriffsliste aus der Vorlage gibt es nicht mehr. Der Host wäre für alle offen.'
          : undefined,
    })
    setPicking(false)
  }

  const submit = (event: FormEvent) => {
    event.preventDefault()
    save.mutate(draft, {
      onSuccess: ({ item, live }) => {
        close(item.id)
        announce(host ? 'Host gespeichert' : 'Host angelegt', live)
      },
      onError: (error) => {
        if (!(error instanceof ApiError) || Object.keys(error.fields).length === 0) complain(error)
      },
    })
  }

  return (
    <form onSubmit={submit} noValidate>
      {!host && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-3 pb-6">
          <Button icon={<LayoutTemplate size={14} />} onClick={() => setPicking(true)}>
            {chosen ? 'Andere Vorlage' : 'Vorlage wählen'}
          </Button>
          <p className="max-w-prose min-w-0 flex-1 basis-72 text-sm text-soft">
            {chosen ? (
              <>
                <span className="text-ink">{chosen.name} ist eingetragen.</span>{' '}
                {chosen.hint ?? 'Prüf das Ziel, und trag deine Domain ein.'}
              </>
            ) : (
              'Für Nextcloud, Home Assistant, Jellyfin und viele andere, oder eine eigene.'
            )}
          </p>
          <TemplatePicker open={picking} onClose={() => setPicking(false)} onReady={takeReady} onOwn={takeOwn} />
        </div>
      )}
      <Columns>
        <div>
          <Section title="Adresse">
            <div className="grid gap-5">
              <Field
                label="Domains"
                error={domainProblems[0]?.[1]}
                hint="Mehrere trennst du mit der Eingabetaste. *.example.com gilt für alle Unterdomains."
              >
                {(id) => (
                  <ListInput
                    id={id}
                    placeholder="app.example.com"
                    values={draft.domains}
                    onChange={(domains) => change({ domains })}
                    invalid={domainProblems.length > 0}
                    problems={domainProblems.map(([key]) => Number(key.split('.')[1]))}
                  />
                )}
              </Field>
              <Choice
                label="Cloudflare davor"
                value={draft.cloudflare}
                options={CLOUDFLARE}
                hint={CLOUDFLARE_HINTS[draft.cloudflare]}
                onChange={(cloudflare) => change({ cloudflare })}
              />
            </div>
          </Section>
          <Section title="Wohin">
            <div className="grid gap-5">
              <Segments label="Art" value={draft.kind} options={KINDS} onChange={(kind) => change({ kind })} />
              {draft.kind === 'proxy' && (
                <>
                  <TargetFields
                    name="Ziel"
                    label="Ziel"
                    prefix="target"
                    value={draft.target}
                    problems={problems}
                    onChange={(goal) => change({ target: goal })}
                  />
                  {draft.target.scheme === 'https' && (
                    <SwitchField
                      label="Zertifikat des Ziels prüfen"
                      hint="Es muss gültig sein und zum Namen des Ziels passen, bei einer IP-Adresse zur Domain des Hosts. Lass das aus, wenn der Dienst ein selbst ausgestelltes hat."
                      checked={draft.target.verify}
                      onChange={(verify) => change({ target: { ...draft.target, verify } })}
                    />
                  )}
                </>
              )}
              {draft.kind === 'redirect' && (
                <>
                  <Field label="Neue Adresse" error={problems['redirect.url']}>
                    {(id) => (
                      <Input
                        id={id}
                        type="url"
                        placeholder="https://www.example.com"
                        value={draft.redirect.url}
                        aria-invalid={Boolean(problems['redirect.url'])}
                        onChange={(event) => change({ redirect: { ...draft.redirect, url: event.target.value } })}
                      />
                    )}
                  </Field>
                  <Field label="Art der Umleitung">
                    {() => (
                      <Select
                        label="Art der Umleitung"
                        value={`${draft.redirect.code}`}
                        options={CODES}
                        onChange={(code) => change({ redirect: { ...draft.redirect, code: Number(code) as RedirectCode } })}
                        className="h-9"
                      />
                    )}
                  </Field>
                  <SwitchField
                    label="Pfad mitnehmen"
                    hint="Aus /preise wird dann auch auf der neuen Adresse /preise."
                    checked={draft.redirect.keepPath}
                    onChange={(keepPath) => change({ redirect: { ...draft.redirect, keepPath } })}
                  />
                </>
              )}
              {draft.kind === 'closed' && (
                <p className="max-w-prose text-soft">
                  Besucher sehen eine schlichte Seite, dass es hier nichts gibt. Es wird nichts weitergeleitet.
                </p>
              )}
            </div>
          </Section>
          {draft.kind === 'proxy' && (
            <Section
              title="Eigene Ziele für Pfade"
              actions={
                <Button
                  icon={<Plus size={14} />}
                  onClick={() =>
                    change({ paths: [...draft.paths, { ...EMPTY, path: '', key: Math.max(0, ...draft.paths.map(({ key }) => key)) + 1 }] })
                  }
                >
                  Pfad
                </Button>
              }
            >
              {draft.paths.length === 0 ? (
                <p className="text-soft">Schick zum Beispiel /api an einen anderen Dienst als den Rest.</p>
              ) : (
                <ul className="grid gap-6">
                  {draft.paths.map((entry, index) => {
                    const update = (patch: Partial<Draft['paths'][number]>) =>
                      change({ paths: draft.paths.map((path) => (path.key === entry.key ? { ...path, ...patch } : path)) })
                    const problem = problems[`paths.${index}.path`]
                    return (
                      <li key={entry.key} className="grid gap-2">
                        <div className="flex gap-2">
                          <Input
                            aria-label="Pfad"
                            placeholder="/api"
                            autoCapitalize="none"
                            className="font-mono"
                            value={entry.path}
                            aria-invalid={Boolean(problem)}
                            onChange={(event) => update({ path: event.target.value })}
                          />
                          <Button
                            look="quiet"
                            aria-label={`Pfad ${entry.path || index + 1} entfernen`}
                            icon={<X size={15} />}
                            className="size-9"
                            onClick={() => change({ paths: draft.paths.filter(({ key }) => key !== entry.key) })}
                          />
                        </div>
                        {problem && <p className="text-xs text-fail">{problem}</p>}
                        <TargetFields
                          name={`Ziel für ${entry.path || 'den Pfad'}`}
                          prefix={`paths.${index}`}
                          value={entry}
                          problems={problems}
                          onChange={update}
                        />
                      </li>
                    )
                  })}
                </ul>
              )}
              {problems.paths && <p className="mt-3 text-xs text-fail">{problems.paths}</p>}
            </Section>
          )}
          {draft.kind === 'proxy' && (
            <Section title="Tempo">
              <SwitchField
                label="Bilder, Skripte und Stile zwischenspeichern"
                hint="Fairway liefert sie aus dem Arbeitsspeicher, ohne das Ziel zu fragen. Ohne Angabe des Dienstes für 30 Minuten."
                checked={draft.cache}
                onChange={(cache) => change({ cache })}
              />
            </Section>
          )}
          {draft.kind === 'proxy' && (
            <Section title="WebSockets">
              <div className="grid gap-5">
                <SwitchField
                  label="WebSockets erlauben"
                  hint="Für Apps, die live etwas anzeigen, zum Beispiel Chats. Aus bekommt, wer eine öffnen will, eine Absage. Normale Anfragen gehen weiter."
                  checked={draft.sockets}
                  onChange={(sockets) => change({ sockets })}
                />
                {draft.sockets && (
                  <Field
                    label="Stille Verbindungen trennen nach"
                    error={problems.idle}
                    hint="Zählt nur, wenn in der Zeit gar nichts ankommt. Nimm mehr, wenn eine App sonst die Verbindung verliert."
                  >
                    {() => (
                      <Select
                        label="Stille Verbindungen trennen nach"
                        value={draft.idle}
                        options={
                          IDLE.some(({ value }) => value === draft.idle)
                            ? IDLE
                            : [...IDLE, { value: draft.idle, label: `${draft.idle} Minuten` }]
                        }
                        onChange={(idle) => change({ idle })}
                        className="h-9 w-fit min-w-40"
                      />
                    )}
                  </Field>
                )}
              </div>
            </Section>
          )}
          {draft.kind === 'proxy' && (
            <Section title="Fehler und Wartung">
              <div className="grid gap-5">
                <SwitchField
                  label="Auch Fehler des Dienstes ersetzen"
                  hint="Meldet der Dienst 500, 502, 503 oder 504, sehen Besucher deine Fehlerseite statt seiner. Schnittstellen bekommen weiter die echte Antwort."
                  checked={draft.ownErrors}
                  onChange={(ownErrors) => change({ ownErrors })}
                />
                <SwitchField
                  label="Wartung"
                  hint="Alle sehen die Seite für die Wartung. Nur die Netze, die du unter Schutz ausgenommen hast, kommen noch zum Dienst."
                  checked={draft.pause}
                  onChange={(pause) => change({ pause })}
                />
              </div>
            </Section>
          )}
          <Section title="Datenschutz">
            <Field
              label="Anfragen mitschreiben"
              hint={draft.log === 'same' ? `Dort steht gerade „${LOG_TEXT[usual]}“. ${LOG_HINTS[usual]}` : LOG_HINTS[draft.log]}
            >
              {() => (
                <Select
                  label="Anfragen mitschreiben"
                  value={draft.log}
                  options={LOGS}
                  onChange={(log) => change({ log })}
                  className="h-9 w-fit min-w-56"
                />
              )}
            </Field>
          </Section>
        </div>
        <div>
          <Section title="HTTPS">
            <div className="grid gap-5">
              <div className="grid gap-2">
                <Segments label="Zertifikat" value={draft.https} options={HTTPS} onChange={(https) => change({ https })} />
                {problems.https ? (
                  <p className="text-xs text-fail">{problems.https}</p>
                ) : (
                  <p className="max-w-prose text-xs text-faint">{HTTPS_HINTS[draft.https]}</p>
                )}
              </div>
              {secure && (
                <>
                  <SwitchField
                    label="Immer HTTPS"
                    hint="Wer http:// aufruft, landet automatisch auf https://. Gilt, sobald das Zertifikat da ist."
                    checked={draft.forceHttps}
                    onChange={(forceHttps) => change({ forceHttps })}
                  />
                  {draft.forceHttps && (
                    <Field
                      label="Browser sollen sich HTTPS merken"
                      hint="Danach öffnen Browser die Domain zwei Jahre lang nur noch über HTTPS. Das lässt sich kaum zurücknehmen."
                    >
                      {() => (
                        <Select
                          label="Browser sollen sich HTTPS merken"
                          value={draft.hsts}
                          options={HSTS}
                          onChange={(hsts) => change({ hsts })}
                          className="h-9"
                        />
                      )}
                    </Field>
                  )}
                </>
              )}
            </div>
          </Section>
          {draft.kind === 'proxy' && (
            <Section title="Schutz">
              <div className="grid gap-5">
                <Field label="Wer darf hinein" error={problems.accessId} hint="Die Listen dafür legst du unter Zugriffslisten an.">
                  {() => (
                    <Select
                      label="Wer darf hinein"
                      value={String(draft.accessId ?? '')}
                      options={[
                        { value: '', label: 'Alle' },
                        ...(lists.data ?? []).map(({ id, name }) => ({ value: String(id), label: name })),
                      ]}
                      onChange={(id) => change({ accessId: id === '' ? null : Number(id) })}
                      className="h-9"
                    />
                  )}
                </Field>
                <Choice label="KI-Crawler" value={draft.ai} options={AI} hint={AI_HINTS[draft.ai]} onChange={(ai) => change({ ai })} />
                <Choice
                  label="Browser prüfen"
                  value={draft.check}
                  options={CHECKS}
                  hint={CHECK_HINTS[draft.check]}
                  onChange={(check) => change({ check })}
                />
                {draft.check !== 'off' && (
                  <Field
                    label="Pfade ohne Prüfung"
                    error={freeProblems[0]?.[1]}
                    hint="Zum Beispiel für Schnittstellen, Webhooks und Feeds."
                  >
                    {(id) => (
                      <ListInput
                        id={id}
                        placeholder="/api"
                        values={draft.free}
                        onChange={(free) => change({ free })}
                        invalid={freeProblems.length > 0}
                        problems={freeProblems.map(([key]) => Number(key.split('.')[1]))}
                      />
                    )}
                  </Field>
                )}
                <SwitchField
                  label="Datensammler abweisen"
                  hint="Hält Werkzeuge für Suchmaschinenwerbung, Preisvergleiche und Adresssammler draußen, zum Beispiel Ahrefs und Semrush."
                  checked={draft.scrapers}
                  onChange={(scrapers) => change({ scrapers })}
                />
                <SwitchField
                  label="Bekannte Angriffe abweisen"
                  hint="Sperrt Zugriffe auf Dateien wie .env, typische SQL-Injection und bekannte Scanner. Wer es immer wieder versucht, wird ganz gesperrt."
                  checked={draft.blockAttacks}
                  onChange={(blockAttacks) => change({ blockAttacks })}
                />
                <div className="grid gap-3">
                  <SwitchField
                    label="Anfragen begrenzen"
                    hint="Gilt je Besucher. Wer mehr will, sieht kurz einen Hinweis und darf dann weiter."
                    checked={draft.limit !== null}
                    onChange={(on) => change({ limit: on ? '200' : null })}
                  />
                  {draft.limit !== null && (
                    <div className="grid gap-1.5">
                      <label className="flex items-center gap-2.5 text-sm">
                        <Input
                          inputMode="numeric"
                          className="num w-24"
                          value={draft.limit}
                          aria-invalid={Boolean(problems.limit)}
                          onChange={(event) => change({ limit: event.target.value.replace(/\D/g, '') })}
                        />
                        Anfragen in 10 Sekunden
                      </label>
                      {problems.limit && <p className="text-xs text-fail">{problems.limit}</p>}
                    </div>
                  )}
                </div>
                <SwitchField
                  label="Sicherheits-Header setzen"
                  hint="Verbietet Browsern, Dateitypen zu raten und die Seite fremd einzubetten, und verrät nicht mehr, welcher Webserver im Dienst steckt."
                  checked={draft.harden}
                  onChange={(harden) => change({ harden })}
                />
              </div>
            </Section>
          )}
        </div>
      </Columns>
      <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line pt-5">
        {Object.keys(problems).length > 0 && (
          <p role="alert" className="mr-auto text-sm text-fail">
            Schau dir die markierten Felder an.
          </p>
        )}
        <Button look="quiet" onClick={() => close(host?.id)}>
          Abbrechen
        </Button>
        <Button type="submit" look="solid" busy={save.isPending}>
          {host ? 'Speichern' : 'Host anlegen'}
        </Button>
      </div>
    </form>
  )
}

export function HostPage() {
  const { id } = useParams({ strict: false }) as { id: string }
  const fresh = id === 'neu'
  const host = useApi<HostView>(`hosts/${id}`, {}, { enabled: !fresh })
  return (
    <Page title={fresh ? 'Host anlegen' : (host.data?.domains[0] ?? 'Host')} back={{ to: '/hosts', label: 'Hosts' }}>
      {fresh ? <Form host={null} /> : <Loaded query={host}>{(data) => <Form key={data.id} host={data} />}</Loaded>}
    </Page>
  )
}
