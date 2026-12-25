import { spawn } from 'node:child_process'
import { randomInt } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, renameSync, rmSync } from 'node:fs'
import { isIPv4 } from 'node:net'
import { join, resolve } from 'node:path'
import { backup, DatabaseSync } from 'node:sqlite'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import manifest from '../package.json' with { type: 'json' }
import {
  OPEN,
  type Ban,
  type HostInput,
  type ImportDone,
  type ImportDraft,
  type ImportItem,
  type Role,
  type Saved,
  type ShieldView,
} from '../shared/types.ts'
import { hashPassword } from './auth.ts'
import { createSecond } from './login/second.ts'
import { openStore, STORE_VERSION, type Store } from './store.ts'

process.umask(0o077)

const english = /^en/i.test(process.env.FAIRWAY_LANGUAGE ?? '')
const pick = (german: string, translated: string) => (english ? translated : german)
const folder = resolve(process.env.DATA_DIR || 'data')
const database = join(folder, 'fairway.db')
const server = `http://127.0.0.1:${process.env.PORT || 8098}`
const LETTERS = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789'

class Problem extends Error {}

const out = (german: string, translated = german) => console.log(pick(german, translated))
const note = (german: string, translated = german) => console.error(pick(german, translated))
const many = (count: number, one: string, more: string) => `${count} ${count === 1 ? one : more}`
const moment = (at: number) =>
  new Intl.DateTimeFormat(english ? 'en-GB' : 'de-DE', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(at))

async function withStore<T>(work: (store: Store) => T | Promise<T>): Promise<T> {
  if (!existsSync(database))
    throw new Problem(
      pick(
        `In ${folder} liegt noch keine Datenbank. Starte Fairway zuerst.`,
        `There is no database in ${folder} yet. Start Fairway first.`,
      ),
    )
  const store = openStore(database)
  try {
    return await work(store)
  } finally {
    store.close()
  }
}

async function ask<T>(method: string, path: string, body?: unknown): Promise<T> {
  const key = await withStore((store) => store.cliKey)
  const stream = body instanceof ReadableStream
  let answer: Response
  try {
    answer = await fetch(`${server}/api/${path}`, {
      method,
      headers: { authorization: `Bearer ${key}`, 'content-type': stream ? 'application/octet-stream' : 'application/json' },
      ...(body === undefined ? {} : { body: stream ? body : JSON.stringify(body), duplex: 'half' }),
    } as RequestInit)
  } catch {
    throw new Problem(pick('Fairway läuft gerade nicht. Starte es zuerst.', 'Fairway is not running right now. Start it first.'))
  }
  const reply = (await answer.json().catch(() => ({}))) as T & { error?: string; fields?: Record<string, string> }
  if (!answer.ok) throw new Problem(Object.values(reply.fields ?? {})[0] ?? reply.error ?? `HTTP ${answer.status}`)
  return reply
}

const isRunning = () =>
  fetch(`${server}/healthz`).then(
    () => true,
    () => false,
  )

function tar(args: string[], output?: NodeJS.WritableStream): Promise<void> {
  return new Promise((done, failed) => {
    const child = spawn('tar', args, { stdio: ['inherit', output ? 'pipe' : 'ignore', 'ignore'] })
    const written = output && child.stdout ? pipeline(child.stdout, output, { end: false }) : Promise.resolve()
    child.on('error', () =>
      failed(new Problem(pick('Das Programm „tar“ fehlt auf diesem System.', 'The program tar is missing on this system.'))),
    )
    child.on('close', (code) => {
      if (code === 0) written.then(done, failed)
      else failed(new Problem(pick('Das Archiv ließ sich nicht lesen oder schreiben.', 'The archive could not be read or written.')))
    })
  })
}

async function inside<T>(work: (path: string) => Promise<T>): Promise<T> {
  mkdirSync(folder, { recursive: true, mode: 0o700 })
  const path = mkdtempSync(join(folder, '.sicherung-'))
  try {
    return await work(path)
  } finally {
    rmSync(path, { recursive: true, force: true })
  }
}

const showCode = () =>
  withStore((store) => {
    if (store.one('select 1 as known from users limit 1'))
      throw new Problem(
        pick(
          'Fairway ist schon eingerichtet. Ein vergessenes Passwort setzt du zurück mit: fairway password <E-Mail>',
          'Fairway is already set up. Reset a forgotten password with: fairway password <e-mail>',
        ),
      )
    console.log(store.setupCode())
  })

