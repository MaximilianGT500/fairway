import type { LogRule } from '@shared/types.ts'

export const LOG_TEXT: Record<LogRule, string> = { full: 'Vollständig', short: 'Zensiert', off: 'Gar nicht' }
export const LOG_HINTS: Record<LogRule, string> = {
  full: 'Die jüngsten Anfragen stehen mit ganzer IP-Adresse und allen Parametern im Arbeitsspeicher.',
  short: 'Von der IP-Adresse bleibt nur der Anfang, zum Beispiel 203.0.113.x. Parameter, E-Mail-Adressen und lange Kennungen fallen weg.',
  off: 'Fairway hält keine einzige Anfrage fest. Zähler und Graphen laufen weiter.',
}
