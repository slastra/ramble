import type { Page } from '@playwright/test'
import { button, expect, playing, test } from './fixtures'

// Collects peer connections, and makes AV1 look like it never decodes
const BROKEN_AV1 = `
  window.peers = []
  const Peer = window.RTCPeerConnection
  window.RTCPeerConnection = class extends Peer {
    constructor(...args) { super(...args); window.peers.push(this) }
  }
  const getStats = RTCRtpReceiver.prototype.getStats
  RTCRtpReceiver.prototype.getStats = async function () {
    const report = await getStats.call(this)
    const changed = new Map()
    report.forEach((stat, id) => {
      const av1 = stat.type === 'inbound-rtp' && report.get(stat.codecId)?.mimeType === 'video/AV1'
      changed.set(id, av1 ? { ...stat, framesDecoded: 0 } : stat)
    })
    return changed
  }
`

const receiving = (page: Page) => page.evaluate(async () => {
  const codecs: string[] = []
  for (const peer of (window as Window & { peers?: RTCPeerConnection[] }).peers ?? []) {
    const report = await peer.getStats()
    report.forEach((stat: RTCInboundRtpStreamStats) => {
      if (stat.type === 'inbound-rtp' && stat.kind === 'video' && stat.framesDecoded && stat.codecId) {
        codecs.push((report.get(stat.codecId) as { mimeType: string }).mimeType)
      }
    })
  }
  return codecs
})

test('a browser that can\'t play AV1 gets VP8 without leaving the room', async ({ join }) => {
  const wil = await join('Wil')
  const xan = await join('Xan')
  await button(wil, 'Screen share').click()
  await xan.getByLabel('Wil\'s screen').click()
  await expect(button(xan, 'Close')).toBeVisible()

  const val = await join('Val', { init: BROKEN_AV1 })
  await button(val, 'Microphone').click()
  await expect.poll(() => receiving(val)).toEqual(['video/AV1'])
  await expect.poll(() => receiving(val), { timeout: 15_000 }).toEqual(['video/VP8'])
  await expect(val.getByText('Changing video format')).toHaveCount(0)
  await expect(val.getByText('can\'t play')).toHaveCount(0)

  // Nobody else is disturbed: Val's mic, Wil's share, and Xan's full screen view
  await expect(button(val, 'Microphone')).toHaveAttribute('aria-pressed', 'true')
  await expect(button(wil, 'Screen share')).toHaveAttribute('aria-pressed', 'true')
  await expect(button(xan, 'Close')).toHaveCount(1)
  await expect.poll(async () => (await playing(xan)).length).toBeGreaterThan(0)

  // Turned off in Settings, the next share is AV1 again
  await button(val, 'Settings').click()
  const compatible = val.getByRole('switch', { name: 'Compatible video' })
  await expect(compatible).toBeChecked()
  await compatible.click()
  await expect(compatible).not.toBeChecked()
  await val.waitForTimeout(500)
  await button(wil, 'Screen share').click()
  await expect(button(wil, 'Screen share')).toHaveAttribute('aria-pressed', 'false')
  await button(wil, 'Screen share').click()
  await expect.poll(() => receiving(val)).toEqual(['video/AV1'])
})
