import { toRefs } from '@vueuse/core'

interface DevicePreferences {
  camera: string
  microphone: string
  speaker: string
}

/** The camera, microphone and speaker chosen last time, remembered on this browser. */
export const useDevicePreferences = () => {
  const preferences = useLocalStorage<DevicePreferences>('ramble-device-preferences', { camera: '', microphone: '', speaker: '' }, { mergeDefaults: true })
  return toRefs<DevicePreferences>(preferences)
}
