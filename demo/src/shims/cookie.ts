let token: string | undefined

export const getCookie = () => token
export const setCookie = (_context: unknown, _name: string, value: string) => void (token = value)
export const deleteCookie = () => void (token = undefined)
