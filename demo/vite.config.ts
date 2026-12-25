import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { fontLicences, LICENCES } from '../web/licences.ts'

const project = resolve(import.meta.dirname, '..')
const shim = (name: string) => resolve(import.meta.dirname, 'src/shims', name)
const { version } = JSON.parse(readFileSync(resolve(project, 'package.json'), 'utf8')) as { version: string }
const sqlite = createRequire(import.meta.url).resolve('sql.js/dist/sql-wasm.wasm')

const SHIMS: Record<string, string> = {
  [resolve(project, 'server/proxy/engine.ts')]: shim('engine.ts'),
  [resolve(project, 'server/measure.ts')]: shim('measure.ts'),
  [resolve(project, 'server/acme.ts')]: shim('acme.ts'),
  [resolve(project, 'server/import/address.ts')]: shim('address.ts'),
  [resolve(project, 'web/src/lib/preview.ts')]: shim('preview.ts'),
}
const MODULES: Record<string, string> = {
  'node:crypto': shim('crypto.ts'),
  'node:dns/promises': shim('system.ts'),
  'node:fs': shim('system.ts'),
  'node:fs/promises': shim('system.ts'),
  'node:net': shim('net.ts'),
  'node:os': shim('system.ts'),
  'node:path': shim('path.ts'),
  'node:sqlite': shim('sqlite.ts'),
  'node:timers/promises': shim('system.ts'),
  'node:url': shim('net.ts'),
  '@hono/node-server/serve-static': shim('system.ts'),
  'hono/cookie': shim('cookie.ts'),
  '@simplewebauthn/server': shim('passkeys.ts'),
}

export default defineConfig({
  root: import.meta.dirname,
  base: './',
  define: { __VERSION__: JSON.stringify(version) },
  plugins: [
    {
      name: 'browser-parts',
      enforce: 'pre',
      resolveId(source: string, importer: string | undefined) {
        if (MODULES[source]) return MODULES[source]
        if (source.startsWith('.') && importer) return SHIMS[resolve(dirname(importer), source)] ?? null
        return null
      },
    },
    react(),
    tailwindcss(),
    fontLicences(),
    {
      name: 'sqlite',
      generateBundle() {
        this.emitFile({ type: 'asset', fileName: 'sqlite.wasm', source: readFileSync(sqlite) })
      },
      configureServer(server) {
        server.middlewares.use('/sqlite.wasm', (_, response) => {
          response.setHeader('content-type', 'application/wasm').end(readFileSync(sqlite))
        })
      },
    },
    {
      name: 'classic-script',
      enforce: 'post',
      transformIndexHtml: {
        order: 'post',
        handler: (html: string, { bundle }) => {
          const app = bundle?.['app.js']
          const mark = createHash('sha256')
            .update(app?.type === 'chunk' ? app.code : '')
            .digest('hex')
            .slice(0, 8)
          return html
            .replace(/\s*<script type="module"[^>]*><\/script>/, '')
            .replace(/<link rel="stylesheet" crossorigin/, '<link rel="stylesheet"')
            .replace('</body>', `  <script src="app.js?v=${mark}"></script>\n  </body>`)
        },
      },
    },
  ],
  resolve: { alias: { '@': resolve(project, 'web/src'), '@shared': resolve(project, 'shared') } },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    license: LICENCES,
    target: 'es2024',
    assetsInlineLimit: 0,
    modulePreload: false,
    chunkSizeWarningLimit: 2000,
    rolldownOptions: {
      transform: { define: { 'import.meta': '{}' } },
      output: {
        format: 'iife',
        codeSplitting: false,
        entryFileNames: 'app.js',
        assetFileNames: (asset) => (asset.names[0]?.endsWith('.css') ? 'app.css' : 'fonts/[name][extname]'),
      },
    },
  },
})
