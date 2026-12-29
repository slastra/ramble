import {
  Room,
  RoomEvent,
  Track,
  VideoPresets,
  ConnectionState,
  ConnectionQuality,
  DisconnectReason
} from 'livekit-client'

import type {
  TrackPublication,
  RemoteTrack,
  RemoteParticipant,
  LocalParticipant,
  AudioCaptureOptions,
  VideoCaptureOptions,
  RemoteVideoTrack,
  LocalVideoTrack,
  RemoteAudioTrack,
  LocalAudioTrack,
  Participant
} from 'livekit-client'

import type { EventEmitter } from './useEventEmitter'
import type { Voice } from './useAudioLevelMonitoring'

export type VideoSource = 'camera' | 'screen_share'
export type VideoTrackLike = RemoteVideoTrack | LocalVideoTrack
export type AudioTrackLike = RemoteAudioTrack | LocalAudioTrack

// What the room composable re-emits, with each handler's arguments
export interface LiveKitRoomEvents {
  connected: []
  disconnected: [reason?: DisconnectReason]
  participantConnected: [participant: RemoteParticipant]
  participantDisconnected: [participant: RemoteParticipant]
}

export interface UseLiveKitRoomOptions {
  roomName: string
  participantName: string
  participantMetadata?: Record<string, unknown>
  serverUrl?: string
  autoConnect?: boolean
  adaptiveStream?: boolean // Allow disabling adaptive streaming for ingress
}

export interface LiveKitParticipant {
  identity: string
  name: string
  isCameraEnabled: boolean
  isMicrophoneEnabled: boolean
  isScreenShareEnabled: boolean
  // LiveKit rates their connection as poor or lost, which explains a frozen tile
  hasPoorConnection: boolean
}

export interface UseLiveKitRoomReturn {
  // Room state
  room: Readonly<ShallowRef<Room | null>>
  roomName: string
  isConnected: ComputedRef<boolean>
  isConnecting: ComputedRef<boolean>
  error: Readonly<Ref<Error | null>>
  // Why the room closed, when it wasn't us leaving
  disconnectReason: Readonly<Ref<DisconnectReason | null>>
  // The browser won't play anyone's audio until the page is clicked
  isAudioBlocked: Readonly<Ref<boolean>>

  // Participants
  localParticipant: ComputedRef<LiveKitParticipant | null>
  remoteParticipants: ComputedRef<LiveKitParticipant[]>
  participantCount: ComputedRef<number>

  // Local media state
  isCameraEnabled: ComputedRef<boolean>
  isMicrophoneEnabled: ComputedRef<boolean>
  isScreenShareEnabled: ComputedRef<boolean>

  // Device management
  cameras: Ref<MediaDeviceInfo[]>
  microphones: Ref<MediaDeviceInfo[]>
  speakers: Ref<MediaDeviceInfo[]>
  selectedCamera: Ref<string | null>
  selectedMicrophone: Ref<string | null>
  selectedSpeaker: Ref<string | null>
  supportsSpeakerSelection: ComputedRef<boolean>

  // Methods
  connect: () => Promise<void>
  disconnect: () => Promise<void>
  startAudio: () => Promise<void>

  // Media controls
  enableCamera: (enabled?: boolean) => Promise<void>
  enableMicrophone: (enabled?: boolean) => Promise<void>
  enableScreenShare: (enabled?: boolean) => Promise<void>
  // True once the microphone has been on during this visit, even if it's muted now
  hasUsedMicrophone: () => boolean

  // Device selection
  switchCamera: (deviceId: string) => Promise<void>
  switchMicrophone: (deviceId: string) => Promise<void>
  switchSpeaker: (deviceId: string) => Promise<void>
  refreshDevices: () => Promise<void>

  // Tracks
  getVideoTrack: (identity: string, source?: VideoSource) => VideoTrackLike | undefined
  getAudioTrack: (identity: string) => AudioTrackLike | undefined
  getScreenShareAudioTrack: (identity: string) => AudioTrackLike | undefined
  // Microphone loudness right now, 0..1. Not reactive: sample it from an animation frame
  getVoice: (identity: string) => Voice

  // Video format: whether this browser asks everyone for VP8, and changing that
  compatibleVideo: Readonly<Ref<boolean>>
  setCompatibleVideo: (on: boolean) => Promise<void>