const listUsers = () =>
  withStore((store) => {
    const rows = store.all<{ name: string; email: string; role: Role; last_seen: number | null }>(
      'select name, email, role, last_seen from users order by name collate nocase',
    )
    if (rows.length === 0)
      return out(
        'Es gibt noch keinen Zugang. Öffne Fairway im Browser und gib den Einrichtungscode ein.',
        'There is no account yet. Open Fairway in the browser and enter the setup code.',
      )
    const wide = (key: 'name' | 'email') => Math.max(...rows.map((row) => row[key].length))
    for (const { name, email, role, last_seen: seen } of rows)
      console.log(
        [
          email.padEnd(wide('email')),
          name.padEnd(wide('name')),
          role === 'admin' ? pick('Verwalten', 'Manage   ') : pick('Ansehen  ', 'View only'),
          seen ? pick(`zuletzt ${moment(seen)}`, `last seen ${moment(seen)}`) : pick('noch nie angemeldet', 'never signed in'),
        ].join('  '),
      )
  })

const resetPassword = (email = '') =>
  withStore(async (store) => {
    if (!email)
      throw new Problem(
        pick(
          'Nenne die E-Mail, zum Beispiel: fairway password emi@example.com',
          'Name the e-mail, for example: fairway password emi@example.com',
        ),
      )
    const row = store.one<{ id: number; name: string }>('select id, name from users where email = ?', email)
    if (!row)
      throw new Problem(
        pick(
          `Den Zugang ${email} gibt es nicht. Alle Zugänge zeigt: fairway users`,
          `There is no account ${email}. List all accounts with: fairway users`,
        ),
      )
    const password = Array.from({ length: 4 }, () => Array.from({ length: 5 }, () => LETTERS[randomInt(LETTERS.length)]).join('')).join('-')
    store.run('update users set password = ? where id = ?', await hashPassword(password), row.id)
    store.run('delete from sessions where user_id = ?', row.id)
    store.note('Kommandozeile', 'Passwort zurückgesetzt', row.name)
    out(`Neues Passwort für ${row.name}: ${password}`, `New password for ${row.name}: ${password}`)
    out(
      'Alle Geräte sind abgemeldet. Setz unter Konto gleich ein eigenes Passwort.',
      'All devices are signed out. Set a password of your own under Konto.',
    )
    const kept = store.one<{ ways: number; second: number }>(
      `select (select count(*) from passkeys where user_id = users.id) + (select count(*) from identities where user_id = users.id) as ways,
       second is not null as second from users where id = ?`,
      row.id,
    )
    if (kept?.ways)
      out(
        'Passkeys und verbundene Dienste gelten weiter. Was du nicht kennst, entfernst du unter Konto.',
        'Passkeys and connected services still work. Remove what you do not recognise under Konto.',
      )
    if (kept?.second)
      out(
        `Der zweite Faktor bleibt an. Ohne App und Ersatzcode hilft: fairway second ${email}`,
        `The second factor stays on. Without the app and a backup code use: fairway second ${email}`,
      )
  })

const dropSecond = (email = '') =>
  withStore((store) => {
    const row = email ? store.one<{ id: number; name: string }>('select id, name from users where email = ?', email) : null
    if (!row)
      throw new Problem(
        pick(
          'Nenne die E-Mail eines Zugangs, zum Beispiel: fairway second emi@example.com. Alle Zugänge zeigt: fairway users',
          'Name the e-mail of an account, for example: fairway second emi@example.com. List all accounts with: fairway users',
        ),
      )
    createSecond(store).turnOff(row.id)
    store.note('Kommandozeile', 'Zweiter Faktor zurückgesetzt', row.name)
    out(
      `${row.name} meldet sich wieder ohne Code an. Den zweiten Faktor schaltest du unter Konto neu ein.`,
      `${row.name} signs in without a code again. Switch the second factor back on under Konto.`,
    )
  })

async function openDoor(name = '') {
  if (!name)
    throw new Problem(
      pick(
        'Nenne die Domain, zum Beispiel: fairway domain fairway.example.com',
        'Name the domain, for example: fairway domain fairway.example.com',
      ),
    )
  await ask('POST', 'hosts', {
    ...OPEN,
    kind: 'proxy',
    domains: [name],
    target: { scheme: 'http', host: '127.0.0.1', port: Number(new URL(server).port), verify: false },
    paths: [],
    redirect: null,
    https: 'auto',
    forceHttps: true,
    hsts: 'off',
    blockAttacks: true,
    cache: false,
    accessId: null,
    enabled: true,
  } satisfies HostInput)
  out(`Die Oberfläche bekommt die Adresse https://${name.toLowerCase()}`, `The interface gets the address https://${name.toLowerCase()}`)
}

