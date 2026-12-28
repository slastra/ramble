import type { UseLiveKitRoomReturn } from './useLiveKitRoom'

// Speaking ring hysteresis on the 0..1 audio level, so it doesn't flicker
const SPEAKING_ON = 0.04
const SPEAKING_OFF = 0.02
// Smoothing time constant: ~150ms reads as responsive without jitter
const SMOOTHING_MS = 150

/**
 * One person's voice for their video tile. `speaking` drives the ring and only changes when
 * they start or stop. The smoothed level goes straight to `glow` as the CSS variable
 * `--level` (0..1), so animating it never re-renders the component.
 */
export function useSpeakingLevel(
  liveKitRoom: UseLiveKitRoomReturn,
  identity: () => string,
  active: () => boolean,
  glow: Readonly<Ref<HTMLElement | null>>
) {
  const speaking = ref(false)
  let level = 0

  function draw(next: number) {
    level = next
    glow.value?.style.setProperty('--level', next.toFixed(3))
  }

  const loop = useRafFn(({ delta }) => {
    const raw = liveKitRoom.getAudioLevel(identity())
    if (raw > SPEAKING_ON) speaking.value = true
    else if (raw < SPEAKING_OFF) speaking.value = false

    // Time-based smoothing keeps the motion steady when the tab is throttled
    const next = level + (raw - level) * (1 - Math.exp(-delta / SMOOTHING_MS))
    if (Math.abs(next - level) > 0.001) draw(next)
  }, { immediate: false })

  watch(active, (on) => {
    if (on) {
      loop.resume()
    } else {
      loop.pause()
      speaking.value = false
      draw(0)
    }
  }, { immediate: true })

  return { speaking }
}
