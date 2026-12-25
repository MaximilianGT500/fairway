import start, { type Database, type SqlJsStatic, type SqlValue } from 'sql.js'

export type SQLInputValue = SqlValue

let library: SqlJsStatic

export async function loadSqlite() {
  library = await start({ locateFile: () => new URL('sqlite.wasm', document.baseURI).href })
}

export class DatabaseSync {
  #database: Database = new library.Database()

  exec(sql: string) {
    this.#database.run(sql)
  }

  prepare(sql: string) {
    const database = this.#database
    const statement = database.prepare(sql)
    const read = (values: SqlValue[], most: number) => {
      statement.bind(values)
      const rows: Record<string, SqlValue>[] = []
      while (rows.length < most && statement.step()) rows.push(statement.getAsObject())
      statement.reset()
      return rows
    }
    return {
      all: (...values: SqlValue[]) => read(values, Infinity),
      get: (...values: SqlValue[]) => read(values, 1)[0],
      run(...values: SqlValue[]) {
        statement.run(values)
        return {
          changes: database.getRowsModified(),
          lastInsertRowid: Number(database.exec('select last_insert_rowid()')[0]?.values[0]?.[0]),
        }
      },
    }
  }

  deserialize(bytes: Uint8Array) {
    this.#database.close()
    this.#database = new library.Database(bytes)
  }

  close() {
    this.#database.close()
  }
}
