<script setup lang="ts">
import type { Voice } from '../composables/useAudioLevelMonitoring'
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

// Their voice, drawn straight to these on every frame: ripples around the avatar or waves
// over the video, a glowing edge, and bars by their name
const visual = useTemplateRef<{ draw: (voice: Voice, delta: number) => boolean }>('visual')
const edge = useTemplateRef<HTMLElement>('edge')
const bars = useTemplateRef<HTMLElement>('bars')
const hasVoice = computed(() => props.kind === 'camera' && props.micOn)
const { speaking } = useSpeakingLevel(liveKitRoom, () => props.identity, () => hasVoice.value, (voice, delta) => {
  if (edge.value) edge.value.style.opacity = voice.level.toFixed(2)
  if (bars.value) {
    // Neighboring bands share a bar; the middle ones carry most of a voice
    const [a = 0, b = 0, c = 0, d = 0, e = 0, f = 0] = voice.bands
    const heights = [(c + d) / 2, (a + b) / 2, (e + f) / 2]
    heights.forEach((height, i) => {
      (bars.value?.children[i] as HTMLElement).style.scale = `1 ${(0.25 + 0.75 * height).toFixed(2)}`
    })
  }
  return visual.value?.draw(voice, delta) ?? false
})

const tile = useTemplateRef<HTMLElement>('tile')
const hovered = useElementHover(tile)

// Video that arrives but can't be decoded. When it's AV1, ask everyone for VP8; their
// republished video replaces this track. Anything else, or no change, needs a person.
const SWITCH_TIMEOUT_MS = 15_000
const { failedCodec } = useDecodeCheck(() => showVideo.value ? props.track : undefined)
const isSwitching = ref(false)
const { start: giveUpLater, stop: stopWaiting } = useTimeoutFn(() => {
  isSwitching.value = false
}, SWITCH_TIMEOUT_MS, { immediate: false })
watch(failedCodec, (codec) => {
  stopWaiting()
  isSwitching.value = codec === 'AV1'
  if (!isSwitching.value) return
  giveUpLater()
  liveKitRoom.setCompatibleVideo(true).catch((error) => {
    console.error('[VideoTile] Failed to ask for VP8:', error)
    isSwitching.value = false
  })
})

// Plate and buttons sit on top of video, so they carry their own dark backing
const overlayButton = 'bg-black/55 text-white hover:bg-black/75 backdrop-blur-sm'
</script>

<template>
  <div
    ref="tile"
    class="group/tile relative size-full overflow-hidden rounded-xl bg-elevated ring transition-shadow duration-200"
    :class="speaking ? 'ring-primary' : 'ring-default'"
  >
    <BlurFillVideo
      v-if="showVideo"
      :track="track"
      :mirror="kind === 'camera' && isLocal"
      @ready="hasPicture = true"
    />

    <!-- No picture: their avatar, rippling with their voice -->
    <div v-if="!showVideo || !hasPicture" class="absolute inset-0 grid place-items-center bg-elevated bg-linear-to-br from-elevated to-accented/60">
      <VoiceVisual v-if="hasVoice" ref="visual" around="avatar" />
      <div class="relative">
        <UAvatar
          :src="avatar"
          :alt="name"
          class="relative size-20 sm:size-24 ring-4 ring-default"
        />
      </div>
    </div>

    <VoiceVisual v-else-if="hasVoice" ref="visual" around="video" />

    <div
      v-if="hasVoice"
      ref="edge"
      class="edge pointer-events-none absolute inset-0 rounded-xl opacity-0"
      aria-hidden="true"
    />

    <div
      v-if="failedCodec"
      data-tile-ignore
      class="absolute inset-0 grid cursor-default place-items-center overflow-y-auto bg-black/80 p-4 text-center text-white"
    >
      <div v-if="isSwitching" class="flex items-center gap-2 text-sm">
        <UIcon name="i-ri-loader-4-line" class="size-4 animate-spin" />
        Changing video format…
      </div>
      <div v-else class="max-w-xs space-y-2">
        <p class="font-medium">
          This browser can't play {{ name }}'s video
        </p>
        <p class="text-sm text-white/70">
          It's arriving as {{ failedCodec }}, but nothing comes out of the decoder. Ask {{ name }} to reload Ramble, or try another browser.
        </p>
      </div>
    </div>

    <!-- Who this is -->
    <div class="absolute bottom-2 left-2 flex max-w-[calc(100%-3rem)] items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium" :class="overlayButton">
      <UIcon v-if="kind === 'screen'" name="i-ri-computer-line" class="size-3.5 shrink-0" />
      <UIcon v-else-if="!micOn" name="i-ri-mic-off-line" class="size-3.5 shrink-0 text-error" />
      <span
        v-else
        ref="bars"
        class="flex h-3 shrink-0 items-center gap-0.5 transition-colors duration-300"
        :class="speaking ? 'text-primary' : 'text-white/60'"
        aria-hidden="true"
      >
        <!-- will-change: without a layer each, Chrome leaves slivers of a tall bar behind as it shrinks -->
        <span v-for="bar in 3" :key="bar" class="h-full w-[3px] scale-y-20 rounded-full bg-current will-change-[scale]" />
      </span>
      <span class="truncate">{{ label }}</span>
      <UTooltip v-if="poorConnection" text="Weak connection">
        <UIcon name="i-ri-wifi-off-line" class="size-3.5 shrink-0 text-warning" aria-label="Weak connection" />
      </UTooltip>
    </div>

    <!-- Hover / focus actions; data-tile-ignore keeps presses on them from dragging the tile -->
    <div
      data-tile-ignore
      class="absolute right-2 top-2 flex gap-1 opacity-0 transition-opacity group-hover/tile:opacity-100 group-focus-within/tile:opacity-100 pointer-coarse:opacity-100"
    >
      <UTooltip v-if="!isMain" text="Make main">
        <UButton
          icon="i-ri-pushpin-line"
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
          icon="i-ri-expand-diagonal-line"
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
/* Opacity is their loudness, set on every frame */
.edge {
  /* Its own layer, so a new opacity doesn't redraw the blur */
  will-change: opacity;
  box-shadow:
    inset 0 0 0 2px var(--ui-primary),
    inset 0 0 36px 2px color-mix(in oklab, var(--ui-primary) 70%, transparent);
}
</style>
