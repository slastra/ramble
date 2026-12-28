import type { LocalAudioTrack, RemoteAudioTrack } from 'livekit-client'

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

  /** RMS level 0..1, or null when it can't be measured (audio not allowed to start yet). */
  function measure(identity: string, track: LocalAudioTrack | RemoteAudioTrack): number | null {
    try {
      const { analyser } = meterFor(identity, track.mediaStreamTrack)
      if (context?.state === 'suspended') {
        context.resume().catch(() => {})
        return null
      }
      analyser.getByteTimeDomainData(samples)
      let sum = 0
      for (const sample of samples) sum += ((sample - 128) / 128) ** 2
      return Math.sqrt(sum / samples.length)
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
