import { execFile, execFileSync } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { join } from 'node:path'
import { setTimeout as pause } from 'node:timers/promises'
import type { Live } from '../../shared/types.ts'
import { configText, listText, MAPS, mapText, samePlan, sameShape, type MapName, type Plan } from './plan.ts'
import { ask, portions } from './socket.ts'

const PATIENCE = 10 * 60 * 1000
const OLDEST = '3.4'

export class ProxyError extends Error {}

export interface EngineOptions {
  folder: string
  program: string
  quiet?: boolean
}

function write(path: string, content: string) {
  if (existsSync(path) && readFileSync(path, 'utf8') === content) return
  writeFileSync(`${path}.neu`, content, { mode: 0o600 })
  renameSync(`${path}.neu`, path)
}

const alerts = (text: string) =>
  text
    .split('\n')
    .filter((line) => line.startsWith('[ALERT]'))
    .map((line) => line.replace(/^\[ALERT\]\s+\(\d+\) : /, ''))

export function explain(text: string): string {
  const [, reason, port] = /cannot (?:bind|create)[^(]*\(([^)]+)\) for \[.*?(\d+)\]/.exec(text) ?? []
  if (reason === 'Permission denied') return `Fairway darf Port ${port} nicht öffnen`
  if (reason === 'Address already in use') return `Port ${port} ist schon von einem anderen Programm belegt`
  return alerts(text)[0] ?? 'HAProxy hat die Einstellungen nicht angenommen'
}

export function proxyVersion(program: string): string | null {
  try {
    return /^HAProxy version (\S+?)[-\s]/.exec(execFileSync(program, ['-v'], { encoding: 'utf8' }))?.[1] ?? null
  } catch {
    return null
  }
}

export function recentEnough(version: string | null): boolean {
  const [major = 0, minor = 0] = (version ?? '').split('.').map(Number)
  const [oldestMajor = 0, oldestMinor = 0] = OLDEST.split('.').map(Number)
  return major > oldestMajor || (major === oldestMajor && minor >= oldestMinor)
}

export class Engine extends EventEmitter<{ change: [Live] }> {
  readonly folder: string
  private readonly program: string
  private readonly quiet: boolean
  private running: Plan | null = null
  private retired = new Map<string, number>()
  private queue: Promise<unknown> = Promise.resolve()
  private stopping = false
  private watch: NodeJS.Timeout | undefined
  private rounds = 0

  constructor({ folder, program, quiet = false }: EngineOptions) {
    super()
    this.folder = folder
    this.program = program
    this.quiet = quiet
    for (const part of ['maps', 'certificates', 'pages']) mkdirSync(this.at(part), { recursive: true, mode: 0o700 })
  }

  at(...parts: string[]) {
    return join(this.folder, ...parts)
  }

  ask(command: string, timeout?: number) {
    return ask(this.at('admin.sock'), command, timeout)
  }

