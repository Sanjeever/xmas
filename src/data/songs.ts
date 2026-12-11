import { TICK_MS, type MelodyNote } from '../melody/codec.ts'

export interface Song {
  title: string
  notes: MelodyNote[]
}

// 每小节四拍。旋律用树灯编号表示，默认一拍，也可标出音符拍数。
// 伴奏用 [小节内拍点, ...树灯编号] 表示，同一拍点可以敲响多盏灯。
type Tone = number | readonly [lamp: number, beats: number]
type Measure = readonly Tone[]
type Chime = readonly [beat: number, ...lamps: number[]]

interface Section {
  melody: readonly Measure[]
  accompaniment?: readonly (readonly Chime[])[]
  beatMs?: number
}

function arrange(title: string, beatMs: number, ...sections: Section[]): Song {
  const notes: MelodyNote[] = []
  let measureStartMs = 0
  let previousMs = 0

  for (const section of sections) {
    const tempo = section.beatMs ?? beatMs
    section.melody.forEach((measure, index) => {
      const chimes: Chime[] = [...(section.accompaniment?.[index] ?? [])]
      let beat = 0
      for (const tone of measure) {
        const [lamp, beats] = typeof tone === 'number' ? [tone, 1] : tone
        chimes.push([beat, lamp])
        beat += beats
      }

      chimes.sort(([first], [second]) => first - second)
      const ringing = new Set<number>()
      for (const [at, ...lamps] of chimes) {
        const timeMs =
          Math.round((measureStartMs + at * tempo) / TICK_MS) * TICK_MS
        if (timeMs !== previousMs) ringing.clear()
        for (const lamp of lamps) {
          if (ringing.has(lamp)) continue
          notes.push({ note: lamp - 1, dtMs: timeMs - previousMs })
          previousMs = timeMs
          ringing.add(lamp)
        }
      }
      measureStartMs += 4 * tempo
    })
  }

  return { title, notes }
}

const jingleTheme: readonly Measure[] = [
  [3, 3, [3, 2]],
  [3, 3, [3, 2]],
  [3, 5, [1, 1.5], [2, 0.5]],
  [[3, 4]],
  [4, 4, [4, 1.5], [4, 0.5]],
  [4, 3, 3, [3, 0.5], [3, 0.5]],
  [3, 2, 2, 3],
]

const twinkleTheme: readonly Measure[] = [
  [1, 1, 5, 5],
  [6, 6, [5, 2]],
  [4, 4, 3, 3],
  [2, 2, [1, 2]],
]

const twinkleMiddle: readonly Measure[] = [
  [5, 5, 4, 4],
  [3, 3, [2, 2]],
  [5, 5, 4, 4],
  [3, 3, [2, 2]],
]

const odeTheme: readonly Measure[] = [
  [3, 3, 4, 5],
  [5, 4, 3, 2],
  [1, 1, 2, 3],
]

const odeMiddle: readonly Measure[] = [
  [2, 2, 3, 1],
  [2, [3, 0.5], [4, 0.5], 3, 1],
  [2, [3, 0.5], [4, 0.5], 3, 2],
  [1, 2, [5, 2]],
]

