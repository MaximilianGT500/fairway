import type { PageInfo, PageKind, PageLook } from '../../shared/types.ts'

type Words = [german: string, english: string]
type Tone = 'ok' | 'wait' | 'fail' | 'none'

interface Draft {
  name: string
  status: number
  when: string
  title: Words
  text: Words
  stage: (credit: boolean) => string
  extra?: string
}

export const DEFAULT_LOOK: PageLook = {
  name: '',
  logo: '',
  accent: '',
  theme: 'dark',
  language: 'auto',
  contact: '',
  credit: true,
  texts: {},
  html: {},
}

export const PASS_COOKIE = 'fairway_ok'
export const CHECK_PATH = '/.fairway/check'
export const PASS_SECONDS = 12 * 60 * 60
export const BIGGEST_PAGE = 26 * 1024

const both = ([german, english]: Words) => `<span lang="de">${german}</span><span lang="en">${english}</span>`

const icon = (paths: string) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`
const BROWSER = icon('<rect x="3" y="4.5" width="18" height="15" rx="2.5"/><path d="M3 9h18M6.2 6.8h.01M8.7 6.8h.01"/>')
const FAIRWAY = icon('<path d="M4 4h16l-3.4 5H9v11H4z"/><path d="M12 12h7l-3 4.4h-4z" opacity=".55"/>')
const SERVER = icon(
  '<rect x="3.5" y="4" width="17" height="6.5" rx="2"/><rect x="3.5" y="13.5" width="17" height="6.5" rx="2"/><path d="M7 7.3h.01M7 16.8h.01"/>',
)
const SHIELD = 'M48 20c8 6 17 8.5 26 9v18c0 16-10.5 26-26 32-15.5-6-26-16-26-32V29c9-.5 18-3 26-9z'

const stop = (tone: Tone, picture: string, name: string, state: Words) =>
  `<li class="${tone}"><i>${picture}</i><b>${name}</b><small>${both(state)}</small></li>`
const road = (tone: Tone) => `<li class="road ${tone}" aria-hidden="true"><em></em></li>`

const way =
  (last: Words, tone: Tone = 'fail') =>
  (credit: boolean) =>
    `<ol class="way">${stop('ok', BROWSER, both(['Du', 'You']), ['Verbunden', 'Connected'])}${road('ok')}${stop(
      'ok',
      FAIRWAY,
      credit ? 'Fairway' : both(['Server', 'Server']),
      ['Läuft', 'Working'],
    )}${road(tone)}${stop(tone, SERVER, '<span data-host>{{host}}</span>', last)}</ol>`

const badge =
  (inner: string, className = '') =>
  () =>
    `<svg class="badge ${className}" viewBox="0 0 96 96" aria-hidden="true">${inner}</svg>`
const RING = '<circle class="rim" cx="48" cy="48" r="44"/>'
const CROSS = `${RING}<path class="sign" d="${SHIELD}"/><path class="mark fail" d="m39 41 18 18M57 41 39 59"/>`

const DRAFTS: Record<PageKind, Draft> = {
  check: {
    name: 'Prüfung',
    status: 403,
    when: 'Bevor ein Besucher weiterdarf, wenn der Host Browser prüft',
    title: ['Dein Browser wird geprüft.', 'Checking your browser.'],
    text: ['Das dauert nur einen Moment und passiert von selbst.', 'This only takes a moment and happens by itself.'],
    stage: badge(
      `${RING}<circle class="turn" cx="48" cy="48" r="44"/><path class="sign" d="${SHIELD}"/><path class="mark ok" d="m37 50 8 8 15-17"/>`,
      'check',
    ),
  },
  pause: {
    name: 'Wartung',
    status: 503,
    when: 'Solange für den Host die Wartung läuft',
    title: ['Hier wird gerade gearbeitet.', 'We are working on this right now.'],
    text: ['Die Seite ist bald zurück und lädt dann von selbst neu.', 'The page will be back soon and reloads by itself.'],
    stage: badge(
      `${RING}<circle class="turn slow" cx="48" cy="48" r="44"/><path class="mark" d="M60 34a10 10 0 0 0-13 12L33 60a4.5 4.5 0 0 0 6.3 6.3l14-14A10 10 0 0 0 65 39l-6 6-5-5z"/>`,
    ),
    extra: 'data-again="30"',
  },
  empty: {
    name: 'Unbekannte Domain',
    status: 404,
    when: 'Unter einer Domain, die kein Host kennt',
    title: ['Hier ist noch nichts eingerichtet.', 'Nothing is set up here yet.'],
    text: ['Unter dieser Adresse antwortet kein Dienst.', 'No service answers at this address.'],
    stage: way(['Unbekannt', 'Unknown'], 'none'),
  },
  400: {
    name: '400 Unlesbar',
    status: 400,
    when: 'Wenn die Anfrage des Browsers kaputt ist',
    title: ['Diese Anfrage war nicht lesbar.', 'This request could not be read.'],
    text: [
      'Lade die Seite neu. Hilft das nicht, lösche die Cookies dieser Seite.',
      'Reload the page. If that does not help, delete the cookies of this page.',
    ],
    stage: badge(CROSS),
  },
  403: {
    name: '403 Abgewiesen',
    status: 403,
    when: 'Bei Angriffen, Bots, gesperrten Adressen und Zugriffslisten',
    title: ['Hier kommst du nicht weiter.', 'You cannot go any further here.'],
    text: [
      'Diese Seite ist für dein Netz oder diese Art von Anfrage nicht freigegeben.',
      'This page is not open to your network or this kind of request.',
    ],
    stage: badge(CROSS),
  },
  404: {
    name: '404 Nicht gefunden',
    status: 404,
    when: 'Bei gesperrten Hosts, die nichts ausliefern',
    title: ['Hier gibt es nichts.', 'There is nothing here.'],
    text: ['Prüf die Adresse auf Tippfehler.', 'Check the address for typos.'],
    stage: way(['Nichts gefunden', 'Nothing found'], 'none'),
  },
  408: {
    name: '408 Zu langsam',
    status: 408,
    when: 'Wenn der Browser seine Anfrage nicht zu Ende schickt',
    title: ['Das hat zu lange gedauert.', 'That took too long.'],
    text: ['Lade die Seite neu.', 'Reload the page.'],
    stage: badge(CROSS),
  },
  429: {
    name: '429 Zu viele Anfragen',
    status: 429,
    when: 'Wenn ein Besucher seine Grenze überschreitet',
    title: ['Das waren zu viele Anfragen.', 'Too many requests.'],
    text: ['Warte kurz, dann geht es von selbst weiter.', 'Wait a moment, then it continues by itself.'],
    stage: badge(
      `${RING}<circle class="drain" cx="48" cy="48" r="44"/><text class="count" x="48" y="58" text-anchor="middle" data-count>10</text>`,
    ),
    extra: 'data-again="10" data-surely',
  },
  500: {
    name: '500 Fehler im Dienst',
    status: 500,
    when: 'Wenn der Dienst selbst einen Fehler meldet',
    title: ['Etwas ist schiefgegangen.', 'Something went wrong.'],
    text: ['Der Dienst hat einen Fehler gemeldet. Versuch es gleich noch einmal.', 'The service reported an error. Try again in a moment.'],
    stage: way(['Fehler', 'Error']),
  },
  502: {
    name: '502 Falsche Antwort',
    status: 502,
    when: 'Wenn der Dienst unverständlich antwortet',
    title: ['Der Dienst antwortet unverständlich.', 'The service sent a broken answer.'],
    text: [
      'Bei dir ist alles in Ordnung. Sobald der Dienst wieder da ist, lädt die Seite von selbst.',
      'Everything is fine on your side. The page reloads as soon as the service is back.',
    ],
    stage: way(['Antwortet falsch', 'Broken answer']),
    extra: 'data-again="10"',
  },
  503: {
    name: '503 Nicht erreichbar',
    status: 503,
    when: 'Wenn der Dienst nicht läuft',
    title: ['Der Dienst ist gerade nicht erreichbar.', 'The service cannot be reached right now.'],
    text: [
      'Bei dir ist alles in Ordnung. Sobald der Dienst wieder da ist, lädt die Seite von selbst.',
      'Everything is fine on your side. The page reloads as soon as the service is back.',
    ],
    stage: way(['Nicht erreichbar', 'Not reachable']),
    extra: 'data-again="10"',
  },
  504: {
    name: '504 Keine Antwort',
    status: 504,
    when: 'Wenn der Dienst zu lange braucht',
    title: ['Der Dienst braucht zu lange.', 'The service is taking too long.'],
    text: ['Bei dir ist alles in Ordnung. Versuch es gleich noch einmal.', 'Everything is fine on your side. Try again in a moment.'],
    stage: way(['Antwortet nicht', 'No answer'], 'wait'),
    extra: 'data-again="20"',
  },
}

export const PAGE_KINDS = Object.keys(DRAFTS) as [PageKind, ...PageKind[]]
export const ERROR_CODES = [400, 403, 404, 408, 429, 500, 502, 503, 504] as const

export const pageList = (): PageInfo[] =>
  (['check', 'pause', '403', '429', '500', '502', '503', '504', '404', 'empty', '400', '408'] as const).map((kind) => {
    const { name, status, when, title, text } = DRAFTS[kind]
    return { kind, name, status, when, title: title[0], text: text[0] }
  })

const DARK =
  '--bg:#000;--ink:#f5f5f5;--soft:#a3a3a3;--faint:#7c7c7c;--line:#1f1f1f;--edge:#363636;--ok:#12a37f;--wait:#f5a524;--fail:#ff5147'
const LIGHT =
  '--bg:#fff;--ink:#0a0a0a;--soft:#595959;--faint:#6f6f6f;--line:#e8e8e8;--edge:#cbcbcb;--ok:#0b7d61;--wait:#a15c00;--fail:#d92d20'

const palette = ({ theme, accent }: PageLook) => {
  const own = `--accent:${accent || 'var(--ink)'}`
  if (theme === 'light') return `:root{color-scheme:light;${LIGHT};${own}}`
  if (theme === 'dark') return `:root{color-scheme:dark;${DARK};${own}}`
  return `:root{color-scheme:light dark;${LIGHT};${own}}@media(prefers-color-scheme:dark){:root{${DARK}}}`
}

const STYLE = `*{box-sizing:border-box;margin:0}
body{min-height:100vh;min-height:100dvh;display:flex;flex-direction:column;background:var(--bg);color:var(--ink);font:16px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif;-webkit-font-smoothing:antialiased}
header,main,footer{width:100%;max-width:768px;margin:0 auto;padding:0 24px}
header{display:flex;align-items:center;gap:10px;min-height:72px;font-weight:500;letter-spacing:-.01em}
header img{height:28px;max-width:180px;object-fit:contain}
header b{margin-left:auto;font-weight:400;font-size:13px;letter-spacing:0;color:var(--faint);white-space:nowrap}
main{flex:1;display:grid;align-content:center;padding-top:24px;padding-bottom:48px}
h1{margin-top:40px;font-size:clamp(28px,6vw,44px);line-height:1.1;letter-spacing:-.03em;font-weight:500;text-wrap:balance}
p{margin-top:16px;max-width:56ch;color:var(--soft);text-wrap:pretty}
p a{color:var(--ink);text-underline-offset:4px}
button{margin-top:24px;height:40px;padding:0 16px;border:1px solid var(--edge);border-radius:6px;background:none;color:var(--ink);font:500 15px/1 inherit;font-family:inherit;cursor:pointer}
footer,footer div{display:flex;flex-wrap:wrap;justify-content:space-between;gap:4px 24px}
footer{padding-top:16px;padding-bottom:28px;color:var(--faint);font-size:13px}
footer::before{content:"";flex-basis:100%;border-top:1px solid var(--line);margin-bottom:12px}
footer div{justify-content:flex-start}
footer b{font-weight:400;color:var(--soft);font-variant-numeric:tabular-nums}
footer a{color:inherit;text-decoration:none}
[hidden],:root[lang=de] [lang=en],:root[lang=en] [lang=de]{display:none!important}
svg{fill:none;stroke-linecap:round;stroke-linejoin:round}`

const WAY = `.way{display:grid;grid-template-columns:auto minmax(24px,1fr) auto minmax(24px,1fr) auto;align-items:start;padding:0;list-style:none}
.way li{display:grid;justify-items:center;text-align:center;font-size:14px;line-height:20px;max-width:180px}
.way i{position:relative;display:grid;place-items:center;width:64px;height:64px;margin-bottom:12px;border:1px solid var(--edge);border-radius:16px}
.way i svg{width:28px;height:28px}
.way b{font-weight:500;overflow-wrap:anywhere}
.way small{font-size:13px;color:var(--soft)}
.way .ok small{color:var(--ok)}.way .fail small{color:var(--fail)}.way .wait small{color:var(--wait)}
.way .fail i{border-color:var(--fail);color:var(--fail);animation:nudge .5s 1s both}
.way .wait i{border-color:var(--wait);color:var(--wait)}
.way .none i{border-style:dashed;color:var(--faint)}
.way .road{position:relative;width:100%;max-width:none;height:64px;overflow:hidden}
.road::before{content:"";position:absolute;inset:31.5px 0 auto;border-top:1px solid var(--edge)}
.road.ok em::before,.road em::after{content:"";position:absolute;top:31px;left:0;width:40%;height:2px;background:linear-gradient(90deg,transparent,var(--ok));animation:run 2s linear infinite}
.road.fail::before,.road.none::before,.road.wait::before{border-top-style:dashed}
.road.fail em::after{background:linear-gradient(90deg,transparent,var(--fail));animation:hit 2s 1s ease-out infinite}
.road.wait em::after{background:linear-gradient(90deg,transparent,var(--wait));animation-duration:5s}
.road.none em::after{display:none}
@keyframes run{from{transform:translateX(-110%)}to{transform:translateX(260%)}}
@keyframes hit{0%{transform:translateX(-110%);opacity:1}55%{transform:translateX(90%);opacity:1}70%,to{transform:translateX(90%);opacity:0}}
@keyframes nudge{0%,to{transform:none}25%{transform:translateX(5px)}60%{transform:translateX(-3px)}}`

const BADGE = `.badge{width:104px;height:104px;stroke-width:3}
.rim{stroke:var(--line)}
.turn{stroke:var(--accent);stroke-dasharray:70 207;transform-origin:center;animation:turn 1.1s linear infinite;transition:stroke-dasharray .4s ease-out,stroke .3s}
.turn.slow{animation-duration:4s}
.sign{stroke:var(--soft);stroke-width:2.5;stroke-dasharray:190;animation:draw .9s ease-out both}
.mark{stroke:var(--ink);stroke-width:4;stroke-dasharray:80;animation:draw .5s .35s ease-out both}
.mark.fail{stroke:var(--fail)}
.check .mark{stroke:var(--ok);animation:none;stroke-dashoffset:80;transition:stroke-dashoffset .35s .1s ease-out}
.done .turn{stroke:var(--ok);stroke-dasharray:277 0}
.done .check .mark{stroke-dashoffset:0}
.failed .turn{animation:none;stroke:var(--fail);stroke-dasharray:277 0}
.drain{stroke:var(--accent);stroke-dasharray:277;transform:rotate(-90deg);transform-origin:center;animation:drain 10s linear both}
.count{fill:var(--ink);font:500 30px system-ui,sans-serif;font-variant-numeric:tabular-nums}
@keyframes turn{to{transform:rotate(1turn)}}
@keyframes draw{from{stroke-dashoffset:190}to{stroke-dashoffset:0}}
@keyframes drain{to{stroke-dashoffset:277}}`

const CALM =
  '@media(prefers-reduced-motion:reduce){*,::before,::after{animation-duration:1ms!important;animation-iteration-count:1!important;transition-duration:1ms!important}}'

const speak = (language: PageLook['language']) =>
  language === 'auto' ? "/^de/i.test(navigator.language)||(document.documentElement.lang='en');" : ''

const COMMON = `const $=q=>document.querySelector(q),root=document.documentElement;
for(const e of document.querySelectorAll('[data-host]'))e.textContent=e.textContent||location.host;
const at=$('[data-at]');if(at)at.textContent=new Date().toLocaleString(root.lang);`

const AGAIN = `const box=$('[data-again]');if(box){const every=+box.dataset.again,sure='surely' in box.dataset,n=$('[data-count]');let left=every;
setInterval(async()=>{if(n)n.textContent=Math.max(0,left-1);if(--left>0)return;left=every;if(sure)return location.reload();
try{const r=await fetch(location.href,{method:'HEAD',cache:'no-store'});if(r.status<502||r.status>504)location.reload()}catch{}},1000)}`

function solve(seed: string): number {
  const K: number[] = []
  const H: number[] = []
  const part = (value: number) => ((value - Math.floor(value)) * 4294967296) | 0
  for (let p = 2; K.length < 64; p++) {
    let prime = true
    for (let d = 2; d * d <= p; d++) if (p % d === 0) prime = false
    if (!prime) continue
    if (H.length < 8) H.push(part(p ** 0.5))
    K.push(part(p ** (1 / 3)))
  }
  const w = new Int32Array(64)
  const turn = (s: number[]) => {
    for (let i = 16; i < 64; i++) {
      const x = w[i - 15]!
      const y = w[i - 2]!
      w[i] =
        w[i - 16]! +
        w[i - 7]! +
        (((x >>> 7) | (x << 25)) ^ ((x >>> 18) | (x << 14)) ^ (x >>> 3)) +
        (((y >>> 17) | (y << 15)) ^ ((y >>> 19) | (y << 13)) ^ (y >>> 10))
    }
    let [a, b, c, d, e, f, g, h] = s as [number, number, number, number, number, number, number, number]
    for (let i = 0; i < 64; i++) {
      const t =
        (h + (((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7))) + ((e & f) ^ (~e & g)) + K[i]! + w[i]!) | 0
      const u = ((((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10))) + ((a & b) ^ (a & c) ^ (b & c))) | 0
      h = g
      g = f
      f = e
      e = (d + t) | 0
      d = c
      c = b
      b = a
      a = (t + u) | 0
    }
    return [a, b, c, d, e, f, g, h].map((value, i) => (value + s[i]!) | 0)
  }
  const load = (text: string) => {
    w.fill(0)
    for (let i = 0; i < text.length; i++) w[i >> 2]! |= text.charCodeAt(i) << (24 - (i % 4) * 8)
  }
  load(seed)
  const half = turn(H)
  for (let n = 0; ; n++) {
    const rest = `-${n}\x80`
    load(rest)
    w[15] = (64 + rest.length - 1) * 8
    if (turn(half)[0]! >>> 16 === 0) return n
  }
}

const CHECK = `const box=$('[data-seed]'),say=k=>{for(const e of document.querySelectorAll('[data-say]'))e.hidden=e.dataset.say!==k},seed=box.dataset.seed,stamp=box.dataset.stamp;
const fail=k=>{root.classList.add('failed');say(k)},began=Date.now(),pause=ms=>new Promise(r=>setTimeout(r,ms));
const solve=${solve.toString()};
const work=()=>new Promise((ok,no)=>{try{const u=URL.createObjectURL(new Blob(['onmessage=e=>postMessage(('+solve+')(e.data))'])),w=new Worker(u);w.onmessage=e=>ok(e.data);w.onerror=no;w.postMessage(seed)}catch(e){no(e)}}).catch(()=>pause(60).then(()=>solve(seed)));
(async()=>{if(!/^[0-9A-F]{64}$/.test(seed))return;if(navigator.webdriver)return fail('driver');
let last=0;try{last=+sessionStorage.fairway||0}catch{}if(Date.now()-last<15000)return fail('cookies');
try{const n=await work(),r=await fetch('${CHECK_PATH}?p='+stamp+'-'+n,{credentials:'same-origin',cache:'no-store'});if(r.status!==204)throw 0;
await pause(Math.max(0,800-(Date.now()-began)));root.classList.add('done');say('done');try{sessionStorage.fairway=Date.now()}catch{}await pause(550);location.reload()}catch{fail('error')}})();`

const SAYINGS: [key: string, words: Words][] = [
  ['done', ['Geprüft. Es geht weiter.', 'Checked. Here we go.']],
  ['error', ['Die Prüfung hat nicht geklappt. Lade die Seite neu.', 'The check did not work. Reload the page.']],
  [
    'cookies',
    [
      'Dein Browser merkt sich die Prüfung nicht. Erlaube Cookies für diese Seite und lade sie neu.',
      'Your browser does not remember the check. Allow cookies for this page and reload it.',
    ],
  ],
  [
    'driver',
    [
      'Diesen Browser steuert ein Programm. So kommst du hier nicht weiter.',
      'This browser is controlled by a program, so you cannot continue here.',
    ],
  ],
]

const WHY = `const why=$('[data-why]'),WHYS={attack:['Angriff','Attack'],fake:['Falsche Suchmaschine','Fake search engine'],ai:['Automatischer Zugriff','Automated access'],scraper:['Automatischer Zugriff','Automated access'],ban:['Adresse gesperrt','Address blocked'],direct:['Nur über Cloudflare','Only via Cloudflare']}[why.dataset.why];
if(WHYS){why.hidden=false;why.querySelector('b').textContent=WHYS[root.lang==='en'?1:0]}`

const plain = (text: string) => text.replace(/[&<>"]/g, (sign) => `&#${sign.charCodeAt(0)};`)

