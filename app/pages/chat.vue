<script setup lang="ts">
import { DisconnectReason } from 'livekit-client'
import type { RemoteParticipant } from 'livekit-client'
import type { ChatMessage } from '../../shared/types/chat'

definePageMeta({
  middleware: 'auth'
})

const { clientId, userName } = useUser()

const isReady = ref(false)
const isSettingsOpen = ref(false)

// Initialize LiveKit room
const liveKitRoom = useLiveKitRoom({
  roomName: ROOM_NAME,
  participantName: userName.value || 'Anonymous',
  participantMetadata: {
    userId: clientId.value
  },
  autoConnect: true,
  adaptiveStream: true
})

// Initialize LiveKit chat
const liveKitChat = useLiveKitChat({
  liveKitRoom,
  userId: clientId.value,
  userName: userName.value || 'Anonymous'
})

// Initialize LiveKit bot integration
const liveKitBots = useLiveKitBots({
  liveKitChat,
  liveKitRoom,
  userName: userName.value || 'Anonymous'
})

// Everyone else's sound: microphones, and what their shared screens play. Never our own,
// which would echo.
const audioTracks = computed(() => liveKitRoom.remoteParticipants.value.flatMap(({ identity }) => [
  { key: `${identity}:mic`, track: liveKitRoom.getAudioTrack(identity) },
  { key: `${identity}:screen`, track: liveKitRoom.getScreenShareAudioTrack(identity) }
]).filter(({ track }) => track))

// People in the room as the chat shows them (no bots, stream, or viewers)
const { members } = useRoomMembers(liveKitRoom)
const memberAvatars = computed(() => members.value.map(member => ({
  src: useDiceBearAvatar(member.name).value,
  alt: member.name
})))

const { enabled: soundsEnabled } = useSoundSettings()

const connectionLabel = computed(() => {
  if (!liveKitRoom.isConnected.value) return liveKitRoom.isConnecting.value ? 'Reconnecting…' : 'Disconnected'
  return isDaemonConnected.value ? 'Connected · desktop notifications on' : 'Connected'
})

// Detect viewport size (large breakpoint is 1024px in Tailwind)
const isLargeViewport = useMediaQuery('(min-width: 1024px)')

// `open` only drives the sidebar's mobile slideover. Leaving it open on desktop keeps
// that (CSS-hidden) modal mounted, which locks the page with pointer-events: none.
// So: open by default on small screens only, and close it when the window widens.
const isChatVisible = ref(!isLargeViewport.value)
watch(isLargeViewport, (large) => {
  if (large) isChatVisible.value = false
})

// Computed: chat is visible if large viewport OR manually opened on small screens
const chatActuallyVisible = computed(() => isLargeViewport.value || isChatVisible.value)

// Initialize daemon sync with chat visibility tracking
const { isDaemonConnected } = useDaemonSync(chatActuallyVisible)

// Provide instances to child components
provide(LiveKitRoomKey, liveKitRoom)
provide(LiveKitChatKey, liveKitChat)
provide(LiveKitBotsKey, liveKitBots)

const { playSound } = useSoundManager()
const { applySavedDevices } = useMediaControls(liveKitRoom)
const push = usePushNotifications(liveKitRoom.authHeaders)

// Messages that arrived while the chat was out of sight: a count on the phone's chat
// button and in the tab title
const visibility = useDocumentVisibility()
const isReadingChat = computed(() => visibility.value === 'visible' && chatActuallyVisible.value)
const unread = ref(0)
watch(isReadingChat, (reading) => {
  if (reading) unread.value = 0
})
useHead({ title: () => unread.value > 0 ? `(${unread.value}) Ramble` : 'Ramble' })

// Named handlers for event listener cleanup
const handleParticipantConnected = (participant: RemoteParticipant) => {
  // /ingress viewers and the OBS stream come and go without a word
  if (isHiddenFromChat(participant.identity)) return
  const name = participant.name || participant.identity
  liveKitChat.addLocalSystemMessage(`${name} joined the chat`)
  playSound('userJoined')
  push.notifyLocally('joins', 'Ramble', `${name} joined the room`).catch(() => {})
}

// People's messages (not bots or system notes) notify while this tab is in the background
const handleMessageReceived = (message: ChatMessage) => {
  if (message.userId === clientId.value || message.type === 'system') return
  if (!isReadingChat.value) unread.value++
  if (message.type !== 'message') return
  push.notifyLocally('messages', message.userName, messagePreview(message.content)).catch(() => {})
}

