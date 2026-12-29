import { spawn } from 'node:child_process'
import type { ChildProcess } from 'node:child_process'
import { generateKeyPairSync } from 'node:crypto'
import { mkdtemp, open, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { AccessToken, RoomServiceClient } from 'livekit-server-sdk'

const KEY = 'devkey'
const SECRET = 'e2e-secret-e2e-secret-e2e-secret-e2e'
export const ROOM = 'main-chat-room'

export interface Stack {
  url: string
  // A throwaway folder: uploads, push subscriptions and logs
  dir: string
  rooms: RoomServiceClient
  token: (identity: string) => Promise<string>
  stop: () => Promise<void>
}

function vapidKeys() {
  const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
  const { d, x, y } = privateKey.export({ format: 'jwk' })
  const point = Buffer.concat([Buffer.from([4]), Buffer.from(x!, 'base64url'), Buffer.from(y!, 'base64url')])
  return { publicKey: point.toString('base64url'), privateKey: d! }
}

async function waitFor(url: string, child: ChildProcess, log: string) {
  for (let i = 0; i < 100; i++) {
    if (child.exitCode !== null) break
    if (await fetch(url).then(response => response.ok, () => false)) return
    await sleep(100)
  }
  throw new Error(`${url} didn't start:\n${(await readFile(log, 'utf8')).slice(-2000)}`)
}

/** A LiveKit server and the built app, on ports of their own and nothing shared. */
export async function startStack(index: number, env: Record<string, string> = {}): Promise<Stack> {
  const dir = await mkdtemp(join(tmpdir(), 'ramble-e2e-'))
  const appPort = 4310 + index
  const livekitPort = 4410 + index * 3
  const url = `http://127.0.0.1:${appPort}`
  const livekit = `127.0.0.1:${livekitPort}`
  const vapid = vapidKeys()

  await writeFile(join(dir, 'livekit.yaml'), JSON.stringify({
    port: livekitPort,
    bind_addresses: ['127.0.0.1'],
    rtc: { tcp_port: livekitPort + 1, udp_port: livekitPort + 2, use_external_ip: false, node_ip: '127.0.0.1' },
    keys: { [KEY]: SECRET },
    logging: { level: 'warn' }
  }))

  const children: ChildProcess[] = []
  async function run(name: string, command: string, args: string[], extra: Record<string, string> = {}) {
    const log = join(dir, `${name}.log`)
    const file = await open(log, 'w')
    const child = spawn(command, args, {
      // Not the repo: Bun would load its .env, which can point at production
      cwd: dir,
      env: { PATH: process.env.PATH, HOME: process.env.HOME, ...extra },
      stdio: ['ignore', file.fd, file.fd]
    })
    children.push(child)
    await file.close()
    return { child, log }
  }
  async function stop() {
    await Promise.all(children.map(child => new Promise<void>((resolve) => {
      if (child.exitCode !== null || child.signalCode !== null) return resolve()
      child.once('exit', () => resolve())
      child.kill('SIGKILL')
    })))
    await rm(dir, { recursive: true, force: true })
  }

  try {
    const { livekitBinary } = await import('./livekit-binary')
    const server = await run('livekit', livekitBinary, ['--config', 'livekit.yaml'])
    // The build bakes in whatever .env held, so every setting that reaches out is replaced
    const app = await run('app', 'bun', [join(import.meta.dirname, '../.output/server/index.mjs')], {
      PORT: String(appPort),
      HOST: '127.0.0.1',
      NUXT_LIVEKIT_KEY: KEY,
      NUXT_LIVEKIT_SECRET: SECRET,
      NUXT_PUBLIC_LIVEKIT_URL: `ws://${livekit}`,
      NUXT_PUBLIC_SITE_URL: url,
      NUXT_PUBLIC_FILE_STORAGE_MOUNT: join(dir, 'uploads'),
      NUXT_DATA_DIR: join(dir, 'data'),
      NUXT_PUBLIC_DAEMON_ENABLED: 'false',
      NUXT_OPENROUTER_API_KEY: 'e2e-disabled',
      NUXT_EVENTS_TOKEN: 'e2e',
      NUXT_PUBLIC_VAPID_PUBLIC_KEY: vapid.publicKey,
      NUXT_VAPID_PRIVATE_KEY: vapid.privateKey,
      NUXT_VAPID_SUBJECT: 'https://example.com',
      ...env
    })
    await Promise.all([
      waitFor(`http://${livekit}`, server.child, server.log),
      waitFor(`${url}/api/room-presence`, app.child, app.log)
    ])
    const page = await fetch(url).then(response => response.text())
    if (!page.includes(`ws://${livekit}`)) throw new Error('The app isn\'t using the test LiveKit server')
  } catch (error) {
    await stop()
    throw error
  }

  return {
    url,
    dir,
    rooms: new RoomServiceClient(`http://${livekit}`, KEY, SECRET),
    async token(identity) {
      const token = new AccessToken(KEY, SECRET, { identity, ttl: '10m' })
      token.addGrant({ roomJoin: true, room: ROOM })
      return token.toJwt()
    },
    stop
  }
}
