<script setup lang="ts">
import type { LocalVideoTrack, RemoteVideoTrack } from 'livekit-client'

// The whole frame, never cropped; the bars it leaves are filled with a blurred,
// darkened copy of the same video. Both elements show one track, so it's decoded once.
withDefaults(defineProps<{
  track?: RemoteVideoTrack | LocalVideoTrack
  participantIdentity: string
  isLocal?: boolean
  // Your own camera, shown like a mirror
  mirror?: boolean
}>(), {
  isLocal: false,
  mirror: false
})
</script>

<template>
  <div class="absolute inset-0 overflow-hidden bg-black" :class="{ '-scale-x-100': mirror }">
    <!-- Scaled up so the blur's soft edges fall outside the frame -->
    <VideoTrack
      :track="track"
      :participant-identity="participantIdentity"
      :is-local="isLocal"
      :clickable="false"
      class-name="absolute inset-0 size-full object-cover scale-125 blur-2xl brightness-[0.6] saturate-150"
      aria-hidden="true"
    />
    <VideoTrack
      :track="track"
      :participant-identity="participantIdentity"
      :is-local="isLocal"
      :clickable="false"
      class-name="absolute inset-0 size-full object-contain"
    />
  </div>
</template>
