import { TICK_MS, type MelodyNote } from '../melody/codec.ts'

export interface Song {
  title: string
  notes: MelodyNote[]
}

// 数字代表一拍。元组依次指定主旋律灯号、拍数、可选的同拍和声音。
type Tone = number | readonly [lamp: number, beats: number, harmony?: number]
type Measure = readonly Tone[]

function arrange(
  title: string,
  beatMs: number,
  measures: readonly Measure[]
): Song {
  const notes: MelodyNote[] = []
  let beat = 0
  let previousMs = 0
  for (const measure of measures) {
    for (const tone of measure) {
      const [lamp, beats, harmony] = typeof tone === 'number' ? [tone, 1] : tone
      const timeMs = Math.round((beat * beatMs) / TICK_MS) * TICK_MS
      notes.push({ note: lamp - 1, dtMs: timeMs - previousMs })
      if (harmony !== undefined) {
        notes.push({ note: harmony - 1, dtMs: 0, accompaniment: true })
      }
      beat += beats
      previousMs = timeMs
    }
  }
  return { title, notes }
}

const jingleTheme: readonly Measure[] = [
  [3, 3, [3, 2]],
  [3, 3, [3, 2]],
  [3, [5, 1, 1], [1, 1.5], [2, 0.5]],
  [[3, 4, 1]],
  [[4, 1, 1], 4, [4, 1.5], [4, 0.5]],
  [4, 3, 3, [3, 0.5], [3, 0.5]],
]

const twinkleTheme: readonly Measure[] = [
  [1, 1, 5, 5],
  [[6, 1, 4], 6, [5, 2, 3]],
  [[4, 1, 1], 4, 3, 3],
  [2, 2, [1, 2]],
]

const twinkleMiddle: readonly Measure[] = [
  [[5, 1, 3], 5, [4, 1, 1], 4],
  [3, 3, [2, 2]],
]

const odeTheme: readonly Measure[] = [
  [3, 3, 4, [5, 1, 1]],
  [[5, 1, 2], 4, 3, 2],
  [1, 1, 2, [3, 1, 1]],
]

export const SONGS: Song[] = [
  arrange('铃儿响叮当', 420, [
    ...jingleTheme,
    [3, 2, 2, 3],
    [
      [2, 2],
      [5, 2, 2],
    ],
    ...jingleTheme,
    [[5, 1, 3], 5, 4, 2],
    [[1, 4]],
  ]),
  arrange('小星星', 490, [
    ...twinkleTheme,
    ...twinkleMiddle,
    ...twinkleMiddle,
    ...twinkleTheme,
  ]),
  arrange('欢乐颂', 510, [
    ...odeTheme,
    [
      [3, 1.5, 1],
      [2, 0.5],
      [2, 2],
    ],
    ...odeTheme,
    [
      [2, 1.5],
      [1, 0.5],
      [1, 2],
    ],
  ]),
]
