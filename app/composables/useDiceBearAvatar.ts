import { Avatar, Style } from '@dicebear/core'
import initialFaceDefinition from '@dicebear/styles/initial-face.json'
import botttsNeutralDefinition from '@dicebear/styles/bottts-neutral.json'

// Styles validate their definition on construction, so build each once and reuse it
const initialFace = new Style(initialFaceDefinition)
const botttsNeutral = new Style(botttsNeutralDefinition)

// The same few names are drawn all over the page, so each face is generated once
const drawn = new Map<string, string>()

function draw(name: string, kind: 'user' | 'bot'): string {
  if (!name) return ''
  const seed = name.toLowerCase()
  const key = `${kind}:${seed}`
  let uri = drawn.get(key)
  if (!uri) {
    const options = { seed, size: 128 }
    uri = (kind === 'bot' ? new Avatar(botttsNeutral, options) : new Avatar(initialFace, options)).toDataUri()
    // The join screen draws one per keystroke; don't keep them forever
    if (drawn.size > 200) drawn.clear()
    drawn.set(key, uri)
  }
  return uri
}

// People get a little face whose mouth is their initial (on a pastel picked by seed);
// bots get a robot face, each unique to its name
export function useDiceBearAvatar(seed: string, kind: 'user' | 'bot' = 'user') {
  return computed(() => draw(seed, kind))
}
