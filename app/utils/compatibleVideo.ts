// Some browsers say they can decode AV1 and then show nothing: Firefox on Linux handing it
// to an NVIDIA driver is one. A browser that hits this remembers it, and says so in its
// participant metadata when it joins; everyone else then publishes VP8 while it's here.
// (LiveKit's own VP8 backup only covers browsers that admit they can't play AV1.)
const STORAGE_KEY = 'ramble-compatible-video'

export function prefersCompatibleVideo(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) === 'true'
  } catch {
    return false
  }
}

export function setCompatibleVideo(on: boolean): void {
  try {
    if (on) localStorage.setItem(STORAGE_KEY, 'true')
    else localStorage.removeItem(STORAGE_KEY)
  } catch {
    // Private mode: nothing to remember it in
  }
}

/** Whether a participant asked for VP8 when they joined. */
export function wantsCompatibleVideo(metadata: string | undefined): boolean {
  try {
    return (JSON.parse(metadata || '{}') as { compatibleVideo?: boolean }).compatibleVideo === true
  } catch {
    return false
  }
}
