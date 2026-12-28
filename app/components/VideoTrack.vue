<script setup lang="ts">
import type { VideoTrackLike } from '../composables/useLiveKitRoom'

const props = defineProps<{
  track?: VideoTrackLike
}>()

const element = useTemplateRef<HTMLVideoElement>('element')

// Detach from this element only. A bare detach() would also strip the track from every
// other element showing it (a tile behind the fullscreen view).
watch([() => props.track, element], ([track, el], _previous, onCleanup) => {
  if (!track || !el) return
  track.attach(el)
  onCleanup(() => track.detach(el))
}, { flush: 'post', immediate: true })

defineExpose({ element })
</script>

<template>
  <video
    ref="element"
    muted
    autoplay
    playsinline
  />
</template>
