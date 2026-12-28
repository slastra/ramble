import type { VideoTrackLike } from './useLiveKitRoom'

const CHECK_EVERY_MS = 2000
// Checks in a row with video arriving and nothing decoded before calling it broken
const STRIKES = 3

/**
 * Notices video that arrives but never plays, which otherwise looks like a black tile with
 * nothing wrong. Stops checking as soon as the first frame decodes.
 */
export function useDecodeCheck(track: () => VideoTrackLike | undefined) {
  const failedCodec = ref<string | null>(null)
  let strikes = 0
  let packets = 0

  const { pause, resume } = useIntervalFn(async () => {
    const current = track()
    const report = await current?.getRTCStatsReport()
    if (!report || current !== track()) return

    for (const stat of report.values() as Iterable<RTCInboundRtpStreamStats>) {
      if (stat.type !== 'inbound-rtp') continue
      if (stat.framesDecoded) {
        failedCodec.value = null
        pause()
        return
      }
      const received = stat.packetsReceived ?? 0
      strikes = received > packets ? strikes + 1 : 0
      packets = received
      if (strikes >= STRIKES) {
        const codec = stat.codecId ? report.get(stat.codecId) as { mimeType?: string } | undefined : undefined
        failedCodec.value = codec?.mimeType?.split('/')[1] ?? 'video'
      }
    }
  }, CHECK_EVERY_MS, { immediate: false })

  watch(track, (current) => {
    failedCodec.value = null
    strikes = 0
    packets = 0
    if (current && !current.isLocal) resume()
    else pause()
  }, { immediate: true })

  return { failedCodec }
}
