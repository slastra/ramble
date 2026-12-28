<script setup lang="ts">
import type { VideoTrackLike } from '../composables/useLiveKitRoom'

defineProps<{
  track?: VideoTrackLike
  label: string
  mirror?: boolean
}>()

const open = defineModel<boolean>('open', { required: true })

// This fills the window; the browser's own full screen hides everything else too
const stage = useTemplateRef<HTMLElement>('stage')
const { isSupported, isFullscreen, toggle } = useFullscreen(stage)

// Controls and pointer fade while nothing moves
const { idle } = useIdle(2500, { events: ['mousemove', 'mousedown', 'keydown', 'touchstart'] })

defineShortcuts({
  f: () => {
    if (open.value && isSupported.value) toggle()
  }
})

const button = 'bg-black/55 text-white hover:bg-black/75 backdrop-blur-sm'
</script>

<template>
  <UModal
    v-model:open="open"
    fullscreen
    :title="label"
    description="Full screen video"
    :ui="{ content: 'bg-black divide-y-0' }"
  >
    <template #content>
      <div ref="stage" class="relative size-full bg-black" :class="idle && 'cursor-none'">
        <BlurFillVideo :track="track" :mirror="mirror" />

        <div class="absolute inset-x-4 top-4 flex items-center gap-2 transition-opacity duration-300 focus-within:opacity-100" :class="idle && 'opacity-0'">
          <span class="truncate rounded-md px-2 py-1 text-sm font-medium" :class="button">{{ label }}</span>
          <VideoStats :track="track" />
          <div class="ms-auto flex gap-2">
            <UTooltip
              v-if="isSupported"
              :text="isFullscreen ? 'Exit full screen' : 'Fill the whole screen'"
              :kbds="['F']"
              :portal="false"
            >
              <UButton
                :icon="isFullscreen ? 'i-lucide-minimize' : 'i-lucide-maximize'"
                color="neutral"
                variant="ghost"
                :class="button"
                :aria-label="isFullscreen ? 'Exit full screen' : 'Fill the whole screen'"
                @click="toggle"
              />
            </UTooltip>
            <UButton
              icon="i-lucide-x"
              color="neutral"
              variant="ghost"
              :class="button"
              aria-label="Close"
              @click="open = false"
            />
          </div>
        </div>
      </div>
    </template>
  </UModal>
</template>
