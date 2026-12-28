import { VOICE_BANDS } from './useAudioLevelMonitoring'
import type { Voice } from './useAudioLevelMonitoring'
import type { UseLiveKitRoomReturn } from './useLiveKitRoom'

// Hysteresis on the raw 0..1 level, so `speaking` doesn't flicker
const SPEAKING_ON = 0.04
const SPEAKING_OFF = 0.02
// Quick to rise and slower to settle, the way a voice sounds
const RISE_MS = 50
const FALL_MS = 260
// Conversational speech measures about 0.05 to 0.25; spread that over most of the range
const toLoudness = (level: number) => Math.min(1, Math.sqrt(Math.max(0, level - 0.01) * 3))

/**
 * One person's voice for their video tile. `speaking` only changes when they start or stop.
 * The smoothed voice goes to `draw` on each frame it changes, for writing straight to the
 * DOM or a canvas, so animating it never re-renders the component. While `draw` returns true
 * it keeps being called after they go quiet, to finish what's still moving.
 */
export function useSpeakingLevel(
  liveKitRoom: UseLiveKitRoomReturn,
  identity: () => string,
  active: () => boolean,
  draw: (voice: Voice, delta: number) => boolean
) {
  const speaking = ref(false)
  const silence = (): Voice => ({ level: 0, bands: Array<number>(VOICE_BANDS).fill(0) })
  let voice = silence()
  let settling = false

  // Time-based, so the motion is the same at any frame rate
  const ease = (from: number, to: number, delta: number) =>
    from + (to - from) * (1 - Math.exp(-delta / (to > from ? RISE_MS : FALL_MS)))

  const loop = useRafFn(({ delta }) => {
    const heard = liveKitRoom.getVoice(identity())
    if (heard.level > SPEAKING_ON) speaking.value = true
    else if (heard.level < SPEAKING_OFF) speaking.value = false

    const loudness = toLoudness(heard.level)
    if (loudness === 0 && voice.level === 0 && !settling) return
    const level = ease(voice.level, loudness, delta)
    // Settled at zero, so the loop can rest until they speak again
    voice = level < 0.01 && loudness === 0
      ? silence()
      : { level, bands: voice.bands.map((band, i) => ease(band, (heard.bands[i] ?? 0) * loudness, delta)) }
    settling = draw(voice, delta)
  }, { immediate: false })

  watch(active, (on) => {
    if (on) {
      loop.resume()
    } else {
      loop.pause()
      speaking.value = false
      voice = silence()
      draw(voice, 0)
    }
  }, { immediate: true })

  return { speaking }
}
