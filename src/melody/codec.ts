export const FORMAT_VERSION = 1
export const TICK_MS = 10
export const MAX_NOTES = 96
export const MAX_RECORD_DELTA_MS = 8_000
export const MAX_DECODE_DELTA_MS = 10_000
export const MAX_MESSAGE_CHARS = 48
export const MAX_MESSAGE_BYTES = 192
export const HASH_PARAM = 'm'

const FLAG_HAS_MESSAGE = 0x01
const FLAG_HAS_ACCOMPANIMENT = 0x02
const NOTE_COUNT = 8
const MAX_GIFT_NOTES = 255
const SHORT_TICK_MAX = 15
const MAX_DECODE_TICKS = MAX_DECODE_DELTA_MS / TICK_MS
const BASE64URL_PATTERN = /^[A-Za-z0-9_-]+$/

const textEncoder = new TextEncoder()
const textDecoder = new TextDecoder('utf-8', { fatal: true })

export interface MelodyNote {
  note: number
  dtMs: number
  accompaniment?: true
}

export interface MelodyGift {
  notes: MelodyNote[]
  message: string
}

export type DecodeResult =
  | { ok: true; gift: MelodyGift }
  | { ok: false; reason: string }

export function clampMessage(input: string): string {
  const trimmed = input.trim().replace(/\s+/g, ' ')
  const chars = Array.from(trimmed).slice(0, MAX_MESSAGE_CHARS)
  while (
    chars.length > 0 &&
    textEncoder.encode(chars.join('')).length > MAX_MESSAGE_BYTES
  ) {
    chars.pop()
  }
  return chars.join('')
}

export function clampDeltaMs(dtMs: number): number {
  if (!Number.isFinite(dtMs) || dtMs <= 0) {
    return 0
  }
  return Math.min(Math.round(dtMs), MAX_RECORD_DELTA_MS)
}

export function encodeMelody(gift: MelodyGift): string {
  const notes = gift.notes.slice(0, MAX_GIFT_NOTES)
  if (notes.length === 0) {
    throw new RangeError('Melody must contain at least one note.')
  }

  const message = clampMessage(gift.message)
  const messageBytes =
    message.length > 0 ? textEncoder.encode(message) : new Uint8Array(0)
  let flags = messageBytes.length > 0 ? FLAG_HAS_MESSAGE : 0
  if (notes.some(event => event.accompaniment)) flags |= FLAG_HAS_ACCOMPANIMENT
  const bytes: number[] = [(FORMAT_VERSION << 4) | flags, notes.length]

  notes.forEach((event, index) => {
    const note = event.note
    if (!Number.isInteger(note) || note < 0 || note >= NOTE_COUNT) {
      throw new RangeError(`Invalid note index: ${note}`)
    }
    if (index === 0) {
      bytes.push(note)
      return
    }
    const ticks = Math.min(
      Math.round(clampDeltaMs(event.dtMs) / TICK_MS),
      MAX_DECODE_TICKS
    )
    if (ticks <= SHORT_TICK_MAX) {
      bytes.push((note << 4) | ticks)
    } else {
      bytes.push(0x80 | (note << 4) | (ticks >> 8), ticks & 0xff)
    }
  })

  if (flags & FLAG_HAS_ACCOMPANIMENT) {
    const mask = new Uint8Array(Math.ceil(notes.length / 8))
    notes.forEach((event, index) => {
      if (event.accompaniment) mask[index >> 3]! |= 1 << (index % 8)
    })
    bytes.push(...mask)
  }

  if (messageBytes.length > 0) {
    bytes.push(messageBytes.length)
    for (const byte of messageBytes) {
      bytes.push(byte)
    }
  }

  return bytesToBase64Url(Uint8Array.from(bytes))
}

