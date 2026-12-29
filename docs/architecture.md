# Architecture

The stack Ramble is built on, the composables that hold the client together, and where the types live.

## Technology stack

See `package.json` for exact versions.

- **Framework**: Nuxt 4 + Vue 3 + TypeScript
- **WebRTC**: LiveKit Client + Server SDK (SFU architecture)
- **UI Library**: Nuxt UI v4
- **Theme**: Nuxt UI's "Iris" preset (violet on mauve, outline buttons, Remix icons), split between `app/app.config.ts` and `app/assets/css/main.css`
- **Typography**: Nuxt Fonts (Google Fonts): Manrope for UI, Geist Mono for code, Cherry Bomb One for branding
- **Avatars**: DiceBear 11 (initial-face for people, bottts-neutral for bots)
- **AI Provider**: OpenRouter (DeepSeek V4.1 Flash by default, any OpenRouter model per bot)
- **Real-time**: LiveKit data channels for messaging
- **File Storage**: nuxt-file-storage with date-based directory structure
- **Video Layout**: Own dwindle tiling (`app/utils/tiling.ts` + `TilingLayout.vue`), no layout library
- **Notifications**: Web Push (`web-push`, VAPID, service worker in `public/sw.js`) + optional ramble-daemon (native desktop)
- **Package Manager**: pnpm (pinned via `packageManager`)
- **Hosting**: Dokploy (Railpack, Bun); LiveKit runs as a separate Docker Compose stack

## Avatar system

DiceBear 11 generates every avatar in the browser from the lowercased name:
- **People** get an `initial-face` (their initial as the mouth), **bots** a `bottts-neutral` robot face (rounded square rather than a circle)
- **Consistent**: The same name always produces the same avatar; nothing is stored
- **Lightweight**: Inline SVG data URIs, no network requests
- **Implementation**: `useDiceBearAvatar(name, kind)` where `kind` is `'user'` or `'bot'`

## Composables (`app/composables/`)

**LiveKit core:**
- **useLiveKitRoom**: Room connection, media tracks, participant management
- **useLiveKitChat**: Chat messaging via data channels, typing indicators
- **useLiveKitBots**: Bot mention/interjection detection, calls `/api/chat`
- **useAudioLevelMonitoring**: Microphone loudness and frequency bands, one shared AudioContext
- **useDeviceManagement**: Camera/mic/speaker enumeration and `switchActiveDevice` wrapper
- **useSpeakingLevel**: One tile's smoothed voice (loudness and bands), drawn straight to `VoiceVisual` without re-rendering
- **useDecodeCheck**: Notices video that arrives but never decodes (see below)
- **useEventEmitter**: Tiny generic pub-sub used inside the LiveKit composables

**User & UX:**
- **useUser**: Persistent identity (cookie clientId + localStorage username)
- **useBots**: Loads bot configs and runs client-side mention detection
- **useDiceBearAvatar**: Avatar data URI for a person (initial-face) or bot (bottts-neutral)
- **useSoundManager**: Plays notification sounds
- **useSoundSettings**: Sound preference persistence (volume + per-event mapping)
- **useDevicePreferences**: Camera/mic/speaker selection persistence
- **useDaemonSync**: Browser focus/visibility heartbeats to the optional ramble-daemon
- **usePushNotifications**: Web Push subscribe/unsubscribe, per-device event choices, and notifications for a backgrounded tab

## Video format

Cameras and screens are published as AV1. Some browsers claim AV1 and then decode nothing (Firefox on Linux with an NVIDIA driver, for one), so:
- `useDecodeCheck` watches for video that keeps arriving with no frames decoded
- That browser remembers it (`ramble-compatible-video` in localStorage) and puts it in its participant metadata, through `/api/compatible-video` when it's already in the room
- Everyone else publishes VP8 while it's there (`matchVideoCodec` in `useLiveKitRoom`), including what they were already sending. Nobody has to rejoin
- Settings, Devices has a "Compatible video" switch to turn it on or off by hand

LiveKit's own backup codec doesn't cover this: in our tests a viewer without AV1 waited for a VP8 copy that was never sent.

## Type organization

- `/shared/types/` - Types shared between client and server
  - `chat.ts` - Chat message interfaces and conversion utilities
  - `ingress.ts` - WHIP ingress request/response interfaces
  - `index.ts` - Re-exports
- `/shared/utils/` - Helpers used on both sides (`participants.ts` reserved identities, `messageContent.ts` attachment parsing, `fileTypes.ts` upload types and limits, `compatibleVideo.ts`)
- `/server/types/` - Server-only type definitions (`openrouter.ts`, `h3.d.ts` event context)
- `/server/utils/` - Server utilities: LiveKit client singleton, OpenRouter, bot context, message bus, `guards.ts` (rate limits, room checks)
