import { connect } from 'node:net'

const ROOM = 24 * 1024

export function ask(path: string, command: string, timeout = 10_000): Promise<string> {
  return new Promise((resolve, reject) => {
    const socket = connect(path)
    let answer = ''
    socket.setEncoding('utf8')
    socket.setTimeout(timeout, () => socket.destroy(new Error('HAProxy antwortet nicht')))
    socket.on('data', (part) => (answer += String(part)))
    socket.on('error', reject)
    socket.on('close', () => resolve(answer.trim()))
    socket.end(`${command}\n`)
  })
}

export function portions(lines: Iterable<string>, room = ROOM): string[] {
  const parts: string[] = []
  let part = ''
  for (const line of lines) {
    if (part.length + line.length > room && part !== '') {
      parts.push(part)
      part = ''
    }
    part += `${line}\n`
  }
  if (part !== '') parts.push(part)
  return parts
}

export function parseCsv(text: string): Record<string, string>[] {
  const [head = '', ...lines] = text.split('\n').filter(Boolean)
  const names = head.replace(/^# ?/, '').split(',')
  return lines.map((line) => {
    const cells = line.split(',')
    return Object.fromEntries(names.map((name, index) => [name, cells[index] ?? '']))
  })
}

export const parseInfo = (text: string): Record<string, string> =>
  Object.fromEntries(
    text.split('\n').flatMap((line) => {
      const cut = line.indexOf(':')
      return cut > 0 ? [[line.slice(0, cut), line.slice(cut + 1).trim()]] : []
    }),
  )
