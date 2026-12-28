import { RoomEvent } from 'livekit-client'
import type { RemoteParticipant } from 'livekit-client'
import type { ChatMessage, ChatPacket, TypingPacket } from '../../shared/types/chat'
import type { EventEmitter } from './useEventEmitter'
import type { UseLiveKitRoomReturn } from './useLiveKitRoom'

export interface LiveKitChatEvents {
  messageReceived: [message: ChatMessage]
}

export interface UseLiveKitChatOptions {
  liveKitRoom: UseLiveKitRoomReturn
  userId: string
  userName: string
}

export interface UseLiveKitChatReturn {
  messages: Readonly<Ref<readonly ChatMessage[]>>
  typingUsers: ComputedRef<string[]>
  // Ids of our messages that didn't go out
  failedIds: Readonly<Ref<ReadonlySet<string>>>

  // Resolves to false when it couldn't be sent; the message stays, marked for retry
  sendMessage: (content: string) => Promise<boolean>
  retryMessage: (id: string) => Promise<boolean>
  // Call on every keystroke; stops by itself when they pause
  notifyTyping: () => void
  stopTyping: () => void
  addLocalSystemMessage: (content: string) => void

  on: EventEmitter<LiveKitChatEvents>['on']
  off: EventEmitter<LiveKitChatEvents>['off']
}

const MAX_HISTORY = 1000

// While someone types they repeat "start"; a pause this long sends "stop"
const TYPING_REPEAT_MS = 2000
const TYPING_PAUSE_MS = 1500
// People's typing packets can be lost, so theirs lapses soon after the last one. Bots send
// a single reliable "start" and can take a while to answer.
const TYPING_EXPIRES_MS = 5000
const BOT_TYPING_EXPIRES_MS = 45_000

export function useLiveKitChat(options: UseLiveKitChatOptions): UseLiveKitChatReturn {
  const { liveKitRoom, userId, userName } = options
  const { room } = liveKitRoom

  const messages = ref<ChatMessage[]>([])
  const failedIds = ref(new Set<string>())
  const events = useEventEmitter<LiveKitChatEvents>()
  const { playSound } = useSoundManager()

  const generateId = () => `${userId}-${Date.now()}-${Math.random().toString(36).slice(2, 11)}`

  function addMessageToHistory(message: ChatMessage) {
    messages.value.push(message)
    if (messages.value.length > MAX_HISTORY) messages.value.splice(0, messages.value.length - MAX_HISTORY)
    events.emit('messageReceived', message)
  }

  async function publish(packet: ChatPacket, reliable: boolean): Promise<void> {
    if (!room.value) throw new Error('Room not connected')
    await room.value.localParticipant.publishData(new TextEncoder().encode(JSON.stringify(packet)), { reliable })
  }

  // Who's typing: sender id to name, each with a timer that clears a lost "stop"
  const typing = ref(new Map<string, string>())
  const typingTimers = new Map<string, ReturnType<typeof setTimeout>>()
  const typingUsers = computed(() => [...typing.value.values()])

  function clearTyping(id: string) {
    clearTimeout(typingTimers.get(id))
    typingTimers.delete(id)
    typing.value.delete(id)
  }

  function showTyping(packet: TypingPacket) {
    clearTyping(packet.userId)
    if (packet.content !== 'start') return
    typing.value.set(packet.userId, packet.userName)
    const expires = packet.userId.startsWith('bot-') ? BOT_TYPING_EXPIRES_MS : TYPING_EXPIRES_MS
    typingTimers.set(packet.userId, setTimeout(clearTyping, expires, packet.userId))
  }

  function handleDataReceived(data: Uint8Array) {
    let packet: ChatPacket
    try {
      packet = JSON.parse(new TextDecoder().decode(data)) as ChatPacket
    } catch (error) {
      console.error('[LiveKit Chat] Failed to decode message:', error)
      return
    }

    if (packet.type === 'typing') {
      if (packet.userId !== userId) showTyping(packet)
      return
    }
    if (messages.value.some(m => m.id === packet.id)) return

    // A real message ends their typing indicator, even if the "stop" was lost
    clearTyping(packet.userId)
    addMessageToHistory(packet)
    if (packet.userId !== userId && packet.type !== 'system') {
      playSound(packet.type === 'bot' ? 'aiResponse' : 'messageReceived')
    }
  }

  // Typing packets carry the sender's client id, so match people who leave by name
  function handleParticipantDisconnected(participant: RemoteParticipant) {
    const name = participant.name || participant.identity
    for (const [id, typist] of typing.value) {
      if (typist === name) clearTyping(id)
    }
  }

  async function deliver(message: ChatMessage): Promise<boolean> {
    try {
      await publish(message, true)
    } catch (error) {
      console.error('[LiveKit Chat] Failed to send message:', error)
      failedIds.value.add(message.id)
      return false
    }
    failedIds.value.delete(message.id)
    playSound('messageSent')

    // Tell the server too, for ramble-daemon and push notifications. The chat doesn't wait.
    liveKitRoom.authHeaders().then(headers => $fetch('/api/broadcast-message', {
      method: 'POST',
      headers,
      body: {
        author: userName,
        content: message.content,
        type: message.type,
        room: liveKitRoom.roomName,
        timestamp: message.timestamp
      }
    })).catch(() => {})
    return true
  }

  async function sendMessage(content: string): Promise<boolean> {
    stopTyping()
    const message: ChatMessage = { type: 'message', id: generateId(), userId, userName, content, timestamp: Date.now() }
    // Shown right away: LiveKit doesn't send our own messages back to us
    addMessageToHistory(message)
    return deliver(message)
  }

  async function retryMessage(id: string): Promise<boolean> {
    const message = messages.value.find(m => m.id === id)
    return message ? deliver(message) : false
  }

  let lastTypingSent = 0
  let pauseTimer: ReturnType<typeof setTimeout> | undefined

  function sendTyping(content: TypingPacket['content']) {
    // Lossy and unimportant: a failure here only means no typing dots
    publish({ type: 'typing', id: generateId(), userId, userName, content, timestamp: Date.now() }, false).catch(() => {})
  }

  function notifyTyping() {
    clearTimeout(pauseTimer)
    pauseTimer = setTimeout(stopTyping, TYPING_PAUSE_MS)
    if (Date.now() - lastTypingSent < TYPING_REPEAT_MS) return
    lastTypingSent = Date.now()
    sendTyping('start')
  }

  function stopTyping() {
    clearTimeout(pauseTimer)
    if (!lastTypingSent) return
    lastTypingSent = 0
    sendTyping('stop')
  }

  // Only to our own history; nobody else sees it
  function addLocalSystemMessage(content: string): void {
    addMessageToHistory({ type: 'system', id: generateId(), userId: 'system', userName: 'System', content, timestamp: Date.now() })
  }

  watch(room, (current, _previous, onCleanup) => {
    if (!current) return
    current.on(RoomEvent.DataReceived, handleDataReceived)
    current.on(RoomEvent.ParticipantDisconnected, handleParticipantDisconnected)
    onCleanup(() => {
      current.off(RoomEvent.DataReceived, handleDataReceived)
      current.off(RoomEvent.ParticipantDisconnected, handleParticipantDisconnected)
      for (const id of [...typing.value.keys()]) clearTyping(id)
    })
  }, { immediate: true })

  onUnmounted(() => clearTimeout(pauseTimer))

  return {
    messages,
    typingUsers,
    failedIds,
    sendMessage,
    retryMessage,
    notifyTyping,
    stopTyping,
    addLocalSystemMessage,
    on: events.on,
    off: events.off
  }
}
