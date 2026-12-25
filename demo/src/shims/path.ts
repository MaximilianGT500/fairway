export function normalize(path: string): string {
  const parts: string[] = []
  for (const part of path.split('/')) {
    if (part === '..' && parts.length > 0 && parts.at(-1) !== '..') parts.pop()
    else if (part !== '' && part !== '.') parts.push(part)
  }
  return `${path.startsWith('/') ? '/' : ''}${parts.join('/')}` || '.'
}

export const join = (...parts: string[]) => normalize(parts.filter(Boolean).join('/'))
export const resolve = (...parts: string[]) => join('/', ...parts)
export const dirname = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf('/'))) || '.'
export const posix = { normalize, join, resolve, dirname }
