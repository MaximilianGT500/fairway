const open = new Map<string, string>()

export async function previewOf(id: string, kind: string): Promise<string> {
  const page = await (await fetch(`/api/pages/preview/${id}/${kind}`)).text()
  const key = `${id} ${kind}`
  const known = open.get(key)
  if (known) URL.revokeObjectURL(known)
  const address = URL.createObjectURL(new Blob([page], { type: 'text/html;charset=utf-8' }))
  open.set(key, address)
  return address
}
