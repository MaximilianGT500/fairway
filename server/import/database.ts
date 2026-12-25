import { DatabaseSync } from 'node:sqlite'
import { ImportError, understand, type Found, type Pems, type Rows } from './found.ts'

type Row = Record<string, unknown>

function rowsOf(database: DatabaseSync): Rows {
  database.exec('pragma trusted_schema = off; pragma query_only = on')
  const all = (sql: string) => database.prepare(sql).all() as Row[]
  const tables = new Set(all("select name from sqlite_schema where type = 'table'").map(({ name }) => name))
  if (!tables.has('proxy_host')) throw new ImportError('In dieser Datenbank stehen keine Hosts vom NginxProxyManager')
  const kept = (table: string) => (tables.has(table) ? all(`select * from ${table} where is_deleted = 0 order by id`) : [])
  const parts = (table: string) => (tables.has(table) ? all(`select * from ${table} order by id`) : [])
  const people = parts('access_list_auth')
  const networks = parts('access_list_client')
  return {
    proxy_host: kept('proxy_host'),
    redirection_host: kept('redirection_host'),
    dead_host: kept('dead_host'),
    stream: kept('stream'),
    access_list: kept('access_list').map((list) => ({
      ...list,
      items: people.filter(({ access_list_id }) => access_list_id === list.id),
      clients: networks.filter(({ access_list_id }) => access_list_id === list.id),
    })),
    certificate: kept('certificate'),
    setting: parts('setting'),
  }
}

export function readDatabase(bytes: Uint8Array, pems?: Pems): Found {
  const database = new DatabaseSync(':memory:')
  try {
    database.deserialize(bytes)
    return understand(rowsOf(database), pems)
  } catch (error) {
    if (error instanceof ImportError) throw error
    throw new ImportError('Die Datenbank ist nicht lesbar. Nimm die Datei database.sqlite aus dem Datenordner des NginxProxyManagers')
  } finally {
    database.close()
  }
}
