import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { SONGS } from '../data/songs.ts'
import {
  buildGiftUrl,
  clampMessage,
  decodeMelody,
  encodeMelody,
  getNoteOffsets,
  MAX_RECORD_DELTA_MS,
  readMelodyTokenFromHash,
} from './codec.ts'

describe('melody codec', () => {
  it('preserves uneven hesitation timing to 10ms resolution', () => {
    const gift = {
      notes: [
        { note: 2, dtMs: 0 },
        { note: 2, dtMs: 240 },
        { note: 2, dtMs: 250 },
        { note: 4, dtMs: 1370 },
        { note: 0, dtMs: 0 }, // simultaneous chord hit
        { note: 1, dtMs: 90 }, // fast 1-byte delta
        { note: 2, dtMs: 4680 }, // long dramatic pause
      ],
      message: '',
    }

    const token = encodeMelody(gift)
    const decoded = decodeMelody(token)
    assert.deepEqual(decoded, { ok: true, gift })
  })

  it('round-trips UTF-8 gift dedications inside the hash URL', () => {
    const gift = {
      notes: [
        { note: 0, dtMs: 0 },
        { note: 4, dtMs: 520 },
        { note: 7, dtMs: 830 },
      ],
      message: '给小满，2026 平安夜快乐',
    }

    const url = buildGiftUrl('https://example.com/xmas/#old=1', gift)
    const hash = new URL(url).hash
    const token = readMelodyTokenFromHash(hash)
    assert.ok(token)
    assert.deepEqual(decodeMelody(token), { ok: true, gift })
  })

  it('preserves complete preset arrangements in gift links', () => {
    for (const song of SONGS) {
      const gift = { notes: song.notes, message: song.title }
      const url = buildGiftUrl('https://example.com/xmas/', gift)
      const token = readMelodyTokenFromHash(new URL(url).hash)
      assert.ok(token, song.title)
      assert.deepEqual(decodeMelody(token), { ok: true, gift }, song.title)
    }
  })

  it('keeps simultaneous notes in older links at their original strength', () => {
    // Version 1, two notes, C5 and E5 struck together.
    assert.deepEqual(decodeMelody('EAIAIA'), {
      ok: true,
      gift: {
        notes: [
          { note: 0, dtMs: 0 },
          { note: 2, dtMs: 0 },
        ],
        message: '',
      },
    })
  })

  it('rejects a missing accompaniment mask', () => {
    assert.deepEqual(decodeMelody('EgIAIA'), {
      ok: false,
      reason: 'truncated-accompaniment',
    })
  })

  it('clamps excessive pause durations and trims oversized messages', () => {
    const token = encodeMelody({
      notes: [
        { note: 3, dtMs: 999 },
        { note: 5, dtMs: 42_000 },
      ],
      message: '  晚安   圣诞快乐  ',
    })
    const decoded = decodeMelody(token)
    assert.deepEqual(decoded, {
      ok: true,
      gift: {
        notes: [
          { note: 3, dtMs: 0 },
          { note: 5, dtMs: MAX_RECORD_DELTA_MS },
        ],
        message: '晚安 圣诞快乐',
      },
    })
    assert.equal(Array.from(clampMessage('雪'.repeat(80))).length, 48)
  })

  it('rejects empty, truncated, tampered, or invalid UTF-8 tokens', () => {
    const valid = encodeMelody({
      notes: [
        { note: 1, dtMs: 0 },
        { note: 6, dtMs: 640 },
      ],
      message: '冬安',
    })

    assert.equal(decodeMelody('').ok, false)
    assert.equal(decodeMelody('not+valid!').ok, false)
    assert.equal(decodeMelody(valid.slice(0, -3)).ok, false)
    assert.equal(decodeMelody(`${valid}AA`).ok, false)
    // Header byte 0x20 -> unsupported version 2
    assert.equal(decodeMelody('IAEA').ok, false)
    // Flagged message with invalid UTF-8 byte 0xff
    assert.equal(decodeMelody('EQEAAf8').ok, false)
  })

  it('computes cumulative note offsets and total duration', () => {
    const result = getNoteOffsets([
      { note: 0, dtMs: 0 },
      { note: 2, dtMs: 310 },
      { note: 4, dtMs: 690 },
    ])
    assert.deepEqual(result, { offsetsMs: [0, 310, 1000], totalMs: 1000 })
  })

  it('returns null when hash has no melody parameter', () => {
    assert.equal(readMelodyTokenFromHash(''), null)
    assert.equal(readMelodyTokenFromHash('#other=1'), null)
    assert.equal(readMelodyTokenFromHash('#m='), '')
  })
})
