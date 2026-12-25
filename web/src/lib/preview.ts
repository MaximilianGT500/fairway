export const previewOf = (id: string, kind: string): Promise<string> => Promise.resolve(`/api/pages/preview/${id}/${kind}`)
