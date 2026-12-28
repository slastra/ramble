import type { SoundEvent } from './useSoundSettings'

// One player per file for the whole app, created the first time it's needed
const players = new Map<string, HTMLAudioElement>()

function playerFor(file: string): HTMLAudioElement {
  let player = players.get(file)
  if (!player) {
    player = new Audio(`/sounds/${file}`)
    players.set(file, player)
  }
  return player
}

/** Plays the sound chosen in Settings for each event, at the chosen volume. */
export const useSoundManager = () => {
  const { enabled, volume, soundConfig } = useSoundSettings()
  // The browser refused to play a sound because the page hasn't been clicked yet
  const isSoundBlocked = useState('soundBlocked', () => false)

  async function playSound(event: SoundEvent): Promise<void> {
    if (!enabled.value) return
    const player = playerFor(soundConfig.value[event])
    player.volume = volume.value
    player.currentTime = 0
    try {
      await player.play()
      isSoundBlocked.value = false
    } catch (error) {
      // AbortError only means the same sound was restarted before it began
      if (error instanceof DOMException && error.name === 'NotAllowedError') isSoundBlocked.value = true
    }
  }

  return { playSound, isSoundBlocked }
}
