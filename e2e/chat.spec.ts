import { button, composer, expect, phone, say, test } from './fixtures'

test('messages and typing reach the others', async ({ join }) => {
  const ann = await join('Ann')
  const ben = await join('Ben')
  await composer(ben).pressSequentially('hello there', { delay: 20 })
  await expect(ann.getByText('Ben is typing')).not.toHaveCount(0)
  await composer(ben).press('Enter')
  await expect(ann.getByText('hello there')).toBeVisible()
  await expect(ann.getByText('Ben is typing')).toHaveCount(0)
})

test('files are shared, shown and downloaded', async ({ join, stack }) => {
  const ann = await join('Ann')
  const ben = await join('Ben')
  const jpeg = await ann.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 640
    canvas.height = 360
    canvas.getContext('2d')!.fillRect(0, 0, 640, 360)
    return canvas.toDataURL('image/jpeg').split(',')[1]!
  })
  ann.once('filechooser', chooser => chooser.setFiles([
    { name: 'IMG_1.jpeg', mimeType: 'image/jpeg', buffer: Buffer.from(jpeg, 'base64') },
    { name: 'notes.md', mimeType: '', buffer: Buffer.from('# hi') }
  ]))
  await button(ann, 'Attach files').click()
  await expect(ann.getByText('notes.md')).toBeVisible()
  await composer(ann).fill('two files')
  await button(ann, 'Send').click()

  const image = ben.locator('img[alt="IMG_1.jpeg"]')
  await expect.poll(() => image.evaluate((element: HTMLImageElement) => element.naturalWidth)).toBe(640)
  const download = await ben.request.get(stack.url + await ben.locator('a[download="notes.md"]').getAttribute('href'))
  expect(await download.text()).toBe('# hi')
  expect(download.headers()['content-disposition']).toContain('notes.md')

  const range = await ben.request.get(stack.url + await image.getAttribute('src'), { headers: { Range: 'bytes=0-9' } })
  expect(range.status()).toBe(206)
  expect((await range.body()).length).toBe(10)

  await image.click()
  await expect(button(ben, 'Close')).toBeVisible()
})

test('pasted images attach and programs are refused', async ({ join }) => {
  const ann = await join('Ann')
  await composer(ann).evaluate((box) => {
    for (const [name, type] of [['bad.exe', 'application/x-msdownload'], ['pasted.png', 'image/png']] as const) {
      const clipboardData = new DataTransfer()
      clipboardData.items.add(new File([new Uint8Array(10)], name, { type }))
      box.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }))
    }
  })
  await expect(ann.getByText('pasted.png')).toBeVisible()
  await expect(ann.getByText('bad.exe', { exact: true })).toHaveCount(0)
})

test('downloads stay inside the uploads folder', async ({ stack, request }) => {
  const response = await request.get(`${stack.url}/api/download/uploads/2024/01/..%2f..%2f..%2fdata%2fpush-subscriptions.json`)
  expect([400, 404]).toContain(response.status())
})

test('a message that fails to send can be retried', async ({ join }) => {
  const ann = await join('Ann')
  const ben = await join('Ben')
  await ann.evaluate(() => {
    const send = RTCDataChannel.prototype.send
    RTCDataChannel.prototype.send = () => {
      throw new Error('offline')
    }
    addEventListener('restore', () => {
      RTCDataChannel.prototype.send = send
    })
  })
  await say(ann, 'take two')
  await expect(ann.getByText('Not sent')).toBeVisible()
  await ann.evaluate(() => dispatchEvent(new Event('restore')))
  await button(ann, 'Try again').click()
  await expect(ben.getByText('take two')).toBeVisible()
  await expect(ann.getByText('Not sent')).toHaveCount(0)
})

test('phones count what arrives while the chat is closed', async ({ join }) => {
  const ann = await join('Ann')
  const mo = await join('Mo', phone)
  await expect(mo.getByRole('dialog')).toBeVisible()
  await mo.keyboard.press('Escape')
  await expect(mo.getByRole('dialog')).toHaveCount(0)
  await expect(button(mo, 'Open chat')).toBeVisible()
  await say(ann, 'one')
  await say(ann, 'two')
  await expect(mo).toHaveTitle('(2) Ramble')
  await button(mo, 'Open chat, 2 new').click()
  await expect(mo).toHaveTitle('Ramble')
})

test('the chat keeps up with a burst of tall messages, and stays put for someone reading back', async ({ join }) => {
  const ann = await join('Ann')
  const ben = await join('Ben')
  const jump = ann.locator('[aria-label*="latest"]')

  for (let i = 1; i <= 6; i++) {
    await say(ben, `${i} ${'a long story about nothing much '.repeat(12)}`)
    await ann.waitForTimeout(120)
  }
  await expect(ann.getByText(/^6 a long story/)).toBeInViewport({ ratio: 1 })
  await expect(jump).toHaveCount(0)

  await ann.getByText(/^6 a long story/).hover()
  await ann.mouse.wheel(0, -600)
  await expect(jump).toBeVisible()
  await say(ben, 'one more')
  await expect(ann.getByText('1 new')).toBeVisible()
  await expect(ann.getByText('one more', { exact: true })).not.toBeInViewport()
})
