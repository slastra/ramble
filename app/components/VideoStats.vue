<script setup lang="ts">
import type { VideoTrackLike } from '../composables/useLiveKitRoom'

// Resolution and frame rate, polled while this is mounted: render it only when it's seen
const props = defineProps<{
  track?: VideoTrackLike
}>()

const text = ref('')

useIntervalFn(async () => {
  const track = props.track
  if (!track) {
    text.value = ''
    return
  }
  const { width, height } = track.mediaStreamTrack.getSettings()
  if (!width || !height) return
  let label = `${width}×${height}`

  if (!track.isLocal) {
    const report = await track.getRTCStatsReport()
    for (const stat of (report?.values() ?? []) as Iterable<RTCInboundRtpStreamStats>) {
      if (stat.type === 'inbound-rtp') label += ` · ${Math.round(stat.framesPerSecond ?? 0)} fps`
    }
  }
  text.value = label
}, 1000, { immediateCallback: true })
</script>

<template>
  <div v-if="text" class="rounded-md bg-black/55 px-2 py-1 font-mono text-xs text-white backdrop-blur-sm">
    {{ text }}
  </div>
</template>
