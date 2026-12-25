const jar = new Map<string, string>()

export const getCookie = (_context: unknown, name: string) => jar.get(name)
export const setCookie = (_context: unknown, name: string, value: string) => void jar.set(name, value)
export const deleteCookie = (_context: unknown, name: string) => void jar.delete(name)
