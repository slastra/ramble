import { readdir, rmdir, stat, unlink } from 'node:fs/promises'
import { join } from 'node:path'

const list = (dir: string) => readdir(dir).catch((): string[] => [])

/**
 * Delete shared files last written before `cutoff`, and the month folders that leaves empty.
 * Only looks where /api/upload puts files (YYYY/MM/<uuid>-<time>.<ext>), so a wrong storage
 * folder can't cost anyone anything else. Returns how many went.
 */
export async function removeUploadsBefore(cutoff: number, root: string): Promise<number> {
  let removed = 0
  for (const year of (await list(root)).filter(name => /^\d{4}$/.test(name))) {
    for (const month of (await list(join(root, year))).filter(name => /^\d{2}$/.test(name))) {
      const folder = join(root, year, month)
      for (const name of (await list(folder)).filter(name => /^[\da-f]{8}-[\da-f-]{27}-\d+\.\w+$/.test(name))) {
        const file = join(folder, name)
        const info = await stat(file).catch(() => null)
        if (!info?.isFile() || info.mtimeMs >= cutoff) continue
        await unlink(file)
        removed++
      }
      // Refuses while anything is left in it
      await rmdir(folder).catch(() => {})
    }
  }
  return removed
}
