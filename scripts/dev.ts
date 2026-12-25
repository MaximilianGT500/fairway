import { spawn } from 'node:child_process'
import { resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const run = (...args: string[]) => spawn(process.execPath, args, { cwd: root, stdio: 'inherit' })

const children = [
  run('--env-file-if-exists=.env', '--watch', 'server/index.ts', ...process.argv.slice(2)),
  run('node_modules/vite/bin/vite.js'),
]

const stop = () => children.forEach((child) => child.kill())
process.on('SIGINT', stop)
process.on('SIGTERM', stop)
for (const child of children) child.on('exit', stop)
