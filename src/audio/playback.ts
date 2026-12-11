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

  function stop() {
    runId += 1
    clearScheduled()
    score = []
    pausedAt = null
  }

  function start(notes: readonly MelodyNote[], leadInMs = 0) {
    stop()
    if (notes.length === 0) {
      callbacks.onComplete()
      return
    }

    score = notes
    const timeline = getNoteOffsets(notes)
    offsetsMs = timeline.offsetsMs
    totalMs = timeline.totalMs
    nextNote = 0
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

    const endTimerId = window.setTimeout(() => {
      if (currentRun !== runId) {
        return
      }
      stop()
      callbacks.onProgress(totalMs, totalMs)
      callbacks.onComplete()
    }, Math.max(0, totalMs + TAIL_LINGER_MS - positionMs))
    timers.push(endTimerId)

    const tick = () => {
      if (currentRun !== runId) {
        return
      }
      const elapsed = Math.min(Math.max(0, performance.now() - startAt), totalMs)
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
    if (!score.length || pausedAt !== null) return
    pausedAt = performance.now() - startAt
    runId++
    clearScheduled()
    callbacks.onProgress(Math.max(0, Math.min(pausedAt, totalMs)), totalMs)
  }

  function resume() {
    if (pausedAt === null) return
    schedule(pausedAt)
    pausedAt = null
  }

  return { start, pause, resume, stop }
}
