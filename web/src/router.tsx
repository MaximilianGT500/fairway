import { createRootRoute, createRoute, createRouter, lazyRouteComponent } from '@tanstack/react-router'
import { Shell } from './app/shell.tsx'
import { parseSearch, readSearch, stringifySearch } from './lib/search.ts'
import { Empty } from './ui/layout.tsx'

const root = createRootRoute({
  component: Shell,
  validateSearch: readSearch,
  notFoundComponent: () => <Empty title="Diese Seite gibt es nicht">Wähl im Menü einen Bereich.</Empty>,
  errorComponent: ({ error }) => (
    <Empty title="Die Seite konnte nicht angezeigt werden">{error instanceof Error ? error.message : String(error)}</Empty>
  ),
})

const page = <T extends Record<string, unknown>>(path: string, load: () => Promise<T>, name: keyof T & string) =>
  createRoute({ getParentRoute: () => root, path, component: lazyRouteComponent(load, name) })

export const router = createRouter({
  routeTree: root.addChildren([
    page('/', () => import('./pages/overview.tsx'), 'OverviewPage'),
    page('/hosts', () => import('./pages/hosts.tsx'), 'HostsPage'),
    page('/hosts/import', () => import('./pages/import.tsx'), 'ImportPage'),
    page('/hosts/$id', () => import('./pages/host.tsx'), 'HostPage'),
    page('/streams', () => import('./pages/streams.tsx'), 'StreamsPage'),
    page('/zertifikate', () => import('./pages/certificates.tsx'), 'CertificatesPage'),
    page('/zugriff', () => import('./pages/access.tsx'), 'AccessPage'),
    page('/schutz', () => import('./pages/shield.tsx'), 'ShieldPage'),
    page('/fehlerseiten', () => import('./pages/errors.tsx'), 'ErrorsPage'),
    page('/leistung', () => import('./pages/performance.tsx'), 'PerformancePage'),
    page('/anfragen', () => import('./pages/requests.tsx'), 'RequestsPage'),
    page('/server', () => import('./pages/server.tsx'), 'ServerPage'),
    page('/konto', () => import('./pages/account.tsx'), 'AccountPage'),
    page('/protokoll', () => import('./pages/events.tsx'), 'EventsPage'),
    page('/einstellungen', () => import('./pages/settings.tsx'), 'SettingsPage'),
  ]),
  parseSearch,
  stringifySearch,
  defaultPreload: 'intent',
  defaultPendingMs: 300,
  scrollRestoration: true,
})
