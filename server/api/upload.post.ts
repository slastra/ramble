import { randomUUID } from 'crypto'

interface UploadedFile {
  name: string
  type: string
  content: string
}

// Files arrive base64-encoded in a JSON body, so the largest allowed file (100MB)
// is ~134MB on the wire. Refuse anything bigger before reading it into memory.
const MAX_BODY_BYTES = 150 * 1024 * 1024
const UPLOAD_BYTES_PER_HOUR = 1024 * 1024 * 1024

export default defineEventHandler(async (event) => {
  try {
    const contentLength = Number(getHeader(event, 'content-length'))
    if (!contentLength || contentLength > MAX_BODY_BYTES) {
      throw createError({
        statusCode: 413,
        statusMessage: 'Upload is too large'
      })
    }
    rateLimit(event, 'upload', 30, 10 * 60_000)

    const { files } = await readBody<{ files: UploadedFile[] }>(event)

    if (!files || files.length === 0) {
      throw createError({
        statusCode: 400,
        statusMessage: 'No files uploaded'
      })
    }

    // Validate every file before storing any, so the byte budget is charged up front
    const accepted = []
    for (const file of files) {
      if (!file.name || !file.content) {
        continue
      }

      // Decode base64 content to get size
      const base64Data = file.content.split(',')[1] || file.content
      const buffer = Buffer.from(base64Data, 'base64')

      const type = resolveFileType(file.name, file.type)
      const allowedType = type && ALLOWED_FILE_TYPES[type]
      if (!allowedType || buffer.length > allowedType.maxSize) {
        throw createError({
          statusCode: 400,
          // Status messages travel in a header, so no names in other scripts
          statusMessage: allowedType ? 'That file is too big' : 'That file type can\'t be shared'
        })
      }

      accepted.push({ file, type, size: buffer.length, allowedType })
    }
    const totalBytes = accepted.reduce((sum, { size }) => sum + size, 0)
    rateLimit(event, 'upload-bytes', UPLOAD_BYTES_PER_HOUR, 60 * 60_000, totalBytes)

    const uploadedFiles = []
    const now = new Date()
    const year = now.getFullYear().toString()
    const month = (now.getMonth() + 1).toString().padStart(2, '0')

    for (const { file, type, size, allowedType } of accepted) {
      const storagePath = `/${year}/${month}`
      // The stored extension comes from the checked type, not from what the file was called
      const storedName = await storeFileLocally(
        {
          name: `file${allowedType.ext}`,
          type,
          content: file.content,
          size: size.toString(),
          lastModified: Date.now().toString()
        },
        `${randomUUID()}-${Date.now()}`,
        storagePath
      )
      const fileUrl = `uploads${storagePath}/${storedName}`
      uploadedFiles.push({
        url: fileUrl,
        originalName: file.name,
        mimeType: type,
        size,
        type: allowedType.category,
        uploadedAt: now.toISOString()
      })
    }

    return {
      success: true,
      files: uploadedFiles
    }
  } catch (error: unknown) {
    console.error('[Upload] Error:', error)

    if (error && typeof error === 'object' && 'statusCode' in error) {
      throw error
    }

    throw createError({
      statusCode: 500,
      statusMessage: 'Upload failed'
    })
  }
})
