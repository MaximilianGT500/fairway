import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import type { Plugin } from 'vite'

const { resolve } = createRequire(import.meta.url)
const FONTS = ['@fontsource-variable/geist', '@fontsource-variable/geist-mono']

export const LICENCES = { fileName: 'lizenzen.md' }

export const fontLicences = (): Plugin => ({
  name: 'font-licences',
  apply: 'build',
  generateBundle() {
    const texts = FONTS.map(
      (name) => `${name}\n\n${readFileSync(join(dirname(resolve(`${name}/package.json`)), 'LICENSE'), 'utf8').trim()}\n`,
    )
    this.emitFile({ type: 'asset', fileName: 'schriften.txt', source: texts.join('\n') })
  },
})
