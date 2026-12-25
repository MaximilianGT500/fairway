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
    { to: '/leistung', title: 'Leistung' },
    { to: '/anfragen', title: 'Anfragen' },
    { to: '/protokoll', title: 'Protokoll' },
  ],
  [{ to: '/einstellungen', title: 'Einstellungen' }],
]

export const pageFor = (pathname: string) =>
  NAV.flat().find((page) => page.to === pathname) ?? NAV.flat().find((page) => page.to !== '/' && pathname.startsWith(`${page.to}/`))
