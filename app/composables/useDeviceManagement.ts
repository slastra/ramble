import { Room } from 'livekit-client'

export function useDeviceManagement() {
  const cameras = ref<MediaDeviceInfo[]>([])
  const microphones = ref<MediaDeviceInfo[]>([])
  const speakers = ref<MediaDeviceInfo[]>([])
  const selectedCamera = ref<string | null>(null)
  const selectedMicrophone = ref<string | null>(null)
  const selectedSpeaker = ref<string | null>(null)

  // Browser support detection
  const supportsSpeakerSelection = computed(() => {
    if (!import.meta.client) return false
    // Check if setSinkId is available on HTMLMediaElement
    const testElement = document.createElement('audio')
    return 'setSinkId' in testElement
  })

  // List devices, asking for access only to the kinds this machine has. Asking for a
  // camera and microphone together fails outright when either is missing, so someone
  // without a camera would never be asked for their microphone.
  async function listDevices(): Promise<MediaDeviceInfo[]> {
    const present = await Room.getLocalDevices(undefined, false)
    const hasCamera = present.some(d => d.kind === 'videoinput')
    const hasMicrophone = present.some(d => d.kind === 'audioinput')
    if (!hasCamera && !hasMicrophone) return present

    try {
      await Room.getLocalDevices(hasCamera && hasMicrophone ? undefined : hasCamera ? 'videoinput' : 'audioinput')
    } catch (err) {
      console.warn('[LiveKit] No access to camera or microphone:', err)
    }
    return Room.getLocalDevices(undefined, false)
  }

  async function refreshDevices(): Promise<void> {
    try {
      // Until access is granted, browsers report devices with a blank id: nothing to choose
      const devices = (await listDevices()).filter(d => d.deviceId)

      cameras.value = devices.filter(d => d.kind === 'videoinput')
      microphones.value = devices.filter(d => d.kind === 'audioinput')
      speakers.value = devices.filter(d => d.kind === 'audiooutput')

      // Set default devices if none selected
      if (!selectedCamera.value && cameras.value.length > 0) {
        selectedCamera.value = cameras.value[0]?.deviceId || null
      }
      if (!selectedMicrophone.value && microphones.value.length > 0) {
        selectedMicrophone.value = microphones.value[0]?.deviceId || null
      }
      if (!selectedSpeaker.value && speakers.value.length > 0) {
        selectedSpeaker.value = speakers.value[0]?.deviceId || null
      }
    } catch (err) {
      console.error('[LiveKit] Failed to refresh devices:', err)
    }
  }

  async function switchCamera(room: Room | null, deviceId: string): Promise<void> {
    selectedCamera.value = deviceId
    if (room) {
      await room.switchActiveDevice('videoinput', deviceId)
    }
  }

  async function switchMicrophone(room: Room | null, deviceId: string, isMicrophoneEnabled: boolean): Promise<void> {
    selectedMicrophone.value = deviceId
    // Only switch active device if microphone is currently enabled
    // If disabled, the new device will be used next time it's enabled
    if (room && isMicrophoneEnabled) {
      await room.switchActiveDevice('audioinput', deviceId)
    }
  }

  async function switchSpeaker(room: Room | null, deviceId: string): Promise<void> {
    selectedSpeaker.value = deviceId
    if (room) {
      await room.switchActiveDevice('audiooutput', deviceId)
    }
  }

  return {
    cameras,
    microphones,
    speakers,
    selectedCamera,
    selectedMicrophone,
    selectedSpeaker,
    supportsSpeakerSelection,
    refreshDevices,
    switchCamera,
    switchMicrophone,
    switchSpeaker
  }
}
