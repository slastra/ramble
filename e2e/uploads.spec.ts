import { mkdir, mkdtemp, readdir, rm, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { removeUploadsBefore } from '../server/utils/uploads'

const DAY = 24 * 60 * 60_000
const NAME = '3f2b8c1e-9d4a-4c6b-8e7f-1a2b3c4d5e6f-1766900000000'

test('only old uploads are deleted', async () => {
  const root = await mkdtemp(join(tmpdir(), 'ramble-uploads-'))
  const put = async (path: string, daysOld: number) => {
    const file = join(root, path)
    await mkdir(join(file, '..'), { recursive: true })
    await writeFile(file, 'x')
    const when = new Date(Date.now() - daysOld * DAY)
    await utimes(file, when, when)
  }
  await put(`2025/10/${NAME}.png`, 60)
  await put(`2025/12/${NAME}.png`, 31)
  await put(`2025/12/${NAME}.pdf`, 29)
  // Not ours, however old
  await put('2025/12/keep.txt', 400)
  await put(`other/12/${NAME}.png`, 400)
  await put('push-subscriptions.json', 400)

  expect(await removeUploadsBefore(Date.now() - 30 * DAY, root)).toBe(2)
  expect((await readdir(root)).sort()).toEqual(['2025', 'other', 'push-subscriptions.json'])
  expect(await readdir(join(root, '2025'))).toEqual(['12'])
  expect((await readdir(join(root, '2025/12'))).sort()).toEqual([`${NAME}.pdf`, 'keep.txt'])
  expect(await removeUploadsBefore(Date.now(), join(root, 'missing'))).toBe(0)
  await rm(root, { recursive: true })
})
