import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { test } from 'node:test'
import { checkPassword, createAuth, hashPassword } from '../server/auth.ts'
import { openStore } from '../server/store.ts'

test('Passwörter werden gesalzen gespeichert und richtig geprüft', async () => {
  const [one, two] = await Promise.all([hashPassword('lang-genug-1'), hashPassword('lang-genug-1')])
  assert.notEqual(one, two)
  assert.ok(await checkPassword('lang-genug-1', one))
  assert.ok(!(await checkPassword('lang-genug-2', one)))
})

test('nach fünf Fehlversuchen wird gewartet, und zwar immer länger', () => {
  let now = 1_000_000
  const auth = createAuth(openStore(':memory:'), () => now)
  for (let round = 0; round < 4; round++) auth.missed(['emi'])
  assert.equal(auth.wait(['emi']), 0)
  auth.missed(['emi'])
  assert.equal(auth.wait(['emi']), 2)
  auth.missed(['emi'])
  assert.equal(auth.wait(['emi']), 4)
  for (let round = 0; round < 10; round++) auth.missed(['emi'])
  assert.equal(auth.wait(['emi']), 30)
  assert.equal(auth.wait(['mia']), 0)
  now += 30_000
  assert.equal(auth.wait(['emi']), 0)
  auth.passed(['emi'])
  auth.missed(['emi'])
  assert.equal(auth.wait(['emi']), 0)
})

test('Sitzungen laufen ab, lassen sich beenden und liegen nie im Klartext', async () => {
  let now = 1_000_000
  const store = openStore(':memory:')
  const auth = createAuth(store, () => now)
  const { id } = store.run(
    "insert into users (name, email, password, role, created_at) values ('Emi', 'emi@example.com', ?, 'admin', 0)",
    await hashPassword('lang-genug-1'),
  )
  const user = (await auth.verify('EMI@example.com', 'lang-genug-1'))!
  assert.equal(user.id, id)
  assert.equal(await auth.verify('emi@example.com', 'falsch'), null)
  assert.equal(await auth.verify('lea@example.com', 'lang-genug-1'), null)
  const [first, second] = [auth.open(user), auth.open(user)]
  assert.equal(auth.read(first.token)?.name, 'Emi')
  assert.ok(!JSON.stringify(store.all('select * from sessions')).includes(first.token))
  auth.closeAll(id, second.token)
  assert.equal(auth.read(first.token), null)
  assert.equal(auth.read(second.token)?.name, 'Emi')
  now += 31 * 24 * 60 * 60 * 1000
  assert.equal(auth.read(second.token), null)
})

test('die Datenbank ist nur für den eigenen Benutzer lesbar', (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'fw-'))
  const store = openStore(join(folder, 'fairway.db'))
  t.after(() => {
    store.close()
    rmSync(folder, { recursive: true, force: true })
  })
  store.note('Emi', 'Angemeldet', 'Emi')
  const files = readdirSync(folder)
  assert.deepEqual(files.toSorted(), ['fairway.db', 'fairway.db-shm', 'fairway.db-wal'])
  for (const file of files) assert.equal(statSync(join(folder, file)).mode & 0o777, 0o600, file)
})
