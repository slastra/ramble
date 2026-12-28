import { toRefs } from '@vueuse/core'

export type SoundEvent = 'messageReceived' | 'messageSent' | 'aiResponse' | 'userJoined' | 'userLeft'

export interface SoundSettings {
  enabled: boolean
  volume: number
  soundConfig: Record<SoundEvent, string>
}

const defaultSettings = (): SoundSettings => ({
  enabled: true,
  volume: 0.7,
  soundConfig: {
    messageReceived: 'bong.ogg',
    messageSent: 'click.ogg',
    aiResponse: 'pluck.ogg',
    userJoined: 'open.ogg',
    userLeft: 'close.ogg'
  }
})

// The files in public/sounds
export const AVAILABLE_SOUNDS = [
  'back', 'bong', 'click', 'close', 'confirmation', 'drop', 'error', 'glass', 'glitch', 'maximize',
  'minimize', 'open', 'pluck', 'question', 'scratch', 'scroll', 'select', 'switch', 'tick', 'toggle'
].map(name => ({ label: name[0]!.toUpperCase() + name.slice(1), value: `${name}.ogg` }))

export const useSoundSettings = () => {
  const settings = useLocalStorage<SoundSettings>('ramble-sound-settings', defaultSettings, {
    mergeDefaults: (saved, defaults) => ({
      ...defaults,
      ...saved,
      soundConfig: { ...defaults.soundConfig, ...saved.soundConfig }
    })
  })

  const { enabled, volume, soundConfig } = toRefs<SoundSettings>(settings)
  const resetToDefaults = () => {
    settings.value = defaultSettings()
  }

  return { enabled, volume, soundConfig, resetToDefaults }
}
