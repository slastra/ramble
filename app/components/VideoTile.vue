<script setup lang="ts">
import type { VideoTrackLike } from '../composables/useLiveKitRoom'

const props = defineProps<{
  identity: string
  name: string
  kind: 'camera' | 'screen'
  isLocal: boolean
  track?: VideoTrackLike
  cameraOn: boolean
  micOn: boolean
  poorConnection: boolean
  isMain: boolean
}>()

const emit = defineEmits<{
  fullscreen: []
  makeMain: []
}>()

const liveKitRoom = injectRoomContext(LiveKitRoomKey)

const showVideo = computed(() => props.kind === 'screen' || (props.cameraOn && !!props.track))
// Until the first picture arrives (or if none does) the avatar stays up, not a black box
const hasPicture = ref(false)
watch([() => props.track, showVideo], () => {
  hasPicture.value = false
}, { flush: 'sync' })

const label = computed(() => {
  if (props.kind === 'screen') return props.isLocal ? 'Your screen' : `${props.name}'s screen`
  return props.isLocal ? `${props.name} (you)` : props.name
})
const avatar = computed(() => useDiceBearAvatar(props.name).value)

const glow = useTemplateRef<HTMLElement>('glow')
const { speaking } = useSpeakingLevel(liveKitRoom, () => props.identity, () => props.kind === 'camera' && props.micOn, glow)

const tile = useTemplateRef<HTMLElement>('tile')
const hovered = useElementHover(tile)

// Video that arrives but can't be decoded: offer the format this browser can handle
const { failedCodec } = useDecodeCheck(() => showVideo.value ? props.track : undefined)
async function useCompatibleVideo() {
  setCompatibleVideo(true)
  await liveKitRoom.disconnect()
  await liveKitRoom.connect().catch(() => {})
}

// Plate and buttons sit on top of video, so they carry their own dark backing
const overlayButton = 'bg-black/55 text-white hover:bg-black/75 backdrop-blur-sm'
</script>

<template>
  <div
    ref="tile"
    class="group/tile relative size-full overflow-hidden rounded-xl bg-elevated ring transition-shadow duration-200"
    :class="speaking ? 'ring-2 ring-primary' : 'ring-default'"
  >
    <BlurFillVideo
      v-if="showVideo"
      :track="track"
      :mirror="kind === 'camera' && isLocal"
      @ready="hasPicture = true"
    />

    <!-- No picture: their avatar, glowing with their voice -->
    <div v-if="!showVideo || !hasPicture" class="absolute inset-0 grid place-items-center bg-elevated bg-linear-to-br from-elevated to-accented/60">
      <div class="relative">
        <div ref="glow" class="glow absolute inset-0 rounded-full bg-primary/40 blur-xl" aria-hidden="true" />
        <UAvatar
          :src="avatar"
          :alt="name"
          class="relative size-20 sm:size-24 ring-4 ring-default"
        />
      </div>
    </div>

    <div
      v-if="failedCodec"
      data-tile-ignore
      class="absolute inset-0 grid cursor-default place-items-center overflow-y-auto bg-black/80 p-4 text-center text-white"
    >
      <div class="max-w-xs space-y-3">
        <p class="font-medium">
          This browser can't play {{ isLocal ? 'your' : `${name}'s` }} video
        </p>
        <p class="text-sm text-white/70">
          The {{ failedCodec }} video is arriving, but nothing comes out of the decoder. Switching formats usually fixes it and rejoins the room.
        </p>
        <UButton label="Switch and rejoin" icon="i-lucide-refresh-cw" @click="useCompatibleVideo" />
      </div>
    </div>

    <!-- Who this is -->
    <div class="absolute bottom-2 left-2 flex max-w-[calc(100%-3rem)] items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium" :class="overlayButton">
      <UIcon v-if="kind === 'screen'" name="i-lucide-monitor" class="size-3.5 shrink-0" />
      <UIcon v-else-if="!micOn" name="i-lucide-mic-off" class="size-3.5 shrink-0 text-error" />
      <span class="truncate">{{ label }}</span>
      <UTooltip v-if="poorConnection" text="Weak connection">
        <UIcon name="i-lucide-wifi-off" class="size-3.5 shrink-0 text-warning" aria-label="Weak connection" />
      </UTooltip>
    </div>

    <!-- Hover / focus actions; data-tile-ignore keeps presses on them from dragging the tile -->
    <div
      data-tile-ignore
      class="absolute right-2 top-2 flex gap-1 opacity-0 transition-opacity group-hover/tile:opacity-100 group-focus-within/tile:opacity-100 pointer-coarse:opacity-100"
    >
      <UTooltip v-if="!isMain" text="Make main">
        <UButton
          icon="i-lucide-pin"
          size="xs"
          color="neutral"
          variant="ghost"
          :class="overlayButton"
          aria-label="Make main tile"
          @click="emit('makeMain')"
        />
      </UTooltip>
      <UTooltip text="Full screen">
        <UButton
          icon="i-lucide-maximize-2"
          size="xs"
          color="neutral"
          variant="ghost"
          :class="overlayButton"
          aria-label="Full screen"
          @click="emit('fullscreen')"
        />
      </UTooltip>
    </div>

    <VideoStats v-if="showVideo && hovered" :track="track" class="pointer-events-none absolute left-2 top-2" />
  </div>
</template>

<style scoped>
/* --level is the voice level, 0 to 1, set on every frame by useSpeakingLevel */
.glow {
  --level: 0;
  opacity: min(1, var(--level) * 2.5);
  transform: scale(calc(1 + var(--level) * 1.4));
  will-change: transform, opacity;
}
</style>
