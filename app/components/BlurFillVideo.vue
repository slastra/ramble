<script setup lang="ts">
import type { VideoTrackLike } from '../composables/useLiveKitRoom'

// The whole frame, never cropped; the bars it leaves are filled with a blurred, darkened
// copy. The copy is a tiny canvas redrawn a few times a second: blurring a second
// full-size video on every frame costs the GPU far more and looks the same.
withDefaults(defineProps<{
  track?: VideoTrackLike
  // Your own camera, shown like a mirror
  mirror?: boolean
}>(), {
  mirror: false
})

// The first picture of a track is on screen
const emit = defineEmits<{ ready: [] }>()

const FILL_WIDTH = 64
const FILL_EVERY_MS = 250
// Frames this close to the tile's own shape leave no bars worth filling
const SAME_SHAPE = 0.01

const box = useTemplateRef<HTMLElement>('box')
const canvas = useTemplateRef<HTMLCanvasElement>('canvas')
const video = useTemplateRef<{ element: HTMLVideoElement | null }>('video')
const { width, height } = useElementSize(box)

const hasBars = ref(false)

useIntervalFn(() => {
  const source = video.value?.element
  const target = canvas.value
  if (!source?.videoWidth || !target || document.hidden || !height.value) return

  const frameAspect = source.videoWidth / source.videoHeight
  hasBars.value = Math.abs(frameAspect / (width.value / height.value) - 1) > SAME_SHAPE
  if (!hasBars.value) return

  const fillHeight = Math.max(1, Math.round(FILL_WIDTH / frameAspect))
  if (target.width !== FILL_WIDTH || target.height !== fillHeight) {
    target.width = FILL_WIDTH
    target.height = fillHeight
  }
  target.getContext('2d', { alpha: false })?.drawImage(source, 0, 0, FILL_WIDTH, fillHeight)
}, FILL_EVERY_MS)
</script>

<template>
  <div ref="box" class="absolute inset-0 overflow-hidden bg-black" :class="{ '-scale-x-100': mirror }">
    <!-- Scaled up so the blur's soft edges fall outside the frame -->
    <canvas
      v-show="hasBars"
      ref="canvas"
      class="absolute inset-0 size-full object-cover scale-125 blur-2xl brightness-[0.6] saturate-150"
      aria-hidden="true"
    />
    <VideoTrack
      ref="video"
      :track="track"
      class="absolute inset-0 size-full object-contain"
      @loadeddata="emit('ready')"
    />
  </div>
</template>
