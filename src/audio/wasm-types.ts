export interface BellWasmExports extends WebAssembly.Exports {
  memory: WebAssembly.Memory
  synth_init: (sampleRate: number) => void
  synth_trigger_bell: (noteIndex: number, velocity: number, pan: number) => void
  synth_trigger_star: () => void
  synth_trigger_wood_tap: (step: number) => void
  synth_trigger_snowman: () => void
  synth_render: (frames: number) => number
  synth_out_left_ptr: () => number
  synth_out_right_ptr: () => number
}

export type SynthCommand =
  | { type: 'bell'; noteIndex: number; velocity: number; pan: number }
  | { type: 'star' }
  | { type: 'wood'; step: number }
  | { type: 'snowman' }

export type WorkletInMessage =
  | { type: 'init'; wasmBytes: ArrayBuffer }
  | SynthCommand

export type WorkletOutMessage =
  | { type: 'ready' }
  | { type: 'error'; message: string }