const handleParticipantDisconnected = (participant: RemoteParticipant) => {
  if (isHiddenFromChat(participant.identity)) return
  liveKitChat.addLocalSystemMessage(`${participant.name || participant.identity} left the chat`)
  playSound('userLeft')
}

const handleConnected = () => {
  isReady.value = true
  applySavedDevices()
  // Tell this device's subscription who we joined as, and announce the arrival to
  // anyone who's away and wants joins (the server ignores repeats for a few minutes)
  push.sync().catch(() => {})
  liveKitRoom.authHeaders()
    .then(headers => $fetch('/api/push/joined', { method: 'POST', headers }))
    .catch(() => {})
}

const handleDisconnected = () => {
  isReady.value = false
}

// When the join fails (token, signalling, or the media connection timing out) or the room
// drops us, say what happened and offer the way back instead of spinning forever
const problem = computed((): { title: string, description: string } | null => {
  if (isReady.value || liveKitRoom.isConnecting.value) return null
  switch (liveKitRoom.disconnectReason.value) {
    case null: break
    case DisconnectReason.DUPLICATE_IDENTITY:
      return { title: 'You joined somewhere else', description: 'You\'re in the room from another tab or device. Rejoin to move the call back here.' }
    case DisconnectReason.PARTICIPANT_REMOVED:
      return { title: 'You were removed from the room', description: 'You can rejoin if that was a mistake.' }
    default:
      return { title: 'You lost the connection', description: 'The room is still there. Check your internet, then rejoin.' }
  }
  if (!liveKitRoom.error.value) return null
  return {
    title: 'Couldn\'t connect to the room',
    description: 'Check your connection and try again. If it keeps happening, a firewall or VPN may be blocking calls.'
  }
})
const rejoin = () => liveKitRoom.connect().catch(() => {})
const problemActions = computed(() => [
  { label: liveKitRoom.disconnectReason.value === null ? 'Try again' : 'Rejoin', icon: 'i-ri-refresh-line', onClick: rejoin },
  { label: 'Back', icon: 'i-ri-arrow-left-line', color: 'neutral' as const, variant: 'subtle' as const, to: '/' }
])

// Back online after losing the connection: rejoin without being asked
useEventListener('online', () => {
  const reason = liveKitRoom.disconnectReason.value
  if (problem.value && reason !== DisconnectReason.DUPLICATE_IDENTITY && reason !== DisconnectReason.PARTICIPANT_REMOVED) rejoin()
})

onMounted(() => {
  push.refresh().catch(() => {})
  liveKitChat.on('messageReceived', handleMessageReceived)
  liveKitRoom.on('participantConnected', handleParticipantConnected)
  liveKitRoom.on('participantDisconnected', handleParticipantDisconnected)
  liveKitRoom.on('connected', handleConnected)
  liveKitRoom.on('disconnected', handleDisconnected)
})

onUnmounted(() => {
  liveKitChat.off('messageReceived', handleMessageReceived)
  liveKitRoom.off('participantConnected', handleParticipantConnected)
  liveKitRoom.off('participantDisconnected', handleParticipantDisconnected)
  liveKitRoom.off('connected', handleConnected)
  liveKitRoom.off('disconnected', handleDisconnected)
})

async function leave() {
  await liveKitRoom.disconnect()
  await navigateTo('/')
}
</script>

