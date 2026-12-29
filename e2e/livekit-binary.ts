import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

// Keep in step with production (docker-compose.yaml in slastra/livekit)
const VERSION = '1.13.11'
const folder = join(import.meta.dirname, '../node_modules/.cache/livekit', VERSION)

export const livekitBinary = process.env.LIVEKIT_SERVER_BIN || join(folder, 'livekit-server')

/** Fetch the LiveKit server once, checked against the release's own checksums. */
export default async function setup() {
  if (existsSync(livekitBinary)) return
  if (process.platform !== 'linux') {
    throw new Error('Install livekit-server and set LIVEKIT_SERVER_BIN to its path')
  }
  const arch = process.arch === 'arm64' ? 'arm64' : 'amd64'
  const archive = `livekit_${VERSION}_linux_${arch}.tar.gz`
  const release = `https://github.com/livekit/livekit/releases/download/v${VERSION}`
  const download = async (name: string) => {
    const response = await fetch(`${release}/${name}`)
    if (!response.ok) throw new Error(`Couldn't download ${name}: ${response.status}`)
    return Buffer.from(await response.arrayBuffer())
  }
  const [data, checksums] = await Promise.all([download(archive), download('checksums.txt')])
  const digest = createHash('sha256').update(data).digest('hex')
  if (!checksums.toString().includes(`${digest}  ${archive}`)) throw new Error(`Checksum mismatch for ${archive}`)

  await mkdir(folder, { recursive: true })
  await writeFile(join(folder, archive), data)
  execFileSync('tar', ['xzf', archive, 'livekit-server'], { cwd: folder })
}