export function pageHtml(kind: PageKind, look: PageLook): string {
  const own = look.html[kind]
  const seeds = ' data-seed="{{seed}}" data-stamp="{{stamp}}"'
  if (own?.trim()) {
    if (kind !== 'check') return own
    const script = `<div hidden${seeds}></div><script>{${COMMON}${CHECK}}</script>`
    return own.includes('{{pruefung}}') ? own.replace('{{pruefung}}', script) : `${own}${script}`
  }
  const draft = DRAFTS[kind]
  const words = look.texts[kind]
  const title = words?.title.trim() ? plain(words.title.trim()) : both(draft.title)
  const text = words?.text.trim() ? plain(words.text.trim()) : both(draft.text)
  const stage = draft.stage(look.credit)
  const contact = look.contact.trim()
  const link = contact === '' ? '' : /^https?:/.test(contact) ? plain(contact) : `mailto:${plain(contact)}`
  const brand = `${look.logo ? `<img src="${plain(look.logo)}" alt="">` : ''}<span${look.name ? `>${plain(look.name)}` : ' data-host>{{host}}'}</span>`
  return `<!doctype html><html lang="${look.language === 'en' ? 'en' : 'de'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${
    words?.title.trim() ? plain(words.title.trim()) : draft.title[look.language === 'en' ? 1 : 0]
  }</title><style>${palette(look)}${STYLE}${stage.includes('"way"') ? WAY : BADGE}${CALM}</style><script>${speak(look.language)}</script></head><body><header>${brand}${/^\d/.test(kind) ? `<b>${both(['Fehler', 'Error'])} ${draft.status}</b>` : ''}</header><main ${draft.extra ?? ''}${kind === 'check' ? seeds : ''}><div>${stage}</div><h1>${title}</h1>${
    kind === 'check'
      ? `<p data-say="wait" role="status">${text}</p>${SAYINGS.map(([key, saying]) => `<p data-say="${key}" role="status" hidden>${both(saying)}</p>`).join('')}<noscript><p>${both(['Schalte dafür JavaScript ein.', 'Turn on JavaScript for this.'])}</p></noscript>`
      : `<p>${text}</p>`
  }${
    link ? `<p>${both(['Du kommst nicht weiter?', 'Need help?'])} <a href="${link}">${both(['Schreib uns', 'Contact us'])}</a></p>` : ''
  }</main><footer><div>${kind === '403' ? `<span data-why="{{why}}" hidden>${both(['Grund', 'Reason'])} <b></b></span>` : ''}<span>${both(['Kennung', 'ID'])} <b>{{id}}</b></span><span>${both(['Deine Adresse', 'Your address'])} <b>{{ip}}</b></span><span>${both(['Zeit', 'Time'])} <b data-at></b></span></div>${
    look.credit ? `<a href="https://lunoxia-studio.de/fairway/">${both(['Geschützt mit Fairway', 'Protected by Fairway'])}</a>` : ''
  }</footer><script>{${COMMON}${kind === 'check' ? CHECK : kind === '403' ? WHY : draft.extra ? AGAIN : ''}}</script></body></html>`
}

const IN_PROXY: Record<string, string> = {
  host: '',
  ip: '%[src]',
  id: '%[request_date(ms),hex,bytes(5,11)]',
  seed: '%[var(txn.seed)]',
  stamp: '%[var(txn.stamp)]',
  why: '%[var(txn.why)]',
}
const TOKEN = /\{\{(host|ip|id|seed|stamp|why|status)\}\}/g

export const forProxy = (html: string, status: number) =>
  html
    .replaceAll('%', '%%')
    .replace(/\s*\n\s*/g, '\n')
    .replace(TOKEN, (_, name: string) => IN_PROXY[name] ?? String(status))

export const forPreview = (html: string, status: number, now = Date.now()) =>
  html.replace(
    TOKEN,
    (_, name: string) =>
      ({ host: 'shop.example.com', ip: '203.0.113.7', id: requestId(now), why: 'attack', status: String(status) })[name] ?? '',
  )

export const requestId = (at: number) => at.toString(16).toUpperCase().padStart(11, '0')
export const statusOf = (kind: PageKind) => DRAFTS[kind].status
