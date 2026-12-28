<script setup lang="ts">
import type { AudioTrackLike } from '../composables/useLiveKitRoom'

const props = withDefaults(defineProps<{
  track?: AudioTrackLike
  muted?: boolean
}>(), {
  muted: false
})

const element = useTemplateRef<HTMLAudioElement>('element')

watch([() => props.track, element], ([track, el], _previous, onCleanup) => {
  if (!track || !el) return
  track.attach(el)
  onCleanup(() => track.detach(el))
}, { flush: 'post', immediate: true })
</script>

<template>
  <audio ref="element" :muted="muted" autoplay />
</template>