async function release(address = '') {
  const { bans } = await ask<ShieldView>('GET', 'shield')
  const plain = address.replace(/\/\d+$/, '').toLowerCase()
  const fits = ({ network }: Ban) =>
    network === address.toLowerCase() || network === `${plain}/${isIPv4(plain) ? 32 : 64}` || (!isIPv4(plain) && network === `${plain}/128`)
  const wanted = address === '' ? [] : bans.filter(fits)
  if (wanted.length === 0) {
    if (address) note(`${address} ist nicht gesperrt.`, `${address} is not blocked.`)
    if (bans.length === 0) return out('Es ist keine Adresse gesperrt.', 'No address is blocked.')
    for (const { network, until } of bans)
      console.log(
        `${network.replace(/\/32$/, '').padEnd(30)}${until ? pick(`bis ${moment(until)}`, `until ${moment(until)}`) : pick('ohne Ende', 'without end')}`,
      )
    return
  }
  for (const { network } of wanted) await ask('DELETE', `shield/bans/${encodeURIComponent(network)}`)
  out(`${address} ist wieder frei.`, `${address} is free again.`)
}

const MARKS: Record<ImportItem['verdict'], [sign: string, german: string, translated: string]> = {
  ready: ['✓', '', ''],
  check: ['!', 'kommt ausgeschaltet mit', 'comes along switched off'],
  known: ['=', 'gibt es schon', 'already there'],
  never: ['✗', 'geht nicht', 'not possible'],
}

function show(draft: ImportDraft) {
  const count = (group: ImportItem['group']) =>
    draft.items.filter((item) => item.group === group && ['ready', 'check'].includes(item.verdict)).length
  const wide = Math.min(48, Math.max(0, ...draft.items.map(({ name }) => name.length)))
  for (const { name, others, more, verdict, notes } of draft.items) {
    const [sign, german, translated] = MARKS[verdict]
    const state = german ? ` (${pick(german, translated)})` : ''
    note(`  ${sign} ${(name + (others > 0 ? ` +${others}` : '')).padEnd(wide + 4)} ${more}${state}`)
    for (const text of notes) note(`      ${text}`)
  }
  note('')
  note(
    `Bereit: ${many(count('hosts'), 'Host', 'Hosts')}, ${many(count('streams'), 'Stream', 'Streams')}, ${many(draft.lists.length, 'Zugriffsliste', 'Zugriffslisten')}, ${many(draft.certificates, 'Zertifikat', 'Zertifikate')}`,
    `Ready: ${many(count('hosts'), 'host', 'hosts')}, ${many(count('streams'), 'stream', 'streams')}, ${many(draft.lists.length, 'access list', 'access lists')}, ${many(draft.certificates, 'certificate', 'certificates')}`,
  )
  if (draft.unknown.length > 0)
    note(
      `Diese Namen kennt Fairway hier noch nicht: ${draft.unknown.join(', ')}`,
      `Fairway does not know these names here yet: ${draft.unknown.join(', ')}`,
    )
  return count('hosts') + count('streams')
}

async function bringOver(option?: string, id?: string) {
  if (option === '--take') {
    if (!id) throw new Problem(pick('Nach --take fehlt die Nummer.', 'The number is missing after --take.'))
    const { item } = await ask<Saved<ImportDone>>('POST', `import/${encodeURIComponent(id)}`, { skip: [] })
    return out(
      `Übernommen: ${many(item.hosts, 'Host', 'Hosts')}, ${many(item.streams, 'Stream', 'Streams')}, ${many(item.lists, 'Zugriffsliste', 'Zugriffslisten')}, ${many(item.certificates, 'Zertifikat', 'Zertifikate')}`,
      `Taken over: ${many(item.hosts, 'host', 'hosts')}, ${many(item.streams, 'stream', 'streams')}, ${many(item.lists, 'access list', 'access lists')}, ${many(item.certificates, 'certificate', 'certificates')}`,
    )
  }
  if (process.stdin.isTTY)
    throw new Problem(
      pick(
        'Leite das Archiv oder die Datei database.sqlite hinein, zum Beispiel: fairway import < npm.tar.gz',
        'Pipe the archive or the file database.sqlite in, for example: fairway import < npm.tar.gz',
      ),
    )
  const draft = await ask<ImportDraft>('POST', 'import/file', Readable.toWeb(process.stdin))
  const ready = show(draft)
  if (!process.stdout.isTTY)
    console.log(`id=${ready > 0 ? draft.id : ''}\nports=${draft.ports.join(' ')}\nunknown=${draft.unknown.join(' ')}`)
  else if (ready > 0) out(`Übernehmen mit: fairway import --take ${draft.id}`, `Take it over with: fairway import --take ${draft.id}`)
}

