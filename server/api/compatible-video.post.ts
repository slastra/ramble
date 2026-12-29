import { getRoomServiceClient } from '../utils/livekit'

// A browser that can't play AV1 says so here (or takes it back) while it's in the room.
// It lands in the caller's participant metadata, which everyone else watches. The server
// does it because the LiveKit grant to edit your own metadata also lets you change your name.
export default defineEventHandler(async (event) => {
  rateLimit(event, 'compatible-video', 10, 60_000)
  const { livekitIdentity: identity, livekitRoom: room } = event.context
  if (!identity || !room) throw createError({ statusCode: 401, statusMessage: 'Join the room first' })

  const { on } = await readBody<{ on: boolean }>(event)
  const client = getRoomServiceClient()
  const participant = await client.getParticipant(room, identity).catch(() => null)
  if (!participant) throw createError({ statusCode: 404, statusMessage: 'You\'re not in the room' })

  const metadata = JSON.parse(participant.metadata || '{}') as ParticipantMetadata
  metadata.compatibleVideo = on === true || undefined
  await client.updateParticipant(room, identity, { metadata: JSON.stringify(metadata) })
  return { success: true }
})
