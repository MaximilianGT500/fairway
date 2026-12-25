const V4 = /^(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)(?:\.(?!$)|$)){4}$/

export const isIPv4 = (text: string) => V4.test(text)
export const isIPv6 = (text: string) => /^[\da-f:.]{2,45}$/i.test(text) && text.includes(':') && URL.canParse(`http://[${text}]/`)
export const isIP = (text: string) => (isIPv4(text) ? 4 : isIPv6(text) ? 6 : 0)

export const domainToASCII = (name: string) => (URL.canParse(`http://${name}/`) ? new URL(`http://${name}/`).hostname : '')

export const connect = () => {
  throw new Error('In der Demo gibt es keine Verbindungen')
}

function bitsOf(address: string): string {
  if (isIPv4(address))
    return address
      .split('.')
      .map((part) => Number(part).toString(2).padStart(8, '0'))
      .join('')
  const plain = new URL(`http://[${address}]/`).hostname.slice(1, -1)
  const [head = '', tail] = plain.split('::')
  const left = head.split(':').filter(Boolean)
  const right = (tail ?? '').split(':').filter(Boolean)
  const middle = tail === undefined ? [] : Array.from({ length: 8 - left.length - right.length }, () => '0')
  return [...left, ...middle, ...right].map((part) => Number.parseInt(part, 16).toString(2).padStart(16, '0')).join('')
}

export class BlockList {
  readonly #subnets: { family: string; start: string }[] = []

  addSubnet(address: string, prefix: number, family: string) {
    this.#subnets.push({ family, start: bitsOf(address).slice(0, prefix) })
  }

  check(address: string, family: string) {
    return this.#subnets.some((subnet) => subnet.family === family && bitsOf(address).startsWith(subnet.start))
  }
}