  // Headers for our own API, renewing the token when it's about to expire
  authHeaders: () => Promise<Record<string, string>>

  // Events
  on: EventEmitter<LiveKitRoomEvents>['on']
  off: EventEmitter<LiveKitRoomEvents>['off']
}

// Events after which something the room computeds read (connection state, participants,
// their names, or what they publish) may have changed
const ROOM_STATE_EVENTS = [
  RoomEvent.ConnectionStateChanged,
  RoomEvent.Connected,
  RoomEvent.Disconnected,
  RoomEvent.ParticipantConnected,
  RoomEvent.ParticipantDisconnected,
  RoomEvent.ParticipantNameChanged,
  RoomEvent.ParticipantMetadataChanged,
  RoomEvent.TrackPublished,
  RoomEvent.TrackUnpublished,
  RoomEvent.TrackSubscribed,
  RoomEvent.TrackUnsubscribed,
  RoomEvent.TrackMuted,
  RoomEvent.TrackUnmuted,
  RoomEvent.LocalTrackPublished,
  RoomEvent.LocalTrackUnpublished,
  RoomEvent.ConnectionQualityChanged
] as const

// Renew our API token this long before it expires
const TOKEN_MARGIN_MS = 60_000

function tokenExpiry(token: string): number {
  const payload = token.split('.')[1] ?? ''
  const { exp } = JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/'))) as { exp: number }
  return exp * 1000
}

// Closing the browser's screen picker rejects like a denied permission. A block by the
// operating system does too, but says so, and that one needs explaining.
function isPickerDismissed(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'NotAllowedError' && !/system/i.test(error.message)
}

