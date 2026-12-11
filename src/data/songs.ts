import type { MelodyNote } from '../melody/codec.ts'

export interface Song {
  title: string
  notes: MelodyNote[]
}

// 每个音使用树灯编号和拍数。以下均为主旋律节选。
type Tone = [lamp: number, beats: number]

function arrange(title: string, beatMs: number, score: Tone[]): Song {
  return {
    title,
    notes: score.map(([lamp], index) => ({
      note: lamp - 1,
      dtMs: index === 0 ? 0 : Math.round(score[index - 1]![1] * beatMs),
    })),
  }
}

export const SONGS: Song[] = [
  arrange('铃儿响叮当', 400, [
    [3, 1],
    [3, 1],
    [3, 2],
    [3, 1],
    [3, 1],
    [3, 2],
    [3, 1],
    [5, 1],
    [1, 1.5],
    [2, 0.5],
    [3, 4],
    [4, 1],
    [4, 1],
    [4, 1.5],
    [4, 0.5],
    [4, 1],
    [3, 1],
    [3, 1],
    [3, 0.5],
    [3, 0.5],
    [3, 1],
    [2, 1],
    [2, 1],
    [3, 1],
    [2, 2],
    [5, 2],
  ]),
  arrange('小星星', 500, [
    [1, 1],
    [1, 1],
    [5, 1],
    [5, 1],
    [6, 1],
    [6, 1],
    [5, 2],
    [4, 1],
    [4, 1],
    [3, 1],
    [3, 1],
    [2, 1],
    [2, 1],
    [1, 2],
  ]),
  arrange('欢乐颂', 520, [
    [3, 1],
    [3, 1],
    [4, 1],
    [5, 1],
    [5, 1],
    [4, 1],
    [3, 1],
    [2, 1],
    [1, 1],
    [1, 1],
    [2, 1],
    [3, 1],
    [3, 1.5],
    [2, 0.5],
    [2, 2],
    [3, 1],
    [3, 1],
    [4, 1],
    [5, 1],
    [5, 1],
    [4, 1],
    [3, 1],
    [2, 1],
    [1, 1],
    [1, 1],
    [2, 1],
    [3, 1],
    [2, 1.5],
    [1, 0.5],
    [1, 2],
  ]),
]
