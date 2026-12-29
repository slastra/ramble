<script setup lang="ts">
import type { ChatAttachment } from '#shared/types/chat'

const props = defineProps<{
  attachments: ChatAttachment[]
}>()

const srcOf = (attachment: ChatAttachment) => `/api/download/${attachment.url}`
// With a name the server sends it as a download under that name
const downloadOf = (attachment: ChatAttachment) => `${srcOf(attachment)}?name=${encodeURIComponent(attachment.originalName)}`

function sizeOf({ size }: ChatAttachment): string {
  if (size < 1024 * 1024) return `${Math.max(1, Math.round(size / 1024))} KB`
  return `${(size / 1024 / 1024).toFixed(1)} MB`
}

const iconOf = ({ type }: ChatAttachment) => type === 'archive' ? 'i-ri-file-zip-line' : 'i-ri-file-text-line'
const formatOf = ({ originalName }: ChatAttachment) => originalName.split('.').pop()?.toUpperCase() ?? 'FILE'

const viewing = shallowRef<ChatAttachment | null>(null)
const isViewerOpen = computed({
  get: () => viewing.value !== null,
  set: (open: boolean) => {
    if (!open) viewing.value = null
  }
})
</script>

<template>
  <div class="my-1 space-y-2">
    <template v-for="attachment in props.attachments" :key="attachment.url">
      <button
        v-if="attachment.type === 'image'"
        type="button"
        class="block cursor-zoom-in overflow-hidden rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-primary"
        :aria-label="`View ${attachment.originalName}`"
        @click="viewing = attachment"
      >
        <img
          :src="srcOf(attachment)"
          :alt="attachment.originalName"
          loading="lazy"
          class="max-h-72 max-w-full object-contain"
        >
      </button>

      <video
        v-else-if="attachment.type === 'video'"
        controls
        playsinline
        preload="metadata"
        :src="srcOf(attachment)"
        class="max-h-72 w-full rounded-lg bg-black"
      />

      <div v-else-if="attachment.type === 'audio'" class="space-y-1">
        <span class="block truncate text-xs text-muted">{{ attachment.originalName }}</span>
        <audio
          controls
          preload="metadata"
          :src="srcOf(attachment)"
          class="h-10 w-72 max-w-full"
        />
      </div>

      <a
        v-else
        :href="downloadOf(attachment)"
        :download="attachment.originalName"
        class="flex max-w-72 items-center gap-3 rounded-lg bg-default p-2.5 no-underline! ring ring-default transition-colors hover:bg-elevated"
      >
        <UIcon :name="iconOf(attachment)" class="size-6 shrink-0 text-muted" />
        <span class="min-w-0 flex-1">
          <span class="block truncate text-sm font-medium text-highlighted">{{ attachment.originalName }}</span>
          <span class="block text-xs text-muted">{{ formatOf(attachment) }} · {{ sizeOf(attachment) }}</span>
        </span>
        <UIcon name="i-ri-download-line" class="size-4 shrink-0 text-dimmed" />
      </a>
    </template>

    <UModal
      v-model:open="isViewerOpen"
      :title="viewing?.originalName"
      description="Shared image"
      :ui="{ content: 'w-fit max-w-[calc(100vw-2rem)] sm:max-w-[calc(100vw-4rem)] divide-y-0 bg-transparent ring-0 shadow-none', overlay: 'bg-black/80' }"
    >
      <template #content>
        <div v-if="viewing" class="flex flex-col items-center gap-3">
          <img
            :src="srcOf(viewing)"
            :alt="viewing.originalName"
            class="max-h-[calc(100dvh-8rem)] max-w-full rounded-lg object-contain"
          >
          <div class="flex max-w-full items-center gap-2">
            <span class="truncate text-sm text-white/80">{{ viewing.originalName }} · {{ sizeOf(viewing) }}</span>
            <UButton
              :to="downloadOf(viewing)"
              external
              :download="viewing.originalName"
              icon="i-ri-download-line"
              label="Download"
              size="sm"
              color="neutral"
            />
            <UButton
              icon="i-ri-close-line"
              size="sm"
              color="neutral"
              aria-label="Close"
              @click="isViewerOpen = false"
            />
          </div>
        </div>
      </template>
    </UModal>
  </div>
</template>
