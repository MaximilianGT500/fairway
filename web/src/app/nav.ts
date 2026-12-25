export interface Entry {
  to: string
  title: string
}

export const NAV: Entry[][] = [
  [
    { to: '/', title: 'Übersicht' },
    { to: '/hosts', title: 'Hosts' },
    { to: '/streams', title: 'Streams' },
  ],
  [
    { to: '/zertifikate', title: 'Zertifikate' },
    { to: '/zugriff', title: 'Zugriffslisten' },
    { to: '/schutz', title: 'Schutz' },
    { to: '/fehlerseiten', title: 'Fehlerseiten' },
  ],
  [
    { to: '/anfragen', title: 'Anfragen' },
    { to: '/leistung', title: 'Leistung' },
    { to: '/server', title: 'Server' },
    { to: '/protokoll', title: 'Protokoll' },
  ],
  [{ to: '/einstellungen', title: 'Einstellungen' }],
]

const ACCOUNT: Entry = { to: '/konto', title: 'Konto' }

export const pageFor = (pathname: string) =>
  (pathname === ACCOUNT.to ? ACCOUNT : undefined) ??
  NAV.flat().find((page) => page.to === pathname) ??
  NAV.flat().find((page) => page.to !== '/' && pathname.startsWith(`${page.to}/`))
