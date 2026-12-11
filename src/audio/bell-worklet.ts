import type {
  BellWasmExports,
  SynthCommand,
  WorkletInMessage,
  WorkletOutMessage,
} from './wasm-types.ts'

declare const sampleRate: number

declare class AudioWorkletProcessor {
  readonly port: MessagePort
  constructor(options?: unknown)
  process(
    inputs: Float32Array[][],
    outputs: Float32Array[][],
    parameters: Record<string, Float32Array>
  ): boolean
}

declare function registerProcessor(
  name: string,
  processorCtor: new (options?: unknown) => AudioWorkletProcessor
): void

const BLOCK_SIZE = 128

class BellSynthProcessor extends AudioWorkletProcessor {
  private exports: BellWasmExports | null = null
  private pending: SynthCommand[] = []
  private memoryBuffer: ArrayBufferLike | null = null
  private leftView = new Float32Array(0)
  private rightView = new Float32Array(0)
  private leftPtr = 0
  private rightPtr = 0

  constructor() {
    super()
    this.port.onmessage = (event: MessageEvent<WorkletInMessage>) => {
      const msg = event.data
      if (msg.type === 'init') {
        void this.initialize(msg.wasmBytes)
        return
      }
      if (this.exports) {
        this.dispatch(this.exports, msg)
      } else if (this.pending.length < 32) {
        this.pending.push(msg)
      }
    }
  }

  private async initialize(wasmBytes: ArrayBuffer) {
    try {
      const { instance } = await WebAssembly.instantiate(wasmBytes, {})
      const exports = instance.exports as BellWasmExports
      exports.synth_init(sampleRate)
      this.leftPtr = exports.synth_out_left_ptr()
      this.rightPtr = exports.synth_out_right_ptr()
      this.exports = exports
      this.syncViews()

      for (const command of this.pending) {
        this.dispatch(exports, command)
      }
      this.pending = []
      const ready: WorkletOutMessage = { type: 'ready' }
      this.port.postMessage(ready)
    } catch (err) {
      const failure: WorkletOutMessage = {
        type: 'error',
        message: err instanceof Error ? err.message : String(err),
      }
      this.port.postMessage(failure)
    }
  }

  private syncViews() {
    if (!this.exports) {
      return
    }
    const buffer = this.exports.memory.buffer
    if (buffer !== this.memoryBuffer) {
      this.memoryBuffer = buffer
      this.leftView = new Float32Array(buffer, this.leftPtr, BLOCK_SIZE)
      this.rightView = new Float32Array(buffer, this.rightPtr, BLOCK_SIZE)
    }
  }

  private dispatch(exports: BellWasmExports, command: SynthCommand) {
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
  }

  override process(
    _inputs: Float32Array[][],
    outputs: Float32Array[][]
  ): boolean {
    const output = outputs[0]
    if (!output || output.length === 0) {
      return true
    }

    const outLeft = output[0]
    const outRight = output[1]
    if (!outLeft) {
      return true
    }

    if (!this.exports) {
      outLeft.fill(0)
      outRight?.fill(0)
      return true
    }

    let offset = 0
    const totalFrames = outLeft.length
    while (offset < totalFrames) {
      const chunk = Math.min(BLOCK_SIZE, totalFrames - offset)
      const rendered = this.exports.synth_render(chunk)
      this.syncViews()
      if (outRight) {
        outLeft.set(this.leftView.subarray(0, rendered), offset)
        outRight.set(this.rightView.subarray(0, rendered), offset)
      } else {
        for (let i = 0; i < rendered; i += 1) {
          outLeft[offset + i] = (this.leftView[i]! + this.rightView[i]!) * 0.5
        }
      }
      offset += rendered
      if (rendered === 0) {
        break
      }
    }

    return true
  }
}

registerProcessor('bell-synth-processor', BellSynthProcessor)
