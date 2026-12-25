const missing = (name: string) => Object.assign(new Error(`${name} gibt es in der Demo nicht`), { code: 'ENOENT' })

export const availableParallelism = () => 4
export const readdirSync = (): string[] => []
export const statfs = (path: string) => Promise.reject(missing(path))
export const existsSync = () => false
export const mkdirSync = () => undefined
export const openSync = () => 0
export const closeSync = () => undefined
export const chmodSync = () => undefined
export const readFile = (path: string) => Promise.reject(missing(path))

export function readFileSync(path: string): string {
  if (path.startsWith('/proc/')) return 'VmRSS:     41208 kB\n'
  throw missing(path)
}

export const lookup = (name: string) => Promise.reject(missing(name))
export const reverse = (address: string) => Promise.reject(missing(address))

export const setTimeout = (ms: number) => new Promise<void>((done) => globalThis.setTimeout(done, ms))

export const serveStatic = () => (_: unknown, next: () => Promise<void>) => next()
