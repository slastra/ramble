import { button, expect, playing, test } from './fixtures'

const talking = '[data-talking="true"]'

test('camera, microphone and screen reach the others', async ({ join }) => {
  const ann = await join('Ann')
  const ben = await join('Ben')
  await button(ben, 'Camera').click()
  // The first camera of a visit brings the microphone with it
  await expect(button(ben, 'Microphone')).toHaveAttribute('aria-pressed', 'true')
  await button(ben, 'Screen share').click()
  await expect.poll(() => playing(ann)).toHaveLength(2)
  await expect.poll(() => ann.evaluate(() =>
    [...document.querySelectorAll('audio')].some(audio => audio.srcObject && !audio.paused))).toBe(true)

  // Muting on purpose sticks, even when the camera is turned on again
  await button(ben, 'Microphone').click()
  await button(ben, 'Camera').click()
  await expect(button(ben, 'Camera')).toHaveAttribute('aria-pressed', 'false')
  await button(ben, 'Camera').click()
  await expect(button(ben, 'Camera')).toHaveAttribute('aria-pressed', 'true')
  await expect(button(ben, 'Microphone')).toHaveAttribute('aria-pressed', 'false')
})

test('full screen shows who is talking and closes with the share', async ({ join }) => {
  const ann = await join('Ann')
  const ben = await join('Ben')
  const cal = await join('Cal')
  await button(ben, 'Screen share').click()
  // Chrome's fake microphone beeps once a second
  await button(cal, 'Microphone').click()
  await ann.getByLabel('Ben\'s screen').click()
  await expect(button(ann, 'Close')).toBeVisible()
  await expect(ann.locator(talking)).toContainText('Cal')

  // Controls fade while nothing moves; whoever's talking stays
  await expect(button(ann, 'Close').locator('xpath=ancestor::div[contains(@class, "top-4")]')).toHaveCSS('opacity', '0')
  await expect(ann.locator(talking)).toHaveCSS('opacity', '1')

  await button(cal, 'Microphone').click()
  await expect(ann.locator('[data-talking]')).toHaveCount(0)
  await button(ben, 'Screen share').click()
  await expect(button(ann, 'Close')).toHaveCount(0)
})

test('tiles move with the voice', async ({ join }) => {
  const ann = await join('Ann')
  const ben = await join('Ben')
  const inked = () => ann.evaluate(() => {
    const canvas = document.querySelector<HTMLCanvasElement>('canvas.text-primary')
    if (!canvas?.width) return 0
    const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height)
    return data.filter((value, i) => i % 4 === 3 && value > 0).length
  })
  await button(ben, 'Microphone').click()
  await expect.poll(inked, { intervals: [50] }).toBeGreaterThan(0)
  await button(ben, 'Camera').click()
  await expect.poll(() => playing(ann)).toHaveLength(1)
  await expect.poll(inked, { intervals: [50] }).toBeGreaterThan(0)
  await button(ben, 'Microphone').click()
  await expect(ann.locator('canvas.text-primary')).toHaveCount(0)
})

test('closing the screen picker asks once and says nothing', async ({ join }) => {
  const ann = await join('Ann')
  await ann.evaluate(() => {
    navigator.mediaDevices.getDisplayMedia = async () => {
      document.body.dataset.asked = String(Number(document.body.dataset.asked ?? 0) + 1)
      throw new DOMException('Permission denied', 'NotAllowedError')
    }
  })
  await button(ann, 'Screen share').click()
  await expect(ann.locator('body')).toHaveAttribute('data-asked', '1')
  await ann.waitForTimeout(500)
  await expect(ann.locator('body')).toHaveAttribute('data-asked', '1')
  await expect(ann.getByText('Couldn\'t share')).toHaveCount(0)
})