<template>
  <div>
    <UDashboardGroup v-if="isReady">
      <UDashboardSidebar
        v-model:open="isChatVisible"
        resizable
        :min-size="25"
        :default-size="30"
        :max-size="50"
        :ui="{ body: 'flex flex-col' }"
        class="bg-elevated/50"
      >
        <template #header>
          <div class="flex items-center justify-between w-full gap-2">
            <div class="flex items-center gap-3 min-w-0">
              <h2 class="font-semibold text-highlighted">
                Chat
              </h2>

              <!-- Who's here; opens the member and bot list -->
              <UPopover :content="{ align: 'start' }">
                <UButton
                  color="neutral"
                  variant="ghost"
                  size="sm"
                  class="px-1.5 gap-2"
                  :aria-label="`${members.length} in the room, show people and bots`"
                >
                  <UAvatarGroup size="2xs" :max="4">
                    <UAvatar
                      v-for="avatar in memberAvatars"
                      :key="avatar.alt"
                      :src="avatar.src"
                      :alt="avatar.alt"
                    />
                  </UAvatarGroup>
                  <span class="text-xs text-muted tabular-nums">{{ members.length }}</span>
                </UButton>

                <template #content>
                  <div class="p-3 w-72 max-h-[70vh] overflow-y-auto">
                    <ChatUserList />
                  </div>
                </template>
              </UPopover>
            </div>

            <div class="flex items-center gap-1">
              <UTooltip :text="soundsEnabled ? 'Mute sounds' : 'Unmute sounds'">
                <UButton
                  color="neutral"
                  variant="ghost"
                  :icon="soundsEnabled ? 'i-ri-notification-3-line' : 'i-ri-notification-off-line'"
                  :aria-pressed="!soundsEnabled"
                  aria-label="Sounds"
                  @click="soundsEnabled = !soundsEnabled"
                />
              </UTooltip>
              <UTooltip text="Leave the room">
                <UButton
                  color="neutral"
                  variant="ghost"
                  icon="i-ri-logout-box-r-line"
                  aria-label="Leave the room"
                  @click="leave"
                />
              </UTooltip>
            </div>
          </div>
        </template>

        <ChatMessageList />

        <template #footer>
          <ChatInput />
        </template>
      </UDashboardSidebar>

      <UDashboardPanel id="video-grid" class="relative" :ui="{ body: 'p-0 sm:p-0' }">
        <template #header>
          <UDashboardNavbar :toggle="false">
            <template #left>
              <!-- Phones: the chat is a slideover, so this opens it and counts what's new -->
              <UChip
                :show="unread > 0"
                :text="unread > 9 ? '9+' : unread"
                size="3xl"
                inset
                class="lg:hidden"
              >
                <UButton
                  color="neutral"
                  variant="ghost"
                  icon="i-ri-chat-3-line"
                  :aria-label="unread > 0 ? `Open chat, ${unread} new` : 'Open chat'"
                  @click="isChatVisible = true"
                />
              </UChip>
              <UTooltip :text="connectionLabel">
                <UChip
                  :color="liveKitRoom.isConnected.value ? 'success' : liveKitRoom.isConnecting.value ? 'warning' : 'error'"
                  size="sm"
                  position="top-right"
                  inset
                  :ui="{ base: 'translate-y-1.5 translate-x-0.5 ring-2' }"
                >
                  <span class="text-2xl font-semibold logo">Ramble</span>
                </UChip>
              </UTooltip>
            </template>
            <template #right>
              <div class="flex items-center gap-2">
                <MediaControls />
                <UTooltip text="Settings">
                  <UButton
                    color="neutral"
                    variant="ghost"
                    icon="i-ri-settings-3-line"
                    aria-label="Settings"
                    @click="isSettingsOpen = true"
                  />
                </UTooltip>
              </div>
            </template>
          </UDashboardNavbar>
        </template>

        <template #body>
          <!-- Browsers hold audio until the page is clicked, e.g. after a reload -->
          <UAlert
            v-if="liveKitRoom.isAudioBlocked.value"
            icon="i-ri-volume-mute-line"
            color="warning"
            variant="subtle"
            title="Your browser is holding the sound"
            orientation="horizontal"
            class="shrink-0 rounded-none"
            :ui="{ title: 'text-highlighted' }"
            :actions="[{ label: 'Turn on sound', color: 'warning', variant: 'solid', onClick: () => { liveKitRoom.startAudio() } }]"
          />
          <VideoGridPanel />
        </template>
      </UDashboardPanel>
    </UDashboardGroup>

    <div v-if="isReady" class="hidden">
      <AudioTrack v-for="audio in audioTracks" :key="audio.key" :track="audio.track" />
    </div>

    <div v-else class="flex items-center justify-center h-dvh p-6">
      <UEmpty
        v-if="problem"
        variant="naked"
        icon="i-ri-link-unlink"
        :title="problem.title"
        :description="problem.description"
        :actions="problemActions"
        class="max-w-sm"
      />
      <UEmpty
        v-else
        variant="naked"
        loading
        title="Joining the room…"
      />
    </div>

    <!-- Settings Modal -->
    <UModal v-model:open="isSettingsOpen" title="Settings" :ui="{ body: 'flex min-h-0 flex-col p-0 sm:p-0' }">
      <template #body>
        <Settings />
      </template>
    </UModal>
  </div>
</template>
