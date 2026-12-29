import { execFileSync } from 'node:child_process'
import { createDecipheriv, createECDH, hkdfSync, randomBytes } from 'node:crypto'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { createServer } from 'node:https'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { ROOM, startStack } from './stack'

// A stand-in for the browser's side of Web Push (RFC 8291)
const device = createECDH('prime256v1')
device.generateKeys()
const auth = randomBytes(16)
const derive = (salt: Buffer, key: Buffer, info: string | Buffer, length: number) =>
  Buffer.from(hkdfSync('sha256', key, salt, info, length))

function decrypt(body: Buffer): string {
  const salt = body.subarray(0, 16)
  const keyEnd = 21 + body[20]!
  const sender = body.subarray(21, keyEnd)
  const info = Buffer.concat([Buffer.from('WebPush: info\0'), device.getPublicKey(), sender])
  const key = derive(auth, device.computeSecret(sender), info, 32)
  const decipher = createDecipheriv('aes-128-gcm',
    derive(salt, key, 'Content-Encoding: aes128gcm\0', 16), derive(salt, key, 'Content-Encoding: nonce\0', 12))
  decipher.setAuthTag(body.subarray(-16))
  const padded = Buffer.concat([decipher.update(body.subarray(keyEnd, -16)), decipher.final()])
  return padded.subarray(0, padded.lastIndexOf(2)).toString()
}

test('notifications go to people who are away', async ({}, { parallelIndex }) => {
  const dir = await mkdtemp(join(tmpdir(), 'ramble-push-'))
  const [key, cert] = [join(dir, 'key.pem'), join(dir, 'cert.pem')]
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', cert, '-days', '2',
    '-subj', '/CN=localhost', '-addext', 'subjectAltName=DNS:localhost'], { stdio: 'ignore' })

  const received: string[] = []
  let gone = false
  const service = createServer({ key: await readFile(key), cert: await readFile(cert) }, (request, response) => {
    const chunks: Buffer[] = []
    request.on('data', (chunk: Buffer) => chunks.push(chunk))
    request.on('end', () => {
      if (!gone) received.push(decrypt(Buffer.concat(chunks)))
      response.writeHead(gone ? 410 : 201).end()
    })
  })
  const port = 4510 + parallelIndex
  await new Promise<void>(resolve => service.listen(port, '127.0.0.1', resolve))

  // Trusts the stand-in's certificate, so it needs a server of its own
  const stack = await startStack(20 + parallelIndex, { NODE_EXTRA_CA_CERTS: cert })
  try {
    const post = async (path: string, identity: string, body: object) => {
      const response = await fetch(stack.url + path, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'authorization': `Bearer ${await stack.token(identity)}` },
        body: JSON.stringify(body)
      })
      expect(response.status, path).toBe(200)
    }
    const message = (author: string) => ({ author, content: 'hello **there**', type: 'message', room: ROOM, timestamp: Date.now() })
    const endpoint = `https://localhost:${port}/device`
    const keys = { p256dh: device.getPublicKey('base64url'), auth: auth.toString('base64url') }

    await post('/api/push/subscribe', 'Away', { subscription: { endpoint, keys }, events: { messages: true, joins: true } })
    await post('/api/push/test', 'Away', { endpoint })
    await post('/api/broadcast-message', 'Bob', message('Bob'))
    await expect.poll(() => received.length).toBe(2)
    expect(received[0]).toContain('Notifications are working')
    expect(JSON.parse(received[1]!)).toMatchObject({ title: 'Bob', body: 'hello there' })

    // Never to whoever wrote it
    await post('/api/broadcast-message', 'Away', message('Away'))
    // And a device its push service has dropped is forgotten
    gone = true
    await post('/api/broadcast-message', 'Bob', message('Bob'))
    await expect.poll(() => readFile(join(stack.dir, 'data/push-subscriptions.json'), 'utf8')).toBe('[]')
    expect(received).toHaveLength(2)
  } finally {
    await stack.stop()
    service.close()
    await rm(dir, { recursive: true })
  }
})
