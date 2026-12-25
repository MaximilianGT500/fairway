import { DatabaseSync } from 'node:sqlite'
import { gzipSync } from 'node:zlib'
import { selfSigned } from '../server/der.ts'

const SCHEMA = `
  create table proxy_host (id integer primary key autoincrement, is_deleted integer not null default 0, domain_names json not null,
    forward_host varchar(255) not null, forward_port integer not null, access_list_id integer not null default 0,
    certificate_id integer not null default 0, ssl_forced integer not null default 0, caching_enabled integer not null default 0,
    block_exploits integer not null default 0, advanced_config text not null default '', meta json not null default '{}',
    allow_websocket_upgrade integer not null default 0, http2_support integer not null default 0,
    forward_scheme varchar(255) not null default 'http', enabled integer not null default 1, locations json,
    hsts_enabled integer not null default 0, hsts_subdomains integer not null default 0, trust_forwarded_proto tinyint not null default 0);
  create table redirection_host (id integer primary key autoincrement, is_deleted integer not null default 0, domain_names json not null,
    forward_domain_name varchar(255) not null, preserve_path integer not null default 0, certificate_id integer not null default 0,
    ssl_forced integer not null default 0, advanced_config text not null default '', enabled integer not null default 1,
    hsts_enabled integer not null default 0, hsts_subdomains integer not null default 0,
    forward_scheme varchar(255) not null default 'auto', forward_http_code integer not null default 302);
  create table dead_host (id integer primary key autoincrement, is_deleted integer not null default 0, domain_names json not null,
    certificate_id integer not null default 0, ssl_forced integer not null default 0, advanced_config text not null default '',
    enabled integer not null default 1, hsts_enabled integer not null default 0, hsts_subdomains integer not null default 0);
  create table stream (id integer primary key autoincrement, is_deleted integer not null default 0, incoming_port integer not null,
    forwarding_host varchar(255) not null, forwarding_port integer not null, tcp_forwarding integer not null default 0,
    udp_forwarding integer not null default 0, enabled integer not null default 1, certificate_id integer not null default 0);
  create table access_list (id integer primary key autoincrement, is_deleted integer not null default 0, name varchar(255) not null,
    satisfy_any integer not null default 0, pass_auth integer not null default 1);
  create table access_list_auth (id integer primary key autoincrement, access_list_id integer not null, username varchar(255) not null,
    password varchar(255) not null);
  create table access_list_client (id integer primary key autoincrement, access_list_id integer not null, address varchar(255) not null,
    directive varchar(255) not null);
  create table certificate (id integer primary key autoincrement, is_deleted integer not null default 0, provider varchar(255) not null,
    nice_name varchar(255) not null default '', domain_names json not null, meta json not null);
  create table setting (id varchar(255) primary key, value varchar(255) not null, meta json not null);`

type Row = Record<string, string | number | null>

export const pair = (domains: string[], days = 90) => {
  const [chain = '', key = ''] = selfSigned(domains, days).split(/(?=-----BEGIN PRIVATE KEY-----)/)
  return { chain, key }
}

export function oldDatabase(tables: Record<string, Row[]>): Buffer {
  const database = new DatabaseSync(':memory:')
  database.exec(SCHEMA)
  for (const [table, rows] of Object.entries(tables))
    for (const row of rows)
      database
        .prepare(
          `insert into ${table} (${Object.keys(row).join(', ')}) values (${Object.keys(row)
            .map(() => '?')
            .join(', ')})`,
        )
        .run(...Object.values(row))
  const bytes = Buffer.from(database.serialize())
  database.close()
  return bytes
}

export const oldProxy = (domains: string[], host: string, port: number, more: Row = {}): Row => ({
  domain_names: JSON.stringify(domains),
  forward_host: host,
  forward_port: port,
  ...more,
})

export function tarOf(entries: { name: string; content?: Buffer | string; link?: string; hard?: string }[], packed = true): Buffer {
  const blocks = entries.flatMap(({ name, content = '', link, hard }) => {
    const body = Buffer.from(content)
    const header = Buffer.alloc(512)
    header.write(name, 0)
    header.write('0000600\0', 100)
    header.write(`${body.length.toString(8).padStart(11, '0')}\0`, 124)
    header.write('        ', 148)
    header.write(link ? '2' : hard ? '1' : '0', 156)
    header.write(link ?? hard ?? '', 157)
    header.write('ustar\u000000', 257)
    header.write(
      `${header
        .reduce((sum, value) => sum + value, 0)
        .toString(8)
        .padStart(6, '0')}\0 `,
      148,
    )
    return [header, body, Buffer.alloc((512 - (body.length % 512)) % 512)]
  })
  const tar = Buffer.concat([...blocks, Buffer.alloc(1024)])
  return packed ? gzipSync(tar) : tar
}
