import { test as base, expect } from '@playwright/test'
import type { BrowserContextOptions, Page } from '@playwright/test'
import { ROOM, startStack } from './stack'
import type { Stack } from './stack'

interface JoinOptions extends BrowserContextOptions {
  // Runs in the page before the app does
  init?: string
}

interface Fixtures {
  join: (name: string, options?: JoinOptions) => Promise<Page>
}

export const test = base.extend<Fixtures, { stack: Stack }>({
  launchOptions: [async ({}, use) => {
    await use({
      args: [
        '--use-fake-ui-for-media-stream',
        '--use-fake-device-for-media-stream',
        '--auto-select-desktop-capture-source=Entire screen',
        '--autoplay-policy=no-user-gesture-required'
      ]
    })
  }, { scope: 'worker' }],

  stack: [async ({}, use, { parallelIndex }) => {
    const stack = await startStack(parallelIndex)
    await use(stack)
    await stack.stop()
  }, { scope: 'worker' }],

  // Join the room as someone new, in a browser profile of their own
  join: async ({ browser, stack }, use, testInfo) => {
    // Anyone left over from the last test would still have a tile
    await stack.rooms.deleteRoom(ROOM).catch(() => {})
    const errors: string[] = []
    const contexts: { close: () => Promise<void> }[] = []

    await use(async (name, { init, ...options } = {}) => {
      const context = await browser.newContext({
        viewport: { width: 1440, height: 900 },
        permissions: ['camera', 'microphone'],
        ...options
      })
      contexts.push(context)
      if (init) await context.addInitScript(init)
      // The app's rate limits are per address; give everyone their own
      const address = `10.${testInfo.workerIndex % 250}.${testInfo.line % 250}.${contexts.length}`
      await context.route(`${stack.url}/api/**`, (route, request) =>
        route.continue({ headers: { ...request.headers(), 'x-forwarded-for': address } }))

      const page = await context.newPage()
      page.on('pageerror', error => errors.push(`${name}: ${error.message}`))
      await page.goto(stack.url)
      await page.getByLabel('Your Name').fill(name)
      await page.getByRole('button', { name: 'Join Chat' }).click()
      // By attribute: on phones the open chat hides the toolbar from the accessibility tree
      await expect(page.locator('[aria-label="Settings"]')).toBeAttached()
      return page
    })

    await Promise.all(contexts.map(context => context.close()))
    expect(errors, 'uncaught errors in the page').toEqual([])
  }
})

export { expect }

export const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
export const composer = (page: Page) => page.getByPlaceholder('Type a message')

export async function say(page: Page, text: string) {
  await composer(page).fill(text)
  await composer(page).press('Enter')
}

/** Sizes of the videos actually playing. */
export const playing = (page: Page) => page.evaluate(() =>
  [...document.querySelectorAll('video')].filter(video => video.videoWidth > 0 && !video.paused).map(video => video.videoWidth))

export const phone: BrowserContextOptions = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }
