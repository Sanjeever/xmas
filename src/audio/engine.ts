import bellWasmUrl from '../assets/bell_synth.wasm?url'
import workletUrl from './bell-worklet.ts?worker&url'
import type {
  BellWasmExports,
  SynthCommand,
  WorkletInMessage,
  WorkletOutMessage,
} from './wasm-types.ts'

const WORKLET_PROCESSOR = 'bell-synth-processor'
const RENDER_BLOCK = 128

interface SynthBackend {
  send: (command: SynthCommand) => void
  dispose: () => void
}

export class BellAudioEngine {
  private context: AudioContext | null = null
  private backend: SynthBackend | null = null
  private wasmBytesPromise: Promise<ArrayBuffer> | null = null
  private readyPromise: Promise<void> | null = null

  preload() {
    void this.loadWasmBytes().catch(() => {
      // Errors surface when playback is explicitly initiated by the user.
    })
  }

  async ensureReady(): Promise<void> {
    if (this.context && this.backend) {
      if (this.context.state === 'suspended') {
        await this.context.resume()
      }
      return
    }
    if (!this.readyPromise) {
      this.readyPromise = this.initialize().catch(err => {
        this.readyPromise = null
        throw err
      })
    }
    await this.readyPromise
    if (this.context && this.context.state === 'suspended') {
      await this.context.resume()
    }
  }

  async playBell(
    noteIndex: number,
    pan: number,
    velocity = 0.88
  ): Promise<void> {
    await this.sendCommand({ type: 'bell', noteIndex, velocity, pan })
  }

  async playStar(): Promise<void> {
    await this.sendCommand({ type: 'star' })
  }

  async playWoodTap(step: number): Promise<void> {
    await this.sendCommand({ type: 'wood', step })
  }

  async playSnowman(): Promise<void> {
    await this.sendCommand({ type: 'snowman' })
  }

  dispose() {
    this.backend?.dispose()
    this.backend = null
    if (this.context) {
      void this.context.close()
      this.context = null
    }
    this.readyPromise = null
  }

  private async sendCommand(command: SynthCommand): Promise<void> {
    await this.ensureReady()
    this.backend?.send(command)
  }

  private loadWasmBytes(): Promise<ArrayBuffer> {
    if (!this.wasmBytesPromise) {
      this.wasmBytesPromise = fetch(bellWasmUrl)
        .then(async response => {
          if (!response.ok) {
            throw new Error(
              `HTTP ${response.status} while loading bell synthesizer`
            )
          }
          return response.arrayBuffer()
        })
        .catch(err => {
          this.wasmBytesPromise = null
          throw new Error('Failed to load WebAssembly bell synthesizer', {
            cause: err,
          })
        })
    }
    return this.wasmBytesPromise
  }

  private async initialize(): Promise<void> {
    const AudioCtx = window.AudioContext
    if (!AudioCtx) {
      throw new Error('Web Audio API is unavailable in this browser')
    }

    const context = new AudioCtx({ latencyHint: 'interactive' })
    if (context.state === 'suspended') {
      void context.resume().catch(() => {})
    }
    const wasmBytes = await this.loadWasmBytes()

    try {
      this.backend = context.audioWorklet
        ? await createWorkletBackend(context, wasmBytes)
        : await createBufferedBackend(context, wasmBytes)
      this.context = context
    } catch (err) {
      await context.close().catch(() => {})
      throw new Error('Failed to start WebAssembly bell audio engine', {
        cause: err,
      })
    }
  }
}

async function createWorkletBackend(
  context: AudioContext,
  wasmBytes: ArrayBuffer
): Promise<SynthBackend> {
  await context.audioWorklet.addModule(workletUrl)
  const node = new AudioWorkletNode(context, WORKLET_PROCESSOR, {
    numberOfInputs: 0,
    numberOfOutputs: 1,
    outputChannelCount: [2],
  })
  node.connect(context.destination)

  const { promise, resolve, reject } = Promise.withResolvers<void>()
  node.port.onmessage = (event: MessageEvent<WorkletOutMessage>) => {
    const message = event.data
    if (message.type === 'ready') {
      resolve()
    } else if (message.type === 'error') {
      reject(new Error(message.message))
    }
  }

  const ownedCopy = wasmBytes.slice(0)
  const initMessage: WorkletInMessage = { type: 'init', wasmBytes: ownedCopy }
  node.port.postMessage(initMessage, [ownedCopy])
  await promise

  return {
    send(command) {
      node.port.postMessage(command)
    },
    dispose() {
      node.port.onmessage = null
      node.disconnect()
    },
  }
}

/**
 * Used only when AudioWorklet is absent (for example plain HTTP on a local network).
 * Runs the same compiled Rust/Wasm module into short stereo AudioBuffers.
 */
async function createBufferedBackend(
  context: AudioContext,
  wasmBytes: ArrayBuffer
): Promise<SynthBackend> {
  const { instance } = await WebAssembly.instantiate(wasmBytes.slice(0), {})
  const exports = instance.exports as BellWasmExports
  const sampleRate = context.sampleRate
  const leftPtr = exports.synth_out_left_ptr()
  const rightPtr = exports.synth_out_right_ptr()

  function durationFor(command: SynthCommand): number {
    switch (command.type) {
      case 'wood':
        return 0.55
      case 'snowman':
        return 2.2
      case 'star':
        return 3.4
      case 'bell':
        return 3.8
    }
  }

  return {
    send(command) {
      exports.synth_init(sampleRate)
      switch (command.type) {
        case 'bell':
          exports.synth_trigger_bell(
            command.noteIndex,
            command.velocity,
            command.pan
          )
          break
        case 'star':
          exports.synth_trigger_star()
          break
        case 'wood':
          exports.synth_trigger_wood_tap(command.step)
          break
        case 'snowman':
          exports.synth_trigger_snowman()
          break
      }

      const totalFrames = Math.ceil(sampleRate * durationFor(command))
      const buffer = context.createBuffer(2, totalFrames, sampleRate)
      const chLeft = buffer.getChannelData(0)
      const chRight = buffer.getChannelData(1)

      let offset = 0
      while (offset < totalFrames) {
        const chunk = Math.min(RENDER_BLOCK, totalFrames - offset)
        const rendered = exports.synth_render(chunk)
        if (rendered === 0) {
          break
        }
        const mem = exports.memory.buffer
        chLeft.set(new Float32Array(mem, leftPtr, rendered), offset)
        chRight.set(new Float32Array(mem, rightPtr, rendered), offset)
        offset += rendered
      }

      const source = context.createBufferSource()
      source.buffer = buffer
      source.connect(context.destination)
      source.start()
    },
    dispose() {},
  }
}
