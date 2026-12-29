import { button, expect, say, test } from './fixtures'
import { ROOM } from './stack'

test('an expired token renews itself', async ({ join }) => {
  const ann = await join('Ann')
  const calls: string[] = []
  ann.on('response', response => calls.push(`${new URL(response.url()).pathname} ${response.status()}`))
  await ann.evaluate(() => {
    const now = Date.now.bind(Date)
    Date.now = () => now() + 9.5 * 60_000
  })
  await say(ann, 'still here')
  await expect.poll(() => calls).toContain('/api/broadcast-message 200')
  expect(calls).toContain('/api/livekit-token 200')
})

test('being removed says so, and rejoining keeps the chat', async ({ join, stack }) => {
  const ann = await join('Ann')
  await say(ann, 'remember this')
  await stack.rooms.removeParticipant(ROOM, 'Ann')
  await expect(ann.getByText('You were removed')).toBeVisible()
  await button(ann, 'Rejoin').click()
  await expect(ann.getByText('remember this')).toBeVisible()
})

test('a second tab takes over from the first', async ({ join, stack }) => {
  const ann = await join('Ann')
  const second = await ann.context().newPage()
  await second.goto(stack.url)
  await button(second, 'Join Chat').click()
  await expect(ann.getByText('You joined somewhere else')).toBeVisible()
})

test('/ingress viewers stay out of the room', async ({ join, stack }) => {
  const ann = await join('Ann')
  const viewer = await ann.context().newPage()
  await viewer.goto(`${stack.url}/ingress`)
  await expect.poll(async () => (await stack.rooms.listParticipants(ROOM)).length).toBe(2)
  await expect(button(ann, '1 in the room, show people and bots')).toBeVisible()
})
