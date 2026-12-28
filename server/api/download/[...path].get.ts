import { createReadStream } from 'fs'
import { stat } from 'fs/promises'
import { extname, resolve, sep } from 'path'

// Types shown in the page. Anything else is only ever offered as a download.
const INLINE_TYPES = new Map(Object.entries(ALLOWED_FILE_TYPES)
  .filter(([, { category }]) => category === 'image' || category === 'audio' || category === 'video')
  .map(([type, { ext }]) => [ext, type]))
INLINE_TYPES.set('.webm', 'video/webm')
INLINE_TYPES.set('.jpeg', 'image/jpeg')

/** A single "bytes=start-end" range within `size`, null for none, false if it can't be met. */
function parseRange(header: string | undefined, size: number): { start: number, end: number } | null | false {
  const match = /^bytes=(\d*)-(\d*)$/.exec(header ?? '')
  if (!match || (!match[1] && !match[2])) return null
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]))
  const end = match[1] && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1
  return start <= end && start < size ? { start, end } : false
}

export default defineEventHandler(async (event) => {
  // uploads/YYYY/MM/filename, exactly as /api/upload returns it
  const path = getRouterParam(event, 'path', { decode: true }) ?? ''
  const match = /^uploads\/(\d{4}\/\d{2}\/[\w.-]+)$/.exec(path)
  if (!match?.[1]) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid file path format' })
  }

  // The folder nuxt-file-storage writes uploads to
  const root = resolve(useRuntimeConfig().public.fileStorage.mount)
  const file = resolve(root, match[1])
  const info = file.startsWith(root + sep) ? await stat(file).catch(() => null) : null
  if (!info?.isFile()) {
    throw createError({ statusCode: 404, statusMessage: 'File not found' })
  }

  const inlineType = INLINE_TYPES.get(extname(file).toLowerCase())
  setHeader(event, 'Content-Type', inlineType ?? 'application/octet-stream')
  setHeader(event, 'X-Content-Type-Options', 'nosniff')
  // An uploaded SVG opened on its own must not run scripts as this site
  setHeader(event, 'Content-Security-Policy', 'default-src \'none\'; style-src \'unsafe-inline\'; sandbox')
  // Names are unique per upload, so the contents never change
  setHeader(event, 'Cache-Control', 'private, max-age=31536000, immutable')

  const { name } = getQuery(event)
  if (typeof name === 'string' && name) {
    const ascii = name.replace(/[^a-zA-Z0-9._\- ()]/g, '_')
    setHeader(event, 'Content-Disposition', `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name).replace(/['()*]/g, c => `%${c.charCodeAt(0).toString(16)}`)}`)
  } else if (!inlineType) {
    setHeader(event, 'Content-Disposition', 'attachment')
  }

  // Seeking in audio and video needs ranges, and Safari won't play them without
  setHeader(event, 'Accept-Ranges', 'bytes')
  const range = parseRange(getHeader(event, 'range'), info.size)
  if (range === false) {
    setHeader(event, 'Content-Range', `bytes */${info.size}`)
    throw createError({ statusCode: 416, statusMessage: 'Range not satisfiable' })
  }
  if (range) {
    setResponseStatus(event, 206)
    setHeader(event, 'Content-Range', `bytes ${range.start}-${range.end}/${info.size}`)
    setHeader(event, 'Content-Length', range.end - range.start + 1)
    return sendStream(event, createReadStream(file, range))
  }
  setHeader(event, 'Content-Length', info.size)
  return sendStream(event, createReadStream(file))
})