export const SONGS: Song[] = [
  arrange(
    '铃儿响叮当',
    420,
    {
      melody: [
        ...jingleTheme,
        [
          [2, 2],
          [5, 2],
        ],
      ],
      accompaniment: [
        [],
        [[3, 1, 5]],
        [
          [0, 1],
          [1.5, 3],
          [3, 5],
        ],
        [
          [0, 1],
          [1.5, 5],
          [2.5, 8],
          [3.5, 5],
        ],
        [
          [0, 6],
          [2, 1],
        ],
        [
          [0, 1],
          [2, 5],
        ],
        [
          [0, 1],
          [2, 7],
        ],
        [
          [0, 5],
          [1.5, 7],
          [3, 2],
        ],
      ],
    },
    {
      melody: [
        [[5, 0.5], [6, 0.5], 8, 6, 5],
        [[3, 1.5], [5, 0.5], 6, 3],
        [[4, 0.5], [6, 0.5], 8, 6, 4],
        [[2, 1.5], [4, 0.5], 7, 5],
      ],
      accompaniment: [
        [
          [0, 1],
          [1.5, 3],
          [2.5, 1],
        ],
        [
          [0, 6],
          [1, 1],
          [3.5, 1],
        ],
        [
          [0, 1],
          [1.5, 4],
          [2.5, 1],
        ],
        [
          [0, 5],
          [2.5, 2],
          [3.5, 7],
        ],
      ],
    },
    {
      melody: [
        ...jingleTheme,
        [
          [2, 2],
          [5, 2],
        ],
      ],
      accompaniment: [
        [
          [0, 1, 5],
          [1.5, 8],
          [3, 5],
        ],
        [
          [0, 1, 5],
          [1.5, 8],
          [3, 5],
        ],
        [
          [0, 1],
          [1.5, 8],
          [2.5, 3],
        ],
        [
          [0, 1, 5],
          [1.5, 8],
          [2.5, 5],
          [3.5, 3],
        ],
        [
          [0, 1, 6],
          [2, 6],
        ],
        [
          [0, 1],
          [1.5, 5],
          [2.5, 8],
        ],
        [
          [0, 1],
          [1.5, 5],
          [2, 7],
        ],
        [
          [0, 5, 7],
          [1.5, 4],
          [3, 2, 7],
        ],
      ],
    },
    {
      melody: [...jingleTheme.slice(0, 6), [5, 5, 4, 2], [[1, 4]]],
      accompaniment: [
        [
          [0, 1],
          [1, 5],
          [2, 8],
          [3, 5],
        ],
        [
          [0, 1],
          [1, 5],
          [2, 8],
          [3, 5],
        ],
        [
          [0, 1, 5],
          [2, 8],
        ],
        [
          [0, 1],
          [1, 5],
          [2, 8],
          [3, 5],
        ],
        [
          [0, 1, 6],
          [1.5, 8],
          [2.5, 6],
        ],
        [
          [0, 1],
          [1, 5],
          [2, 8],
        ],
        [
          [0, 7],
          [2, 5],
          [3, 7],
        ],
        [
          [0, 3, 5],
          [2, 8],
        ],
      ],
    },
    {
      beatMs: 510,
      melody: [[3, 5, [8, 2]], [[1, 4]]],
      accompaniment: [
        [
          [0, 1],
          [3, 5],
        ],
        [[0, 3, 5, 8]],
      ],
    }
  ),
  arrange(
    '小星星',
    490,
    {
      melody: twinkleTheme,
      accompaniment: [
        [],
        [[3, 3]],
        [
          [0, 6],
          [2, 5],
        ],
        [
          [0, 5],
          [3, 3],
        ],
      ],
    },
    {
      melody: twinkleMiddle,
      accompaniment: [
        [
          [0, 1],
          [1.5, 3],
          [2, 6],
        ],
        [
          [0, 1],
          [1.5, 5],
          [2, 7],
          [3.5, 5],
        ],
        [
          [0, 3],
          [1.5, 8],
          [2, 6],
        ],
        [
          [0, 1],
          [1.5, 3],
          [2, 5],
          [3.5, 7],
        ],
      ],
    },
    {
      melody: twinkleTheme,
      accompaniment: [
        [
          [0, 3],
          [1.5, 5],
          [2, 8],
        ],
        [
          [0, 4],
          [1.5, 8],
          [2, 3],
        ],
        [
          [0, 1],
          [1.5, 6],
          [2, 5],
          [3.5, 8],
        ],
        [
          [0, 5, 7],
          [2, 3],
          [3, 8],
        ],
      ],
    },
    {
      melody: [
        [[3, 0.5], [5, 0.5], 8, 7, 6],
        [[4, 1.5], [6, 0.5], 8, 6],
        [[5, 0.5], [3, 0.5], 1, 3, 5],
        [[2, 1.5], [4, 0.5], 7, 5],
      ],
      accompaniment: [
        [
          [0, 1],
          [2, 5],
          [3, 1],
        ],
        [
          [0, 1],
          [2.5, 4],
        ],
        [
          [0, 1],
          [2.5, 5],
          [3.5, 8],
        ],
        [
          [0, 5],
          [2, 4],
          [3.5, 7],
        ],
      ],
    },
    {
      melody: [
        [8, 8, 5, 5],
        [6, 6, [5, 2]],
        [4, 4, 3, 3],
        [2, 2, [1, 2]],
      ],
      accompaniment: [
        [
          [0, 1, 3],
          [1.5, 5],
          [2, 1],
          [3.5, 8],
        ],
        [
          [0, 1, 4],
          [1.5, 8],
          [2, 3],
          [3, 8],
        ],
        [
          [0, 1, 6],
          [2, 1, 5],
          [3.5, 8],
        ],
        [
          [0, 5, 7],
          [2, 3, 5],
          [3.5, 8],
        ],
      ],
    },
    {
      melody: twinkleMiddle,
      accompaniment: [
        [
          [0, 1],
          [1.5, 8],
          [2, 6],
          [3.5, 1],
        ],
        [
          [0, 1, 5],
          [2, 7],
          [3, 5],
        ],
        [
          [0, 1],
          [1.5, 3],
          [2, 1, 6],
        ],
        [
          [0, 1, 5],
          [2, 7],
          [3.5, 5],
        ],
      ],
    },
    {
      beatMs: 540,
      melody: twinkleTheme,
      accompaniment: [
        [
          [0, 3],
          [1.5, 8],
          [3, 3],
        ],
        [
          [0, 4],
          [1.5, 1],
          [2, 3],
        ],
        [
          [0, 6],
          [2, 5],
          [3.5, 8],
        ],
        [
          [0, 5],
          [2, 3, 5],
          [3.5, 8],
        ],
      ],
    }
  ),
  arrange(
    '欢乐颂',
    510,
    {
      melody: [
        ...odeTheme,
        [
          [3, 1.5],
          [2, 0.5],
          [2, 2],
        ],
      ],
      accompaniment: [
        [],
        [[3, 7]],
        [
          [0, 5],
          [2, 7],
        ],
        [
          [0, 1],
          [2, 5, 7],
        ],
      ],
    },
    {
      melody: [
        ...odeTheme,
        [
          [2, 1.5],
          [1, 0.5],
          [1, 2],
        ],
      ],
      accompaniment: [
        [
          [0, 1],
          [2, 6],
          [3, 3],
        ],
        [
          [0, 1],
          [1, 6],
          [2, 5],
          [3, 7],
        ],
        [
          [0, 3],
          [1.5, 5],
          [2, 7],
          [3, 5],
        ],
        [
          [0, 5, 7],
          [2, 3],
          [3, 8],
        ],
      ],
    },
    {
      melody: odeMiddle,
      accompaniment: [
        [
          [0, 5],
          [1.5, 7],
          [2, 1],
          [3.5, 5],
        ],
        [
          [0, 7],
          [2, 5],
          [3, 3],
        ],
        [
          [0, 5],
          [1.5, 6],
          [2.5, 5],
          [3, 7],
        ],
        [
          [0, 3],
          [1, 7],
          [2, 2, 7],
          [3.5, 5],
        ],
      ],
    },
    {
      melody: [
        ...odeTheme,
        [
          [2, 1.5],
          [1, 0.5],
          [1, 2],
        ],
      ],
      accompaniment: [
        [
          [0, 1, 5],
          [1.5, 8],
          [2, 6],
        ],
        [
          [0, 1],
          [1, 6],
          [2, 8],
          [3, 7],
        ],
        [
          [0, 3, 5],
          [2, 7],
          [3, 8],
        ],
        [
          [0, 5, 7],
          [2, 3, 5],
          [3.5, 8],
        ],
      ],
    },
    {
      melody: [
        [[5, 0.5], [3, 0.5], 1, 3, 5],
        [[6, 0.5], [4, 0.5], 1, 4, 6],
        [[7, 0.5], [5, 0.5], 2, 4, 7],
        [[8, 1.5], [7, 0.5], 5, 4],
      ],
      accompaniment: [
        [
          [0, 1],
          [1.5, 8],
          [2.5, 5],
        ],
        [
          [0, 1],
          [1.5, 8],
          [2.5, 6],
        ],
        [
          [0, 5],
          [1.5, 7],
          [2.5, 5],
        ],
        [
          [0, 1, 3],
          [2, 2],
          [3.5, 5],
        ],
      ],
    },
    {
      melody: [
        ...odeTheme,
        [
          [2, 1.5],
          [1, 0.5],
          [1, 2],
        ],
      ],
      accompaniment: [
        [
          [0, 1, 5],
          [1, 8],
          [2, 1, 6],
          [3, 8],
        ],
        [
          [0, 1, 3],
          [1, 6],
          [2, 5],
          [3, 7],
        ],
        [
          [0, 3, 5],
          [1.5, 8],
          [2, 7],
          [3, 5, 8],
        ],
        [
          [0, 5, 7],
          [2, 3, 5],
          [3, 8],
        ],
      ],
    },
    {
      beatMs: 580,
      melody: [[3, 4, [5, 2]], [[8, 4]]],
      accompaniment: [
        [
          [0, 1],
          [1, 6],
          [2, 2, 7],
        ],
        [[0, 1, 3, 5]],
      ],
    }
  ),
]
