import { mkdirSync } from 'node:fs'
import { removeUploadsBefore } from '../utils/uploads'

const DAY_MS = 24 * 60 * 60_000
const CHECK_EVERY_MS = 6 * 60 * 60_000

// Makes sure there's a folder to put shared files in, and clears out the old ones: anyone
// with a link can open a shared file, so they aren't kept forever
export default defineNitroPlugin((nitro) => {
  const { uploadMaxAgeDays, public: { fileStorage } } = useRuntimeConfig()
  // nuxt-file-storage refuses to write when its folder doesn't exist yet
  mkdirSync(fileStorage.mount, { recursive: true })

  const days = Number(uploadMaxAgeDays)
  if (!(days > 0)) return

  const sweep = () => removeUploadsBefore(Date.now() - days * DAY_MS, fileStorage.mount)
    .then((removed) => {
      if (removed > 0) console.info(`[uploads] Deleted ${removed} shared files older than ${days} days`)
    })
    .catch(error => console.error('[uploads] Cleanup failed:', error))

  sweep()
  const timer = setInterval(sweep, CHECK_EVERY_MS)
  nitro.hooks.hook('close', () => clearInterval(timer))
})
