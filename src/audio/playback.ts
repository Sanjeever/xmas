import { getNoteOffsets, type MelodyNote } from '../melody/codec.ts'

export interface PlaybackCallbacks {
  onNote: (index: number, note: number) => void
  onProgress: (elapsedMs: number, totalMs: number) => void
  onComplete: () => void
}

export interface MelodyPlayer {
  start: (notes: readonly MelodyNote[], leadInMs?: number) => void
  pause: () => void
  resume: () => void
  seek: (positionMs: number, notes?: readonly MelodyNote[]) => number
  stop: () => void
}

const TAIL_LINGER_MS = 1_100

export function createMelodyPlayer(callbacks: PlaybackCallbacks): MelodyPlayer {
  let timers: number[] = []
  let rafId: number | null = null
  let runId = 0
  let score: readonly MelodyNote[] = []
  let offsetsMs: number[] = []
  let totalMs = 0
  let nextNote = 0
  let startAt = 0
  let pausedAt: number | null = null
  let active = false

  function clearScheduled() {
    for (const id of timers) {
      window.clearTimeout(id)
    }
    timers = []
    if (rafId !== null) {
      window.cancelAnimationFrame(rafId)
      rafId = null
    }
  }

  function loadScore(notes: readonly MelodyNote[]) {
    score = notes
    const timeline = getNoteOffsets(notes)
    offsetsMs = timeline.offsetsMs
    totalMs = timeline.totalMs
  }

  function findNextIndex(positionMs: number): number {
    for (let i = 0; i < offsetsMs.length; i++) {
      if (offsetsMs[i]! >= positionMs - 1) {
        return i
      }
    }
    return offsetsMs.length
  }

  function stop() {
    runId += 1
    clearScheduled()
    score = []
    offsetsMs = []
    totalMs = 0
    nextNote = 0
    pausedAt = null
    active = false
  }

  function start(notes: readonly MelodyNote[], leadInMs = 0) {
    stop()
    if (notes.length === 0) {
      callbacks.onComplete()
      return
    }

    loadScore(notes)
    nextNote = 0
    active = true
    callbacks.onProgress(0, totalMs)
    schedule(-leadInMs)
  }

  function schedule(positionMs: number) {
    const currentRun = runId
    startAt = performance.now() - positionMs
    for (let index = nextNote; index < score.length; index++) {
      const delay = Math.max(0, offsetsMs[index]! - positionMs)
      const timerId = window.setTimeout(() => {
        if (currentRun !== runId) {
          return
        }
        nextNote = index + 1
        callbacks.onNote(index, score[index]!.note)
        if (totalMs === 0) {
          callbacks.onProgress(0, 0)
        }
      }, delay)
      timers.push(timerId)
    }

    const endTimerId = window.setTimeout(
      () => {
        if (currentRun !== runId) {
          return
        }
        stop()
        callbacks.onProgress(totalMs, totalMs)
        callbacks.onComplete()
      },
      Math.max(0, totalMs + TAIL_LINGER_MS - positionMs)
    )
    timers.push(endTimerId)

    const tick = () => {
      if (currentRun !== runId) {
        return
      }
      const elapsed = Math.min(
        Math.max(0, performance.now() - startAt),
        totalMs
      )
      callbacks.onProgress(elapsed, totalMs)
      if (elapsed < totalMs) {
        rafId = window.requestAnimationFrame(tick)
      } else {
        rafId = null
      }
    }

    rafId = window.requestAnimationFrame(tick)
  }

  function pause() {
    if (!active || !score.length || pausedAt !== null) return
    pausedAt = Math.min(Math.max(0, performance.now() - startAt), totalMs)
    active = false
    runId++
    clearScheduled()
    callbacks.onProgress(pausedAt, totalMs)
  }

  function resume() {
    if (!score.length || pausedAt === null) return
    const target = pausedAt
    pausedAt = null
    active = true
    schedule(target)
  }

  function seek(positionMs: number, notes?: readonly MelodyNote[]): number {
    if (notes && notes !== score) {
      loadScore(notes)
    }
    if (score.length === 0) {
      return -1
    }
    const clamped = Math.min(Math.max(0, positionMs), totalMs)
    nextNote = findNextIndex(clamped)
    runId++
    clearScheduled()
    callbacks.onProgress(clamped, totalMs)
    if (active) {
      pausedAt = null
      schedule(clamped)
    } else {
      pausedAt = clamped
    }
    return nextNote - 1
  }

  return { start, pause, resume, seek, stop }
}
