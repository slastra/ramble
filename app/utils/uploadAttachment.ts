import type { ChatAttachment } from '#shared/types/chat'

const readAsDataUrl = (file: File) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader()
  reader.onload = () => resolve(reader.result as string)
  reader.onerror = () => reject(reader.error)
  reader.readAsDataURL(file)
})

/** Upload one file to /api/upload. XHR rather than fetch, which can't report progress. */
export async function uploadAttachment(
  file: File,
  headers: Record<string, string>,
  onProgress: (fraction: number) => void
): Promise<ChatAttachment> {
  const type = resolveFileType(file.name, file.type)
  const body = JSON.stringify({ files: [{ name: file.name, type, content: await readAsDataUrl(file) }] })

  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest()
    request.open('POST', '/api/upload')
    request.responseType = 'json'
    request.setRequestHeader('Content-Type', 'application/json')
    for (const [name, value] of Object.entries(headers)) request.setRequestHeader(name, value)
    request.upload.onprogress = event => onProgress(event.loaded / event.total)
    request.onerror = () => reject(new Error('Couldn\'t reach the server'))
    request.onload = () => {
      const response = request.response as { files?: ChatAttachment[], statusMessage?: string } | null
      const uploaded = response?.files?.[0]
      if (request.status === 200 && uploaded) resolve(uploaded)
      else reject(new Error(response?.statusMessage || 'The server didn\'t accept it'))
    }
    request.send(body)
  })
}