  async askOld(command: string): Promise<string[]> {
    const master = this.at('master.sock')
    const list = await ask(master, 'show proc')
    const old = [...(/^# old workers\n([\s\S]*?)(?:^#|(?![\s\S]))/m.exec(list)?.[1] ?? '').matchAll(/^(\d+)\s+worker/gm)]
    return Promise.all(old.map(([, id]) => ask(master, `@!${id} ${command}`).catch(() => '')))
  }

  version(): string | null {
    return proxyVersion(this.program)
  }

  library(): string | null {
    try {
      const text = execFileSync(this.program, ['-vv'], { encoding: 'utf8' })
      return /^Running on SSL library version : (.+)$/m.exec(text)?.[1]?.trim() ?? null
    } catch {
      return null
    }
  }

  async alive(): Promise<boolean> {
    return this.ask('show version', 2000).then(
      (answer) => answer !== '',
      () => false,
    )
  }

  apply(plan: Plan): Promise<Live> {
    return this.inLine(() => this.switchTo(plan))
  }

  async stop() {
    this.stopping = true
    clearInterval(this.watch)
    await this.queue
    const master = this.master()
    if (master === null) return
    process.kill(master, 'SIGTERM')
    for (let round = 0; round < 100 && this.master() !== null; round++) await pause(50)
  }

  private inLine<T>(work: () => Promise<T>): Promise<T> {
    const result = this.queue.then(work)
    this.queue = result.catch(() => undefined)
    return result
  }

  private master(): number | null {
    try {
      const id = Number(readFileSync(this.at('haproxy.pid'), 'utf8').split('\n')[0])
      if (!Number.isInteger(id) || id <= 1) return null
      process.kill(id, 0)
      const calls = `/proc/${id}/cmdline`
      return !existsSync('/proc/self') || readFileSync(calls, 'utf8').includes(this.at('haproxy.cfg')) ? id : null
    } catch {
      return null
    }
  }

  private async switchTo(plan: Plan): Promise<Live> {
    const started = performance.now()
    const before = this.running
    if (before && this.master() !== null && samePlan(before, plan)) return { ms: 0, reloaded: false }
    let reloaded = before === null || !sameShape(before, plan) || this.master() === null
    this.save(plan)
    if (before && !reloaded) {
      await this.change(before, plan).catch((error: Error) => {
        if (!this.quiet) console.error(`Änderung im Betrieb gescheitert, HAProxy lädt neu: ${error.message}`)
        reloaded = true
      })
    }
    if (reloaded) {
      this.running = null
      try {
        await (this.master() === null ? this.launch() : this.reload())
      } catch (error) {
        if (before) this.save(before)
        throw error
      }
      this.retired.clear()
    }
    this.running = plan
    for (const file of before?.certificates.keys() ?? [])
      if (!plan.certificates.has(file)) rmSync(this.at('certificates', file), { force: true })
    for (const file of readdirSync(this.at('pages'))) if (!plan.pages.has(file)) rmSync(this.at('pages', file), { force: true })
    this.watch ??= setInterval(() => void this.inLine(() => this.look()), 500).unref()
    const live = { ms: performance.now() - started, reloaded }
    this.emit('change', live)
    return live
  }

  save(plan: Plan) {
    for (const [file, { pem }] of plan.certificates) write(this.at('certificates', file), pem)
    for (const [file, content] of plan.pages) write(this.at('pages', file), content)
    for (const name of MAPS) write(this.at('maps', `${name}.map`), mapText(plan.maps[name]))
    write(this.at('certificates.list'), listText(this.folder, plan.certificates))
    write(this.at('haproxy.cfg'), configText(plan))
  }

  private async launch() {
    const command = ['-W', '-D', '-p', this.at('haproxy.pid'), '-S', `${this.at('master.sock')},mode,600`, '-f', this.at('haproxy.cfg')]
    await new Promise<void>((resolve, reject) =>
      execFile(this.program, command, { cwd: this.folder }, (error, _, messages) => {
        if (!error) resolve()
        else if (error.code === 'ENOENT')
          reject(new ProxyError(`HAProxy fehlt. Installier es oder setz HAPROXY_BIN, gesucht wurde ${this.program}`))
        else {
          const version = this.version()
          reject(
            new ProxyError(
              recentEnough(version) ? explain(messages) : `HAProxy ${version} ist zu alt. Fairway braucht ${OLDEST} oder neuer`,
            ),
          )
        }
      }),
    )
    for (let round = 0; round < 200; round++) {
      if (await this.alive()) return
      await pause(25)
    }
    throw new ProxyError('HAProxy startet nicht')
  }

  private async look() {
    if (this.stopping) return
    if (this.master() === null && this.running) {
      console.error('HAProxy hat sich beendet und startet neu')
      await this.launch().catch((error: Error) => console.error(error.message))
      this.retired.clear()
      return
    }
    if (++this.rounds % 4 === 0) await this.sweep()
  }

  private async reload() {
    const answer = await ask(this.at('master.sock'), 'reload', 60_000)
    if (!answer.startsWith('Success=1')) throw new ProxyError(explain(answer))
  }

  private async expect(command: string, wanted: RegExp) {
    const answer = await this.ask(command)
    if (!wanted.test(answer))
      throw new Error(answer.split('\n').find(Boolean) ?? `Unerwartete Antwort auf ${command.split(' ', 2).join(' ')}`)
  }

  private async change(before: Plan, plan: Plan) {
    await this.changeCertificates(before, plan)
    for (const [name, line] of plan.servers) {
      if (before.servers.has(name)) continue
      if (this.retired.has(name)) await this.expect(`set server ${name} state ready`, /^$/)
      else await this.expect(`add server ${name} ${line}`, /New server registered/)
      this.retired.delete(name)
      await this.expect(`enable server ${name}; enable health ${name}`, /^\s*$/)
    }
    for (const name of MAPS) await this.changeMap(name, before, plan)
    for (const name of before.servers.keys()) {
      if (plan.servers.has(name)) continue
      await this.expect(`set server ${name} state maint`, /^$/)
      this.retired.set(name, Date.now())
    }
  }

  private async changeMap(name: MapName, before: Plan, plan: Plan) {
    const text = mapText(plan.maps[name])
    if (text === mapText(before.maps[name])) return
    const file = this.at('maps', `${name}.map`)
    const version = /(\d+)\s*$/.exec(await this.ask(`prepare map ${file}`))?.[1]
    if (!version) throw new Error(`Die Karte ${name} lässt sich nicht vorbereiten`)
    for (const part of portions(text.split('\n').filter(Boolean))) await this.expect(`add map @${version} ${file} <<\n${part}`, /^$/)
    await this.expect(`commit map @${version} ${file}`, /^$/)
  }

  private async changeCertificates(before: Plan, plan: Plan) {
    const list = this.at('certificates.list')
    for (const [file, next] of plan.certificates) {
      const path = this.at('certificates', file)
      const last = before.certificates.get(file)
      const listed = (last?.names.length ?? 0) > 0
      const sameNames = last?.names.join(' ') === next.names.join(' ')
      if (!last) await this.expect(`new ssl cert ${path}`, /New empty certificate store/)
      if (last?.pem !== next.pem) {
        await this.expect(`set ssl cert ${path} <<\n${next.pem.replace(/\n{2,}/g, '\n').trim()}\n`, /Transaction (?:created|updated)/)
        await this.expect(`commit ssl cert ${path}`, /Success/)
      }
      if (listed && !sameNames) await this.expect(`del ssl crt-list ${list} ${path}`, /deleted/)
      if (next.names.length > 0 && !(listed && sameNames))
        await this.expect(`add ssl crt-list ${list} <<\n${path} ${next.names.join(' ')}\n`, /Success/)
    }
    for (const [file, { names }] of before.certificates) {
      if (plan.certificates.has(file)) continue
      const path = this.at('certificates', file)
      if (names.length > 0) await this.expect(`del ssl crt-list ${list} ${path}`, /deleted/)
      await this.expect(`del ssl cert ${path}`, /deleted/)
    }
  }

  private async sweep() {
    for (const [name, since] of this.retired) {
      const late = Date.now() - since > PATIENCE ? `shutdown sessions server ${name}; ` : ''
      const answer = await this.ask(`${late}del server ${name}`).catch(() => '')
      if (/deleted|No such server/i.test(answer)) this.retired.delete(name)
    }
  }
}

export const hasIpv6 = () =>
  new Promise<boolean>((resolve) => {
    const server = createServer()
    server.once('error', () => resolve(false))
    server.listen({ host: '::', port: 0, ipv6Only: true }, () => server.close(() => resolve(true)))
  })

export function hotMemory(): number {
  const MEGABYTE = 1024 * 1024
  try {
    const size = Number(/^(\d+)K/.exec(readFileSync('/sys/devices/system/cpu/cpu0/cache/index2/size', 'utf8'))?.[1])
    return Math.min(4 * MEGABYTE, Math.max(MEGABYTE, size * 1024 * 2)) || MEGABYTE
  } catch {
    return MEGABYTE
  }
}
