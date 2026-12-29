<script setup lang="ts">
import type { ChatAttachment } from '#shared/types/chat'

const liveKitChat = injectRoomContext(LiveKitChatKey)
const liveKitRoom = injectRoomContext(LiveKitRoomKey)
const liveKitBots = injectRoomContext(LiveKitBotsKey)
const toast = useToast()

// Data channel packets top out around 16KB; leave room for the envelope around the text
const MAX_MESSAGE_BYTES = 14_000
const accept = Object.entries(ALLOWED_FILE_TYPES).flatMap(([type, { ext }]) => [type, ext]).join(',')

const input = ref('')
const files = ref<File[]>([])
const uploading = ref(false)
// How far each file has got, 0..1; files that failed keep their place for another try
const progress = reactive(new Map<File, number>())
const failed = reactive(new Set<File>())

function complain(title: string, description?: string) {
  toast.add({ title, description, icon: 'i-ri-error-warning-line', color: 'error' })
}

// Turn away files that can't be shared as they're added, not after a long upload
watch(files, (current) => {
  const problems = current.map(file => fileProblem(file.name, file.type, file.size))
  if (!problems.some(Boolean)) return
  problems.filter(problem => problem !== undefined).forEach(problem => complain('Can\'t attach that', problem))
  files.value = current.filter((_, i) => !problems[i])
})

// Files dropped anywhere in the room are attached; without this, a near miss makes the
// browser leave the room to open the file
const { isOverDropZone } = useDropZone(() => document.body, {
  onDrop: (dropped, event) => {
    // The prompt handles drops on itself
    if (dropped && !uploading.value && !event.defaultPrevented) files.value = [...files.value, ...dropped]
  }
})

async function uploadAll(): Promise<ChatAttachment[] | null> {
  const headers = await liveKitRoom.authHeaders()
  failed.clear()
  const results = await Promise.all(files.value.map(async (file) => {
    progress.set(file, 0)
    try {
      return await uploadAttachment(file, headers, fraction => progress.set(file, fraction))
    } catch (error) {
      failed.add(file)
      complain(`Couldn't upload ${file.name}`, error instanceof Error ? error.message : undefined)
      return null
    }
  }))
  progress.clear()
  return failed.size > 0 ? null : results.filter(result => result !== null)
}

async function handleSubmit() {
  const text = input.value.trim()
  if (uploading.value || (!text && files.value.length === 0)) return
  if (new TextEncoder().encode(text).length > MAX_MESSAGE_BYTES) {
    complain('That message is too long', 'Split it up, or attach it as a text file.')
    return
  }

  let content = text
  if (files.value.length > 0) {
    uploading.value = true
    const attachments = await uploadAll().finally(() => {
      uploading.value = false
    })
    if (!attachments) return
    content = JSON.stringify({ type: 'message', content: text, attachments })
  }
  input.value = ''
  files.value = []

  // Bots get the conversation as it was before this message
  const botCheck = liveKitBots.checkOutgoingMessage(text, liveKitRoom.roomName, content)
  await liveKitChat.sendMessage(content)
  await botCheck
}

function describe(file: File) {
  const fraction = progress.get(file)
  if (failed.has(file)) return 'Upload failed'
  return fraction === undefined ? undefined : `${Math.round(fraction * 100)}%`
}

const canSend = computed(() => liveKitRoom.isConnected.value && !uploading.value)
</script>

<template>
  <UChatPrompt
    v-model="input"
    v-model:files="files"
    :accept="accept"
    :disabled="uploading"
    :autofocus="!isTouchDevice()"
    :maxrows="8"
    variant="subtle"
    class="[view-transition-name:chat-prompt]"
    placeholder="Type a message…"
    @input="input.trim() && liveKitChat.notifyTyping()"
    @submit="handleSubmit"
  >
    <template #files="{ files: attached, remove }">
      <UChatAttachment
        v-for="(file, index) in attached"
        :key="`${file.name}-${file.lastModified}-${index}`"
        :file="file"
        :status="failed.has(file) ? 'error' : progress.has(file) ? 'uploading' : 'idle'"
        :description="describe(file)"
        :removable="!uploading"
        @remove="remove(index)"
      />
    </template>

    <template #footer="{ open }">
      <UTooltip text="Attach files">
        <UButton
          icon="i-ri-attachment-2"
          color="neutral"
          variant="ghost"
          size="sm"
          aria-label="Attach files"
          :disabled="uploading"
          @click="open"
        />
      </UTooltip>
      <UButton
        type="submit"
        icon="i-ri-arrow-up-line"
        size="sm"
        aria-label="Send"
        :loading="uploading"
        :disabled="!canSend || (!input.trim() && files.length === 0)"
      />
    </template>
  </UChatPrompt>

  <Teleport to="body">
    <div v-if="isOverDropZone" class="pointer-events-none fixed inset-3 z-50 grid place-items-center rounded-xl border-2 border-dashed border-primary bg-default/80">
      <p class="flex items-center gap-2 text-lg font-medium text-highlighted">
        <UIcon name="i-ri-attachment-2" class="size-5 text-primary" />
        Drop to attach to your message
      </p>
    </div>
  </Teleport>
</template>