async function save() {
  if (process.stdout.isTTY)
    throw new Problem(
      pick(
        'Leite die Ausgabe in eine Datei um, zum Beispiel: fairway backup > fairway.tar.gz',
        'Redirect the output into a file, for example: fairway backup > fairway.tar.gz',
      ),
    )
  if (!existsSync(database)) await withStore(() => undefined)
  await inside(async (path) => {
    const source = new DatabaseSync(database)
    source.exec('pragma busy_timeout = 5000')
    await backup(source, join(path, 'fairway.db'))
    source.close()
    await tar(['-czf', '-', '-C', path, 'fairway.db'], process.stdout)
  })
}

function examine(path: string) {
  const wrong = new Problem(pick('Darin steckt keine Sicherung von Fairway.', 'This does not contain a backup of Fairway.'))
  if (!existsSync(path)) throw wrong
  let version: number
  try {
    const copy = new DatabaseSync(path)
    const { integrity_check: state } = copy.prepare('pragma integrity_check').get() as { integrity_check: string }
    version = (copy.prepare('pragma user_version').get() as { user_version: number }).user_version
    copy.prepare('select count(*) from hosts').get()
    copy.exec('pragma journal_mode = delete')
    copy.close()
    if (state !== 'ok') throw wrong
  } catch {
    throw wrong
  }
  if (version > STORE_VERSION)
    throw new Problem(
      pick(
        'Die Sicherung kommt aus einer neueren Version. Aktualisiere Fairway zuerst.',
        'The backup comes from a newer version. Update Fairway first.',
      ),
    )
}

async function restore() {
  if (process.stdin.isTTY)
    throw new Problem(
      pick(
        'Leite die Sicherung hinein, zum Beispiel: fairway restore < fairway.tar.gz',
        'Pipe the backup in, for example: fairway restore < fairway.tar.gz',
      ),
    )
  if (await isRunning())
    throw new Problem(
      pick('Halt Fairway zuerst an, sonst überschreibt es den alten Stand.', 'Stop Fairway first, otherwise it overwrites the old state.'),
    )
  await inside(async (path) => {
    await tar(['-xzf', '-', '-C', path, '--no-same-owner', 'fairway.db'])
    const fresh = join(path, 'fairway.db')
    examine(fresh)
    if (existsSync(database)) {
      const old = new DatabaseSync(database)
      old.exec('pragma wal_checkpoint(truncate)')
      old.close()
      renameSync(database, `${database}.vorher`)
    }
    for (const rest of ['-wal', '-shm']) rmSync(database + rest, { force: true })
    renameSync(fresh, database)
  })
  out(
    'Die Sicherung ist eingespielt. Der Stand davor liegt daneben als fairway.db.vorher.',
    'The backup is restored. The state before is next to it as fairway.db.vorher.',
  )
}

const HELP: [command: string, german: string, translated: string][] = [
  ['code', 'Einrichtungscode für den ersten Zugang', 'Setup code for the first account'],
  ['users', 'Alle Zugänge anzeigen', 'List all accounts'],
  [pick('password <E-Mail>', 'password <e-mail>'), 'Ein vergessenes Passwort zurücksetzen', 'Reset a forgotten password'],
  [pick('second <E-Mail>', 'second <e-mail>'), 'Den zweiten Faktor ausschalten', 'Switch off the second factor'],
  ['domain <name>', 'Die Oberfläche unter einer Domain erreichbar machen', 'Make the interface reachable at a domain'],
  [pick('unban [adresse]', 'unban [address]'), 'Gesperrte Adressen zeigen oder eine freigeben', 'Show blocked addresses or release one'],
  ['import < npm.tar.gz', 'Einen NginxProxyManager einlesen', 'Read an NginxProxyManager'],
  ['backup > fairway.tar.gz', 'Alle Daten sichern', 'Back up all data'],
  ['restore < fairway.tar.gz', 'Eine Sicherung einspielen', 'Restore a backup'],
  ['version', 'Version anzeigen', 'Show the version'],
]

const COMMANDS: Record<string, (...args: string[]) => unknown> = {
  code: showCode,
  users: listUsers,
  password: resetPassword,
  second: dropSecond,
  domain: openDoor,
  unban: release,
  import: bringOver,
  backup: save,
  restore,
  version: () => console.log(manifest.version),
  help: () => HELP.forEach(([command, german, translated]) => console.log(`  fairway ${command.padEnd(28)}${pick(german, translated)}`)),
}

const [name = 'help', ...args] = process.argv.slice(2)
const command = COMMANDS[name.replace(/^-+/, '')]
try {
  if (!command)
    throw new Problem(
      pick(
        `Den Befehl ${name} gibt es nicht. Alle Befehle zeigt: fairway help`,
        `There is no command ${name}. List all commands with: fairway help`,
      ),
    )
  await command(...args)
} catch (error) {
  console.error(error instanceof Problem ? error.message : error)
  process.exitCode = 1
}