export function decodeMelody(token: string): DecodeResult {
  if (!token || !BASE64URL_PATTERN.test(token)) {
    return { ok: false, reason: 'invalid-encoding' }
  }

  let bytes: Uint8Array
  try {
    bytes = base64UrlToBytes(token)
  } catch {
    return { ok: false, reason: 'invalid-base64' }
  }

  if (bytes.length < 3) {
    return { ok: false, reason: 'truncated-header' }
  }

  const header = bytes[0]!
  const version = header >> 4
  const flags = header & 0x0f
  if (version !== FORMAT_VERSION) {
    return { ok: false, reason: 'unsupported-version' }
  }
  if ((flags & ~(FLAG_HAS_MESSAGE | FLAG_HAS_ACCOMPANIMENT)) !== 0) {
    return { ok: false, reason: 'unknown-flags' }
  }

  const count = bytes[1]!
  if (count === 0) {
    return { ok: false, reason: 'invalid-note-count' }
  }

  const firstByte = bytes[2]!
  if (firstByte >= NOTE_COUNT) {
    return { ok: false, reason: 'invalid-first-note' }
  }

  const notes: MelodyNote[] = [{ note: firstByte, dtMs: 0 }]
  let cursor = 3

  for (let i = 1; i < count; i += 1) {
    if (cursor >= bytes.length) {
      return { ok: false, reason: 'truncated-notes' }
    }
    const head = bytes[cursor]!
    cursor += 1
    const isExtended = (head & 0x80) !== 0
    const note = (head >> 4) & 0x07
    let ticks = head & 0x0f

    if (isExtended) {
      if (cursor >= bytes.length) {
        return { ok: false, reason: 'truncated-delta' }
      }
      ticks = (ticks << 8) | bytes[cursor]!
      cursor += 1
    }

    if (ticks > MAX_DECODE_TICKS) {
      return { ok: false, reason: 'delta-out-of-range' }
    }
    notes.push({ note, dtMs: ticks * TICK_MS })
  }

  if (flags & FLAG_HAS_ACCOMPANIMENT) {
    const maskLength = Math.ceil(count / 8)
    if (cursor + maskLength > bytes.length) {
      return { ok: false, reason: 'truncated-accompaniment' }
    }
    notes.forEach((event, index) => {
      if (bytes[cursor + (index >> 3)]! & (1 << (index % 8))) {
        event.accompaniment = true
      }
    })
    cursor += maskLength
  }

  let message = ''
  if ((flags & FLAG_HAS_MESSAGE) !== 0) {
    if (cursor >= bytes.length) {
      return { ok: false, reason: 'truncated-message-length' }
    }
    const messageLen = bytes[cursor]!
    cursor += 1
    if (
      messageLen === 0 ||
      messageLen > MAX_MESSAGE_BYTES ||
      cursor + messageLen > bytes.length
    ) {
      return { ok: false, reason: 'invalid-message-length' }
    }
    try {
      message = clampMessage(
        textDecoder.decode(bytes.subarray(cursor, cursor + messageLen))
      )
    } catch {
      return { ok: false, reason: 'invalid-utf8' }
    }
    cursor += messageLen
  }

  if (cursor !== bytes.length) {
    return { ok: false, reason: 'trailing-bytes' }
  }

  return { ok: true, gift: { notes, message } }
}

export function getNoteOffsets(notes: readonly MelodyNote[]): {
  offsetsMs: number[]
  totalMs: number
} {
  const offsetsMs: number[] = []
  let elapsed = 0
  for (let i = 0; i < notes.length; i += 1) {
    elapsed += i === 0 ? 0 : notes[i]!.dtMs
    offsetsMs.push(elapsed)
  }
  return { offsetsMs, totalMs: elapsed }
}

export function readMelodyTokenFromHash(hash: string): string | null {
  const raw = hash.startsWith('#') ? hash.slice(1) : hash
  if (!raw) {
    return null
  }
  const params = new URLSearchParams(raw)
  return params.has(HASH_PARAM) ? (params.get(HASH_PARAM) ?? '') : null
}

export function buildGiftUrl(baseHref: string, gift: MelodyGift): string {
  const url = new URL(baseHref)
  const params = new URLSearchParams()
  params.set(HASH_PARAM, encodeMelody(gift))
  url.hash = params.toString()
  return url.toString()
}

function bytesToBase64Url(bytes: Uint8Array): string {
  const chunkSize = 0x1000
  let binary = ''
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize))
  }
  return btoa(binary)
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '')
}

function base64UrlToBytes(token: string): Uint8Array {
  const remainder = token.length % 4
  if (remainder === 1) {
    throw new SyntaxError('Invalid base64url length.')
  }
  const padded = token
    .replaceAll('-', '+')
    .replaceAll('_', '/')
    .padEnd(token.length + (remainder === 0 ? 0 : 4 - remainder), '=')
  const binary = atob(padded)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i)
  }
  return bytes
}
