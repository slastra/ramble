<script setup lang="ts">
import type { Voice } from '../composables/useAudioLevelMonitoring'

// Someone's voice, drawn over their whole tile. Around an avatar it's ripples shaped by the
// voice, with a ring sent out on each burst; over video it's waves along the bottom, clear
// of their face. The parent calls draw() on each frame, so nothing here is reactive.
const props = defineProps<{
  around: 'avatar' | 'video'
  // Avatar width in px, when it isn't the tile's; rings then stay inside the canvas
  avatarSize?: number
}>()

// Back to front: how far each layer reaches, how solid it is, how fast and which way it drifts
const LAYERS = [
  { reach: 1, alpha: 0.16, drift: 1 },
  { reach: 0.66, alpha: 0.24, drift: -1.4 },
  { reach: 0.36, alpha: 0.4, drift: 0.8 }
]
// Soft shapes don't need every pixel of a dense screen
const MAX_DENSITY = 1.5

const RING_MS = 1400
const RING_GAP_MS = 280
// A burst is the voice jumping this far above where it was just hovering
const BURST = 0.12

const canvas = useTemplateRef<HTMLCanvasElement>('canvas')
const motion = usePreferredReducedMotion()
const { width, height } = useElementSize(canvas)

let color: string | null = null
let time = 0
let hover = 0
let lastRing = -Infinity
let rings: { born: number, strength: number }[] = []

interface Point { x: number, y: number }

function curve(context: CanvasRenderingContext2D, points: Point[], closed: boolean) {
  const count = closed ? points.length : points.length - 2
  for (let i = 0; i < count; i++) {
    const via = points[(i + 1) % points.length]!
    const next = points[(i + 2) % points.length]!
    if (i === 0) {
      const first = points[0]!
      if (closed) context.moveTo((first.x + via.x) / 2, (first.y + via.y) / 2)
      else context.lineTo(first.x, first.y)
    }
    const last = !closed && i === count - 1
    context.quadraticCurveTo(via.x, via.y, last ? next.x : (via.x + next.x) / 2, last ? next.y : (via.y + next.y) / 2)
  }
}

function drawRipples(context: CanvasRenderingContext2D, { level, bands }: Voice, w: number, h: number, still: boolean) {
  // Avatars are size-20, or size-24 from the sm breakpoint
  const radius = props.avatarSize ? props.avatarSize / 2 : window.innerWidth >= 640 ? 48 : 40
  const room = Math.max(24, Math.min(w, h) * 0.42 - radius)

  if (!still && level - hover > BURST && time - lastRing > RING_GAP_MS) {
    rings.push({ born: time, strength: level })
    lastRing = time
  }
  const ringsEnd = props.avatarSize ? Math.min(w, h) / 2 - 2 : Math.hypot(w, h) / 2
  rings = rings.filter(ring => time - ring.born < RING_MS)
  for (const { born, strength } of rings) {
    const age = (time - born) / RING_MS
    context.globalAlpha = 0.55 * strength * (1 - age) ** 2
    context.lineWidth = 1 + 3 * (1 - age)
    context.beginPath()
    // Fast off the avatar, easing out toward the corners
    context.arc(w / 2, h / 2, radius + (ringsEnd - radius) * (1 - (1 - age) ** 2), 0, Math.PI * 2)
    context.stroke()
  }

  // Down one side and back up the other, so the outline closes smoothly
  const outline = [...bands, ...[...bands].reverse()]
  for (const { reach, alpha, drift } of LAYERS) {
    context.globalAlpha = alpha
    context.beginPath()
    curve(context, outline.map((band, i) => {
      const r = radius + room * reach * (still ? level * 0.6 : level * 0.3 + band * 0.7)
      const a = ((i + 0.5) / outline.length) * Math.PI * 2 - Math.PI / 2 + time * 0.0004 * drift
      return { x: w / 2 + Math.cos(a) * r, y: h / 2 + Math.sin(a) * r }
    }), true)
    context.fill()
  }
}

function drawWaves(context: CanvasRenderingContext2D, { level, bands }: Voice, w: number, h: number, still: boolean) {
  const tallest = Math.min(h * 0.24, 140)
  // Low notes in the middle, higher ones toward the sides, down to nothing at the corners
  const across = [0, ...[...bands].reverse(), ...bands, 0]
  for (const [index, { reach, alpha, drift }] of LAYERS.entries()) {
    // Bright at the crest and clearing below it, so the picture shows through
    const fade = context.createLinearGradient(0, h - tallest * reach, 0, h + tallest * reach * 0.6)
    fade.addColorStop(0, color!)
    fade.addColorStop(1, 'transparent')
    context.globalAlpha = Math.min(1, alpha * 2.5)
    context.fillStyle = fade
    context.beginPath()
    context.moveTo(0, h)
    curve(context, across.map((band, i) => {
      const sway = still ? 0 : Math.sin(time * 0.003 * drift + i * 1.3 + index * 2) * 0.22 * level
      const rise = i === 0 || i === across.length - 1 ? 0 : Math.max(0, level * 0.25 + band * 0.75 + sway)
      return { x: (i / (across.length - 1)) * w, y: h - tallest * reach * rise }
    }), false)
    context.lineTo(w, h)
    context.fill()
  }
}

/** Returns true while there's still something moving, so the parent keeps calling. */
function draw(voice: Voice, delta: number): boolean {
  const el = canvas.value
  const context = el?.getContext('2d')
  if (!el || !context || !width.value) return false

  const density = Math.min(devicePixelRatio, MAX_DENSITY)
  const pixelWidth = Math.round(width.value * density)
  const pixelHeight = Math.round(height.value * density)
  if (el.width !== pixelWidth || el.height !== pixelHeight) {
    el.width = pixelWidth
    el.height = pixelHeight
  }
  context.setTransform(density, 0, 0, density, 0, 0)
  context.clearRect(0, 0, width.value, height.value)

  time += delta
  const quiet = voice.level === 0
  if (quiet && rings.length === 0) {
    color = null
    hover = 0
    return false
  }
  // Looked up once per burst of speech, so it follows the theme without a cost per frame
  color ??= getComputedStyle(el).color
  context.fillStyle = context.strokeStyle = color

  const still = motion.value === 'reduce'
  if (props.around === 'video') drawWaves(context, voice, width.value, height.value, still)
  else drawRipples(context, voice, width.value, height.value, still)
  hover += (voice.level - hover) * (1 - Math.exp(-delta / 180))
  return rings.length > 0
}

defineExpose({ draw })
</script>

<template>
  <canvas ref="canvas" class="pointer-events-none absolute inset-0 size-full text-primary" aria-hidden="true" />
</template>
