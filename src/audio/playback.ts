import { getNoteOffsets, type MelodyNote } from '../melody/codec.ts'

export interface PlaybackCallbacks {
  onNote: (index: number, note: number) => void
  onProgress: (elapsedMs: number, totalMs: number) => void
  onComplete: () => void
}

export interface MelodyPlayer {
  start: (notes: readonly MelodyNote[], leadInMs?: number) => void
  stop: () => void
}

const TAIL_LINGER_MS = 1_100

export function createMelodyPlayer(callbacks: PlaybackCallbacks): MelodyPlayer {
  let timers: number[] = []
  let rafId: number | null = null
  let runId = 0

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
  }

  function start(notes: readonly MelodyNote[], leadInMs = 0) {
    stop()
    if (notes.length === 0) {
      callbacks.onComplete()
      return
    }

    const currentRun = runId
    const { offsetsMs, totalMs } = getNoteOffsets(notes)
    const melodyStartAt = performance.now() + leadInMs

    callbacks.onProgress(0, totalMs)

    offsetsMs.forEach((offsetMs, index) => {
      const delay = Math.max(0, Math.round(leadInMs + offsetMs))
      const timerId = window.setTimeout(() => {
        if (currentRun !== runId) {
          return
        }
        callbacks.onNote(index, notes[index]!.note)
        if (totalMs === 0) {
          callbacks.onProgress(0, 0)
        }
      }, delay)
      timers.push(timerId)
    })

    const endTimerId = window.setTimeout(() => {
      if (currentRun !== runId) {
        return
      }
      clearScheduled()
      callbacks.onProgress(totalMs, totalMs)
      callbacks.onComplete()
    }, Math.round(leadInMs + totalMs + TAIL_LINGER_MS))
    timers.push(endTimerId)

    const tick = () => {
      if (currentRun !== runId) {
        return
      }
      const elapsed = Math.min(Math.max(0, performance.now() - melodyStartAt), totalMs)
      callbacks.onProgress(elapsed, totalMs)
      if (elapsed < totalMs) {
        rafId = window.requestAnimationFrame(tick)
      } else {
        rafId = null
      }
    }

    rafId = window.requestAnimationFrame(tick)
  }

  return { start, stop }
}
