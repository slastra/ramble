import type { LocalAudioTrack, RemoteAudioTrack } from 'livekit-client'

/** How someone sounds right now: loudness, and how much of it sits in each band, low to high. */
export interface Voice {
  level: number
  bands: number[]
}

// Band edges in Hz, spaced the way we hear, over the range of speech
const BAND_EDGES = [90, 200, 400, 750, 1400, 2600, 5000]
export const VOICE_BANDS = BAND_EDGES.length - 1
// Share of the analyser's range that's room noise
const NOISE_FLOOR = 0.4

interface Meter {
  source: MediaStreamTrack
  node: MediaStreamAudioSourceNode
  analyser: AnalyserNode
}

/**
 * Microphone loudness, measured on demand. Nothing here is reactive: levels change every
 * frame, and only the tile drawing one should pay for that. All meters share one
 * AudioContext, since browsers cap how many a page may open.
 */
export function useAudioLevelMonitoring() {
  const meters = new Map<string, Meter>()
  const samples = new Uint8Array(512)
  const spectrum = new Uint8Array(samples.length / 2)
  let context: AudioContext | null = null

  function release(identity: string) {
    const meter = meters.get(identity)
    if (!meter) return
    meter.node.disconnect()
    meters.delete(identity)
  }

  function meterFor(identity: string, source: MediaStreamTrack): Meter {
    const existing = meters.get(identity)
    // Switching microphones swaps the underlying track, which needs a new source node
    if (existing?.source === source) return existing
    release(identity)

    context ??= new AudioContext()
    const node = context.createMediaStreamSource(new MediaStream([source]))
    const analyser = context.createAnalyser()
    analyser.fftSize = samples.length
    node.connect(analyser)
    const meter = { source, node, analyser }
    meters.set(identity, meter)
    return meter
  }

  /** RMS level and bands, all 0..1, or null when it can't be measured (audio not allowed to start yet). */
  function measure(identity: string, track: LocalAudioTrack | RemoteAudioTrack): Voice | null {
    try {
      const { analyser } = meterFor(identity, track.mediaStreamTrack)
      if (context?.state === 'suspended') {
        context.resume().catch(() => {})
        return null
      }
      analyser.getByteTimeDomainData(samples)
      let sum = 0
      for (const sample of samples) sum += ((sample - 128) / 128) ** 2

      analyser.getByteFrequencyData(spectrum)
      const hzPerBin = analyser.context.sampleRate / samples.length
      const bands = Array.from({ length: VOICE_BANDS }, (_, band) => {
        const from = Math.round(BAND_EDGES[band]! / hzPerBin)
        const to = Math.max(from + 1, Math.round(BAND_EDGES[band + 1]! / hzPerBin))
        const peak = Math.max(...spectrum.subarray(from, to)) / 255
        return Math.max(0, (peak - NOISE_FLOOR) / (1 - NOISE_FLOOR))
      })
      return { level: Math.sqrt(sum / samples.length), bands }
    } catch {
      return null
    }
  }

  function clearAll() {
    for (const identity of [...meters.keys()]) release(identity)
    context?.close().catch(() => {})
    context = null
  }

  return { measure, release, clearAll }
}
