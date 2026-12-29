// Some browsers say they can decode AV1 and then show nothing: Firefox on Linux handing it
// to an NVIDIA driver is one. A browser that hits this puts it in its participant metadata,
// and everyone else then publishes VP8 while it's here. (LiveKit's own VP8 backup only
// covers browsers that admit they can't play AV1.)

export interface ParticipantMetadata {
  userId?: string
  compatibleVideo?: boolean
}

/** Whether a participant asked for VP8. */
export function wantsCompatibleVideo(metadata: string | undefined): boolean {
  try {
    return (JSON.parse(metadata || '{}') as ParticipantMetadata).compatibleVideo === true
  } catch {
    return false
  }
}
