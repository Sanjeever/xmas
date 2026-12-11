export const CANOPY_WIDTH = 360
export const CANOPY_HEIGHT = 400
export const TRUNK_WIDTH = 50
export const TRUNK_HEIGHT = 70
export const BULB_BASE_SIZE = 30

export type BoughTone = 'bough-1' | 'bough-2' | 'bough-3' | 'bough-4'
export type BulbColor = 'gold' | 'blue' | 'red' | 'pink'

export interface BoughSpec {
  tier: number
  width: number
  widthPct: number
  heightPct: number
  tone: BoughTone
}

export interface BulbSpec {
  index: number
  noteName: string
  solfege: string
  frequencyHz: number
  /** Matches `base_tau` in crates/bell-synth/src/lib.rs (decay_factor = 1). */
  decayTauSec: number
  digitKey: string
  letterKey: string
  /** Original grid coordinate from the 2023 tree (e8a5f45). */
  gridX: number
  gridY: number
  centerX: number
  centerY: number
  leftPct: number
  topPct: number
  /** Gentle stereo position derived from horizontal position on the canopy. */
  pan: number
  color: BulbColor
  ariaLabel: string
}

// Preserves the 2023 nth-child(4n + k) color progression where .bulbs occupied child slot 1.
const BOUGH_SEQUENCE: readonly BoughTone[] = [
  'bough-2',
  'bough-3',
  'bough-4',
  'bough-1',
]

export const BOUGHS: readonly BoughSpec[] = Array.from(
  { length: 8 },
  (_, index) => {
    const tier = index + 1
    const width = tier * 45
    return {
      tier,
      width,
      widthPct: (width / CANOPY_WIDTH) * 100,
      heightPct: (50 / CANOPY_HEIGHT) * 100,
      tone: BOUGH_SEQUENCE[index % BOUGH_SEQUENCE.length]!,
    }
  }
)

interface RawBulb {
  noteName: string
  solfege: string
  frequencyHz: number
  digitKey: string
  letterKey: string
  gridX: number
  gridY: number
  color: BulbColor
}

const BASE_BELL_FREQUENCY = 523.25116
const BASE_BELL_TAU_SEC = 1.08

// Exact eight coordinates from 2023's Xmas.tsx, ordered low-to-high from lower boughs to crown.
const RAW_BULBS: readonly RawBulb[] = [
  {
    noteName: 'C5',
    solfege: 'do',
    frequencyHz: 523.25116,
    digitKey: '1',
    letterKey: 'a',
    gridX: 35,
    gridY: 33,
    color: 'red',
  },
  {
    noteName: 'D5',
    solfege: 're',
    frequencyHz: 587.3295,
    digitKey: '2',
    letterKey: 's',
    gridX: 10,
    gridY: 30,
    color: 'gold',
  },
  {
    noteName: 'E5',
    solfege: 'mi',
    frequencyHz: 659.2551,
    digitKey: '3',
    letterKey: 'd',
    gridX: 20,
    gridY: 28,
    color: 'blue',
  },
  {
    noteName: 'F5',
    solfege: 'fa',
    frequencyHz: 698.4565,
    digitKey: '4',
    letterKey: 'f',
    gridX: 15,
    gridY: 23,
    color: 'pink',
  },
  {
    noteName: 'G5',
    solfege: 'sol',
    frequencyHz: 783.9909,
    digitKey: '5',
    letterKey: 'g',
    gridX: 30,
    gridY: 23,
    color: 'gold',
  },
  {
    noteName: 'A5',
    solfege: 'la',
    frequencyHz: 880.0,
    digitKey: '6',
    letterKey: 'h',
    gridX: 24,
    gridY: 17,
    color: 'blue',
  },
  {
    noteName: 'B5',
    solfege: 'si',
    frequencyHz: 987.7666,
    digitKey: '7',
    letterKey: 'j',
    gridX: 17,
    gridY: 12,
    color: 'red',
  },
  {
    noteName: 'C6',
    solfege: 'do',
    frequencyHz: 1046.5023,
    digitKey: '8',
    letterKey: 'k',
    gridX: 25,
    gridY: 8,
    color: 'pink',
  },
]

export const BULBS: readonly BulbSpec[] = RAW_BULBS.map((raw, index) => {
  const centerX = raw.gridX * 8 + BULB_BASE_SIZE / 2
  const centerY = raw.gridY * 8 + BULB_BASE_SIZE / 2
  const normalizedX = (centerX / CANOPY_WIDTH) * 2 - 1
  const decayTauSec =
    BASE_BELL_TAU_SEC * (BASE_BELL_FREQUENCY / raw.frequencyHz) ** 0.58
  return {
    ...raw,
    index,
    decayTauSec,
    centerX,
    centerY,
    leftPct: (centerX / CANOPY_WIDTH) * 100,
    topPct: (centerY / CANOPY_HEIGHT) * 100,
    pan: Number((normalizedX * 0.48).toFixed(3)),
    ariaLabel: `第 ${index + 1} 盏灯 ${raw.noteName}`,
  }
})

export const KEY_TO_BULB_INDEX: ReadonlyMap<string, number> = new Map(
  BULBS.flatMap(bulb => [
    [bulb.digitKey, bulb.index],
    [bulb.letterKey, bulb.index],
  ])
)

export const TRUNK_UNLOCK_TAPS = 3

/** Opening six chimes of Jingle Bells (E5 × 6). */
export const SNOWMAN_SECRET_SEQUENCE: readonly number[] = [2, 2, 2, 2, 2, 2]
