import { resolve } from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { fontLicences, LICENCES } from './web/licences.ts'

const root = resolve(import.meta.dirname, 'web')
const server = `http://127.0.0.1:${process.env.PORT ?? 8098}`

export default defineConfig({
  root,
  plugins: [react(), tailwindcss(), fontLicences()],
  resolve: {
    alias: {
      '@': resolve(root, 'src'),
      '@shared': resolve(import.meta.dirname, 'shared'),
    },
  },
  build: {
    outDir: resolve(import.meta.dirname, 'dist'),
    emptyOutDir: true,
    license: LICENCES,
    target: 'es2024',
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'react', test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/, priority: 2 },
            { name: 'bausteine', test: /node_modules[\\/]@(base-ui|floating-ui)[\\/]/, priority: 1 },
            { name: 'router', test: /node_modules[\\/]@tanstack[\\/]/, priority: 1 },
          ],
        },
      },
    },
  },
  server: { port: 5173, proxy: { '/api': server } },
})
