<script setup lang="ts">
import type { Voice } from '../composables/useAudioLevelMonitoring'

// One person in the full screen view's row: their avatar, rippling while they talk. Quiet
// people fade out with the controls; whoever is talking stays.
const props = defineProps<{
  identity: string
  name: string
  hideQuiet: boolean
}>()

// People pause between sentences; don't blink them out for it
const LINGER_MS = 1500

const liveKitRoom = injectRoomContext(LiveKitRoomKey)
const visual = useTemplateRef<{ draw: (voice: Voice, delta: number) => boolean }>('visual')
const { speaking } = useSpeakingLevel(liveKitRoom, () => props.identity, () => true, (voice, delta) =>
  visual.value?.draw(voice, delta) ?? false)

const lately = refDebounced(speaking, () => speaking.value ? 0 : LINGER_MS)
const talking = computed(() => speaking.value || lately.value)
const avatar = computed(() => useDiceBearAvatar(props.name).value)
</script>

<template>
  <div
    class="relative flex flex-col items-center gap-1.5 transition-opacity duration-500"
    :class="talking ? 'opacity-100' : hideQuiet ? 'opacity-0' : 'opacity-60'"
    :data-talking="talking"
  >
    <div class="relative size-10">
      <!-- Room for the ripples around the avatar -->
      <div class="absolute -inset-8">
        <VoiceVisual ref="visual" around="avatar" :avatar-size="40" />
      </div>
      <UAvatar :src="avatar" :alt="name" class="relative size-10 ring-2 ring-black/40" />
    </div>
    <span class="relative max-w-20 truncate rounded bg-black/55 px-1.5 py-0.5 text-xs text-white backdrop-blur-sm">{{ name }}</span>
  </div>
</template>
