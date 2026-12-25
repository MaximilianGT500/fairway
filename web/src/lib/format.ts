const LOCALE = 'de-DE'
const whole = new Intl.NumberFormat(LOCALE)
const fine = new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 1 })
const share = new Intl.NumberFormat(LOCALE, { style: 'percent', maximumFractionDigits: 1 })
const day = new Intl.DateTimeFormat(LOCALE, { day: 'numeric', month: 'short', year: 'numeric' })
const shortDay = new Intl.DateTimeFormat(LOCALE, { day: 'numeric', month: 'short' })
const minute = new Intl.DateTimeFormat(LOCALE, { hour: '2-digit', minute: '2-digit' })
const second = new Intl.DateTimeFormat(LOCALE, { hour: '2-digit', minute: '2-digit', second: '2-digit' })
const weekday = new Intl.DateTimeFormat(LOCALE, { weekday: 'short' })
const relative = new Intl.RelativeTimeFormat(LOCALE, { numeric: 'auto' })
const list = new Intl.ListFormat(LOCALE)

const DISTANCES: [unit: Intl.RelativeTimeFormatUnit, ms: number][] = [
  ['day', 24 * 60 * 60 * 1000],
  ['hour', 60 * 60 * 1000],
  ['minute', 60 * 1000],
]

export const count = (value: number) => whole.format(value)
export const decimal = (value: number) => (Math.abs(value) < 10 ? fine.format(value) : whole.format(Math.round(value)))
export const percent = (value: number) => share.format(value)
export const date = (value: number | string) => day.format(new Date(value))
export const dateShort = (value: number | string) => shortDay.format(new Date(value))
export const clock = (value: number) => minute.format(value)
export const clockExact = (value: number) => second.format(value)
export const moment = (value: number) => `${shortDay.format(value)}, ${minute.format(value)}`
export const weekClock = (value: number) => `${weekday.format(value).replace('.', '')} ${minute.format(value)}`
export const listed = (parts: string[]) => list.format(parts)
export const plural = (value: number, one: string, many: string) => `${count(value)} ${value === 1 ? one : many}`

export function distance(value: number, now = Date.now()): string {
  const gap = value - now
  const [unit, ms] = DISTANCES.find(([, size]) => Math.abs(gap) >= size) ?? ['minute', 60 * 1000]
  return relative.format(Math.trunc(gap / ms), unit)
}

export function duration(ms: number): string {
  if (ms >= 1000) return `${decimal(ms / 1000)} s`
  return ms < 1 ? 'unter 1 ms' : `${decimal(ms)} ms`
}

export function exactDuration(ms: number): string {
  if (ms >= 1000) return `${decimal(ms / 1000)} s`
  return ms < 1 ? `${whole.format(Math.round(ms * 1000))} µs` : `${decimal(ms)} ms`
}

export function uptime(seconds: number): string {
  const parts: [value: number, one: string, many: string][] = [
    [Math.floor(seconds / 86400), 'Tag', 'Tage'],
    [Math.floor(seconds / 3600) % 24, 'Stunde', 'Stunden'],
    [Math.floor(seconds / 60) % 60, 'Minute', 'Minuten'],
  ]
  const first = parts.findIndex(([value]) => value > 0)
  if (first < 0) return 'seit wenigen Sekunden'
  return parts
    .slice(first, first + 2)
    .filter(([value]) => value > 0)
    .map(([value, one, many]) => plural(value, one, many))
    .join(', ')
}

const scaled = (value: number, step: number, units: string[]) => {
  const level = Math.min(units.length - 1, value < 1 ? 0 : Math.floor(Math.log(value) / Math.log(step)))
  return `${decimal(value / step ** level)} ${units[level]}`
}

export const bytes = (value: number) => scaled(value, 1024, ['B', 'kB', 'MB', 'GB', 'TB'])
export const bits = (value: number) => scaled(value, 1000, ['bit/s', 'kbit/s', 'Mbit/s', 'Gbit/s'])