export function useLiveKitRoom(options: UseLiveKitRoomOptions): UseLiveKitRoomReturn {
  const config = useRuntimeConfig()

  // The Room is never made reactive: LiveKit structuredClones its own options, which
  // throws on Vue proxies. Computeds that read room internals call trackRoom() instead,
  // and ROOM_STATE_EVENTS bump the version when those internals change.
  const room = shallowRef<Room | null>(null)
  const roomVersion = ref(0)
  const trackRoom = () => roomVersion.value
  const touchRoom = () => {
    roomVersion.value++
  }
  const error = ref<Error | null>(null)
  const disconnectReason = ref<DisconnectReason | null>(null)
  const isAudioBlocked = ref(false)
  const connectionState = ref<ConnectionState>(ConnectionState.Disconnected)
  let token: string | null = null

  const audioMonitoring = useAudioLevelMonitoring()
  const deviceManagement = useDeviceManagement()
  const eventEmitter = useEventEmitter<LiveKitRoomEvents>()

  function getRoomOrThrow(): Room {
    const currentRoom = room.value
    if (!currentRoom) {
      throw new Error('Room not connected')
    }
    return currentRoom
  }

  function findParticipant(identity: string): Participant | undefined {
    trackRoom()
    const local = room.value?.localParticipant
    return local?.identity === identity ? local : room.value?.remoteParticipants.get(identity)
  }

  function describe(participant: Participant): LiveKitParticipant {
    return {
      identity: participant.identity,
      name: participant.name || participant.identity,
      isCameraEnabled: participant.isCameraEnabled,
      isMicrophoneEnabled: participant.isMicrophoneEnabled,
      isScreenShareEnabled: participant.isScreenShareEnabled,
      hasPoorConnection: participant.connectionQuality === ConnectionQuality.Poor
        || participant.connectionQuality === ConnectionQuality.Lost
    }
  }

  // Computed properties
  const isConnected = computed(() => connectionState.value === ConnectionState.Connected)

  const isConnecting = computed(() =>
    connectionState.value !== ConnectionState.Connected && connectionState.value !== ConnectionState.Disconnected
  )

  const localParticipant = computed((): LiveKitParticipant | null => {
    trackRoom()
    const participant = room.value?.localParticipant
    // Before the join completes the participant exists without an identity
    if (!participant) return null
    return { ...describe(participant), name: participant.name || options.participantName }
  })

  const remoteParticipants = computed((): LiveKitParticipant[] => {
    trackRoom()
    return room.value ? Array.from(room.value.remoteParticipants.values(), describe) : []
  })

  // Count only real chat users (exclude bots, the OBS ingress stream, and
  // view-only /ingress participants) so bot interjection math isn't skewed.
  const participantCount = computed(() => {
    const everyone = localParticipant.value ? [localParticipant.value, ...remoteParticipants.value] : remoteParticipants.value
    return everyone.filter(p => !isHiddenFromChat(p.identity)).length
  })

  const isCameraEnabled = computed(() => localParticipant.value?.isCameraEnabled ?? false)
  const isMicrophoneEnabled = computed(() => localParticipant.value?.isMicrophoneEnabled ?? false)
  const isScreenShareEnabled = computed(() => localParticipant.value?.isScreenShareEnabled ?? false)

  // Initialize room
  function initializeRoom(): Room {
    const newRoom = new Room({
      // Fetch video at the size it's shown, counting display scaling so shared text stays crisp
      adaptiveStream: (options.adaptiveStream ?? true) && { pixelDensity: 'screen' },
      dynacast: true,
      disconnectOnPageLeave: false,
      publishDefaults: {
        // Enable higher quality video layers for better fullscreen viewing
        videoSimulcastLayers: [VideoPresets.h360, VideoPresets.h540, VideoPresets.h720, VideoPresets.h1080],
        // Use single high-quality screen share layer - no simulcast to force maximum quality
        screenShareEncoding: {
          maxBitrate: 12_000_000, // 12 Mbps for 60fps screen sharing
          maxFramerate: 60,
          priority: 'high'
        },
        videoCodec: 'av1', // Best compression; matchVideoCodec drops to VP8 when someone needs it
        audioPreset: {
          maxBitrate: 20_000,
          priority: 'high'
        }
      },
      // Request higher quality video by default
      videoCaptureDefaults: {
        resolution: VideoPresets.h720.resolution,
        facingMode: 'user'
      }
    })

    attachRoomEventHandlers(newRoom)

    return newRoom
  }

  function attachRoomEventHandlers(roomInstance: Room) {
    ROOM_STATE_EVENTS.forEach(event => roomInstance.on(event, touchRoom))

    roomInstance.on(RoomEvent.ConnectionStateChanged, (state) => {
      connectionState.value = state
    })

    roomInstance.on(RoomEvent.Connected, () => {
      error.value = null
      disconnectReason.value = null
      eventEmitter.emit('connected')
    })

    roomInstance.on(RoomEvent.Disconnected, (reason) => {
      if (reason !== DisconnectReason.CLIENT_INITIATED) {
        disconnectReason.value = reason ?? DisconnectReason.UNKNOWN_REASON
      }
      audioMonitoring.clearAll()
      eventEmitter.emit('disconnected', reason)
    })

    roomInstance.on(RoomEvent.ParticipantConnected, (participant: RemoteParticipant) => {
      queueVideoCodecCheck(roomInstance)
      eventEmitter.emit('participantConnected', participant)
    })

    // Someone rejoining quickly under the same name shows up as a metadata change, not a join
    roomInstance.on(RoomEvent.ParticipantMetadataChanged, () => queueVideoCodecCheck(roomInstance))

    roomInstance.on(RoomEvent.ParticipantDisconnected, (participant: RemoteParticipant) => {
      audioMonitoring.release(participant.identity)
      eventEmitter.emit('participantDisconnected', participant)
    })

    const releaseMeter = (publication: TrackPublication, participant: Participant) => {
      if (publication.source === Track.Source.Microphone) audioMonitoring.release(participant.identity)
    }
    roomInstance.on(RoomEvent.TrackUnsubscribed, (_track: RemoteTrack, publication: TrackPublication, participant: RemoteParticipant) =>
      releaseMeter(publication, participant))
    roomInstance.on(RoomEvent.LocalTrackUnpublished, (publication: TrackPublication, participant: LocalParticipant) =>
      releaseMeter(publication, participant))

    roomInstance.on(RoomEvent.AudioPlaybackStatusChanged, () => {
      isAudioBlocked.value = !roomInstance.canPlaybackAudio
    })
  }

  // One at a time, so two events close together can't republish the same track twice
  let videoCodecCheck: Promise<void> = Promise.resolve()
  function queueVideoCodecCheck(currentRoom: Room): void {
    videoCodecCheck = videoCodecCheck
      .then(() => matchVideoCodec(currentRoom))
      .catch(err => console.error('[LiveKit] Failed to change video format:', err))
  }

  // Publish AV1 unless someone here can't play it, moving anything we're already sending.
  // When they leave, what's running stays as it is; the next share or camera is AV1 again.
  async function matchVideoCodec(currentRoom: Room): Promise<void> {
    const needsVp8 = [...currentRoom.remoteParticipants.values()].some(p => wantsCompatibleVideo(p.metadata))
    currentRoom.options.publishDefaults = { ...currentRoom.options.publishDefaults, videoCodec: needsVp8 ? 'vp8' : 'av1' }
    if (!needsVp8) return

    const { localParticipant } = currentRoom
    for (const { track, options: published } of [...localParticipant.videoTrackPublications.values()]) {
      if (!track || published?.videoCodec === 'vp8') continue
      await localParticipant.unpublishTrack(track, false)
      await localParticipant.publishTrack(track, { source: track.source })
    }
  }

  async function fetchToken(): Promise<string> {
    const response = await $fetch('/api/livekit-token', {
      method: 'POST',
      body: {
        roomName: options.roomName,
        participantName: options.participantName,
        participantMetadata: { ...options.participantMetadata, compatibleVideo: compatibleVideo.value || undefined }
      }
    })
    token = response.token
    return response.token
  }

  // Tokens last ten minutes. LiveKit renews its own over the connection, but our API
  // needs a current one too, so calls late in a visit fetch a fresh token first.
  let renewal: Promise<string> | null = null
  async function authHeaders(): Promise<Record<string, string>> {
    if (!token) return {}
    let current = token
    if (tokenExpiry(current) - Date.now() < TOKEN_MARGIN_MS) {
      renewal ??= fetchToken().finally(() => {
        renewal = null
      })
      current = await renewal
    }
    return { Authorization: `Bearer ${current}` }
  }

  // Ask everyone for VP8 (or stop asking), now and whenever this browser joins
  const compatibleVideo = useLocalStorage('ramble-compatible-video', false)
  async function setCompatibleVideo(on: boolean): Promise<void> {
    if (compatibleVideo.value === on) return
    compatibleVideo.value = on
    if (!isConnected.value) return
    await $fetch('/api/compatible-video', { method: 'POST', headers: await authHeaders(), body: { on } })
  }

  // Connection methods
  async function connect(): Promise<void> {
    try {
      error.value = null
      disconnectReason.value = null
      connectionState.value = ConnectionState.Connecting

      const joinToken = await fetchToken()
      room.value ??= initializeRoom()
      await room.value.connect(options.serverUrl || config.public.livekitUrl, joinToken)
      await matchVideoCodec(room.value)

      await deviceManagement.refreshDevices()
    } catch (err) {
      console.error('[LiveKit] Connection failed:', err)
      error.value = err as Error
      connectionState.value = ConnectionState.Disconnected
      room.value = null
      audioMonitoring.clearAll()
      throw err
    }
  }

  async function disconnect(): Promise<void> {
    const current = room.value
    room.value = null
    token = null
    await current?.disconnect()
    audioMonitoring.clearAll()
    connectionState.value = ConnectionState.Disconnected
  }

  // Must run from a click: that's what lets the browser play audio
  async function startAudio(): Promise<void> {
    await room.value?.startAudio()
  }

  // Media control methods
  async function enableCamera(enabled = true): Promise<void> {
    const capture: VideoCaptureOptions = {
      resolution: VideoPresets.h720.resolution,
      deviceId: deviceManagement.selectedCamera.value || undefined
    }
    await getRoomOrThrow().localParticipant.setCameraEnabled(enabled, enabled ? capture : undefined)
  }

  async function enableMicrophone(enabled = true): Promise<void> {
    const capture: AudioCaptureOptions = {
      deviceId: deviceManagement.selectedMicrophone.value || undefined
    }
    await getRoomOrThrow().localParticipant.setMicrophoneEnabled(enabled, enabled ? capture : undefined)
  }

  const hasUsedMicrophone = () =>
    !!room.value?.localParticipant.getTrackPublication(Track.Source.Microphone)

  async function enableScreenShare(enabled = true): Promise<void> {
    const { localParticipant } = getRoomOrThrow()
    if (!enabled) {
      await localParticipant.setScreenShareEnabled(false)
      return
    }

    const capture = (audio: boolean) => localParticipant.createScreenTracks({
      audio,
      resolution: { width: 1920, height: 1080, frameRate: 60 },
      // Whole-screen capture isn't throttled the way a background tab is
      video: { displaySurface: 'monitor' },
      contentHint: 'motion',
      selfBrowserSurface: 'exclude'
    })

    let tracks
    try {
      tracks = await capture(true)
    } catch (err) {
      if (isPickerDismissed(err)) return
      // Some systems can't capture sound with the screen; share the picture alone
      try {
        tracks = await capture(false)
      } catch (retryError) {
        if (isPickerDismissed(retryError)) return
        throw err
      }
    }

    try {
      await Promise.all(tracks.map(track => localParticipant.publishTrack(track)))
    } catch (err) {
      // Don't leave the browser's "sharing your screen" bar up for a share nobody gets
      await localParticipant.unpublishTracks(tracks)
      tracks.forEach(track => track.stop())
      throw err
    }
  }

  // Device management - delegate to deviceManagement composable
  const switchCamera = (deviceId: string) => deviceManagement.switchCamera(room.value, deviceId)
  const switchMicrophone = (deviceId: string) =>
    deviceManagement.switchMicrophone(room.value, deviceId, isMicrophoneEnabled.value)
  const switchSpeaker = (deviceId: string) => deviceManagement.switchSpeaker(room.value, deviceId)

  // Tracks, read straight from LiveKit; ROOM_STATE_EVENTS keep callers up to date
  const trackOf = (identity: string, source: Track.Source) =>
    findParticipant(identity)?.getTrackPublication(source)?.track

  const getVideoTrack = (identity: string, source: VideoSource = 'camera') =>
    trackOf(identity, source === 'camera' ? Track.Source.Camera : Track.Source.ScreenShare) as VideoTrackLike | undefined
  const getAudioTrack = (identity: string) =>
    trackOf(identity, Track.Source.Microphone) as AudioTrackLike | undefined
  const getScreenShareAudioTrack = (identity: string) =>
    trackOf(identity, Track.Source.ScreenShareAudio) as AudioTrackLike | undefined

  function getVoice(identity: string): Voice {
    const participant = findParticipant(identity)
    const track = participant?.getTrackPublication(Track.Source.Microphone)?.track as AudioTrackLike | undefined
    const flat = (level: number): Voice => ({ level, bands: Array<number>(VOICE_BANDS).fill(level) })
    if (!participant || !track) return flat(0)
    // LiveKit's own level is coarser and later, but needs no permission to measure
    return audioMonitoring.measure(identity, track) ?? flat(participant.audioLevel)
  }

  // Auto-connect if requested
  if (options.autoConnect) {
    onMounted(() => {
      connect().catch(console.error)
    })
  }

  // Cleanup on unmount
  onUnmounted(() => {
    disconnect().catch(console.error)
  })

  return {
    // Room state
    room,
    roomName: options.roomName,
    isConnected,
    isConnecting,
    error: readonly(error) as Readonly<Ref<Error | null>>,
    disconnectReason: readonly(disconnectReason),
    isAudioBlocked: readonly(isAudioBlocked),

    // Participants
    localParticipant,
    remoteParticipants,
    participantCount,

    // Local media state
    isCameraEnabled,
    isMicrophoneEnabled,
    isScreenShareEnabled,

    // Device management
    cameras: deviceManagement.cameras,
    microphones: deviceManagement.microphones,
    speakers: deviceManagement.speakers,
    selectedCamera: deviceManagement.selectedCamera,
    selectedMicrophone: deviceManagement.selectedMicrophone,
    selectedSpeaker: deviceManagement.selectedSpeaker,
    supportsSpeakerSelection: deviceManagement.supportsSpeakerSelection,

    // Methods
    connect,
    disconnect,
    startAudio,

    // Media controls
    enableCamera,
    enableMicrophone,
    enableScreenShare,
    hasUsedMicrophone,

    // Device selection
    switchCamera,
    switchMicrophone,
    switchSpeaker,
    refreshDevices: deviceManagement.refreshDevices,

    // Tracks
    getVideoTrack,
    getAudioTrack,
    getScreenShareAudioTrack,
    getVoice,

    // Video format
    compatibleVideo: readonly(compatibleVideo),
    setCompatibleVideo,

    // Auth
    authHeaders,

    // Events
    on: eventEmitter.on,
    off: eventEmitter.off
  }
}
