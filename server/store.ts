import { randomBytes } from 'node:crypto'
import { chmodSync, closeSync, mkdirSync, openSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import type { Settings } from '../shared/types.ts'
import { DEFAULT_LOOK } from './proxy/pages.ts'

const STEPS = [
  `create table users (
    id integer primary key,
    name text not null,
    email text not null unique collate nocase,
    password text not null,
    role text not null,
    created_at integer not null,
    last_seen integer
  ) strict;
  create table sessions (
    id text primary key,
    user_id integer not null references users(id) on delete cascade,
    expires_at integer not null
  ) strict, without rowid;
  create table access (
    id integer primary key autoincrement,
    slot integer not null unique,
    name text not null,
    mode text not null,
    networks text not null,
    forward_login integer not null,
    created_at integer not null
  ) strict;
  create table logins (
    access_id integer not null references access(id) on delete cascade,
    name text not null,
    hash text not null,
    primary key (access_id, name)
  ) strict, without rowid;
  create table hosts (
    id integer primary key autoincrement,
    data text not null,
    access_id integer references access(id),
    enabled integer not null,
    created_at integer not null,
    changed_at integer not null
  ) strict;
  create table domains (
    name text primary key,
    host_id integer not null references hosts(id) on delete cascade
  ) strict, without rowid;
  create table streams (
    id integer primary key autoincrement,
    name text not null,
    port integer not null unique,
    host text not null,
    target_port integer not null,
    enabled integer not null,
    created_at integer not null
  ) strict;
  create table certificates (
    id integer primary key autoincrement,
    kind text not null,
    domains text not null,
    chain text,
    key text,
    issuer text,
    starts_at integer,
    expires_at integer,
    error text,
    next_try integer,
    failures integer not null default 0,
    created_at integer not null
  ) strict;
  create table settings (name text primary key, value text not null) strict, without rowid;
  create table events (
    id integer primary key,
    at integer not null,
    user text not null,
    action text not null,
    subject text not null,
    detail text not null
  ) strict;
  create table traffic (
    host_id integer not null,
    span integer not null,
    at integer not null,
    good integer not null,
    refused integer not null,
    failed integer not null,
    bytes integer not null,
    ms integer not null,
    primary key (span, at, host_id)
  ) strict, without rowid;
  create table measures (
    id integer primary key,
    at integer not null,
    kind text not null,
    rate real not null,
    p50 real not null,
    p99 real not null,
    cost real not null,
    errors integer not null
  ) strict;`,
  `create table bans (
    network text primary key,
    reason text not null,
    detail text not null,
    since integer not null,
    until integer
  ) strict, without rowid;
  create table crawlers (
    address text primary key,
    engine text not null,
    genuine integer not null,
    at integer not null
  ) strict, without rowid;
  create table refusals (
    at integer not null,
    host_id integer not null,
    reason text not null,
    count integer not null,
    primary key (at, host_id, reason)
  ) strict, without rowid;`,
  `alter table users add column second text;
  alter table users add column second_step integer not null default 0;
  alter table sessions add column created_at integer not null default 0;
  alter table sessions add column seen_at integer not null default 0;
  alter table sessions add column confirmed_at integer not null default 0;
  alter table sessions add column agent text not null default '';
  alter table sessions add column address text not null default '';
  alter table sessions add column way text not null default '';
  create table passkeys (
    id text primary key,
    user_id integer not null references users(id) on delete cascade,
    name text not null,
    key text not null,
    counter integer not null,
    transports text not null,
    created_at integer not null,
    used_at integer
  ) strict, without rowid;
  create table codes (
    user_id integer not null references users(id) on delete cascade,
    hash text not null,
    primary key (user_id, hash)
  ) strict, without rowid;
  create table providers (
    id integer primary key autoincrement,
    kind text not null,
    name text not null,
    issuer text not null,
    client_id text not null,
    client_secret text not null,
    by_email integer not null,
    enabled integer not null,
    created_at integer not null
  ) strict;
  create table identities (
    provider_id integer not null references providers(id) on delete cascade,
    subject text not null,
    user_id integer not null references users(id) on delete cascade,
    label text not null,
    created_at integer not null,
    primary key (provider_id, subject)
  ) strict, without rowid;
  create table templates (
    id integer primary key autoincrement,
    name text not null unique collate nocase,
    data text not null,
    created_at integer not null
  ) strict;
  create table machine (
    span integer not null,
    at integer not null,
    samples integer not null,
    cpu real not null,
    top real not null,
    memory real not null,
    disk real not null,
    received integer not null,
    sent integer not null,
    primary key (span, at)
  ) strict, without rowid;
  update settings set value = json_set(
    json_remove(value, '$.watchRequests'), '$.log', case json_extract(value, '$.watchRequests') when 0 then 'off' else 'full' end
  ) where name = 'settings';`,
]

export const STORE_VERSION = STEPS.length

export const DEFAULT_SETTINGS: Settings = {
  fallback: 'page',
  fallbackUrl: '',
  email: '',
  staging: false,
  http3: false,
  compress: true,
  log: 'full',
  trusted: [],
  alarm: false,
  banAfter: 10,
  banMinutes: 60,
  friends: [],
  bots: [],
  warnCpu: 90,
  warnMemory: 95,
  warnDisk: 90,
  look: DEFAULT_LOOK,
}

export type Store = ReturnType<typeof openStore>

export function openStore(path: string) {
  if (path !== ':memory:') {
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 })
    closeSync(openSync(path, 'a', 0o600))
    chmodSync(path, 0o600)
  }
  const database = new DatabaseSync(path)
  database.exec('pragma journal_mode = wal; pragma synchronous = normal; pragma foreign_keys = on; pragma busy_timeout = 5000')
  const done = (database.prepare('pragma user_version').get() as { user_version: number }).user_version
  STEPS.slice(done).forEach((step, index) => {
    database.exec(`begin; ${step} pragma user_version = ${done + index + 1}; commit`)
  })

  const prepared = new Map<string, ReturnType<DatabaseSync['prepare']>>()
  const statement = (sql: string) => {
    const known = prepared.get(sql) ?? database.prepare(sql)
    prepared.set(sql, known)
    return known
  }
  const all = <T>(sql: string, ...values: SQLInputValue[]) => statement(sql).all(...values) as T[]
  const one = <T>(sql: string, ...values: SQLInputValue[]) => (statement(sql).get(...values) as T | undefined) ?? null
  const run = (sql: string, ...values: SQLInputValue[]) => {
    const { changes, lastInsertRowid } = statement(sql).run(...values)
    return { changes: Number(changes), id: Number(lastInsertRowid) }
  }

  const secret = (name: string, make: () => string) => {
    const known = one<{ value: string }>('select value from settings where name = ?', name)
    if (known) return known.value
    const value = make()
    run('insert into settings (name, value) values (?, ?)', name, value)
    return value
  }

  return {
    all,
    one,
    run,
    exec: (sql: string) => database.exec(sql),
    close: () => database.close(),
    loginKey: secret('loginKey', () => randomBytes(32).toString('base64')),
    passKey: secret('passKey', () => randomBytes(32).toString('base64')),
    cliKey: secret('cliKey', () => randomBytes(32).toString('base64url')),
    setupCode: () => secret('setupCode', () => randomBytes(5).toString('hex').toUpperCase()),
    probeName: `probe-${secret('probe', () => randomBytes(12).toString('hex'))}.fairway.internal`,
    secret,
    known: (name: string) => one<{ value: string }>('select value from settings where name = ?', name)?.value ?? null,
    keep(name: string, value: string | null) {
      if (value === null) run('delete from settings where name = ?', name)
      else run('insert into settings (name, value) values (?, ?) on conflict (name) do update set value = excluded.value', name, value)
    },
    settings(): Settings {
      const saved = one<{ value: string }>("select value from settings where name = 'settings'")
      const known = saved ? (JSON.parse(saved.value) as Partial<Settings>) : {}
      return { ...DEFAULT_SETTINGS, ...known, look: { ...DEFAULT_SETTINGS.look, ...known.look } }
    },
    saveSettings(settings: Settings) {
      run(
        "insert into settings (name, value) values ('settings', ?) on conflict (name) do update set value = excluded.value",
        JSON.stringify(settings),
      )
    },
    note(user: string, action: string, subject: string, detail = '') {
      run('insert into events (at, user, action, subject, detail) values (?, ?, ?, ?, ?)', Date.now(), user, action, subject, detail)
      run('delete from events where id <= (select max(id) from events) - 5000')
    },
  }
}
