import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync, statSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const manifest = resolve(root, 'crates/bell-synth/Cargo.toml')
const built = resolve(
  root,
  'crates/bell-synth/target/wasm32-unknown-unknown/release/bell_synth.wasm'
)
const output = resolve(root, 'src/assets/bell_synth.wasm')

execFileSync(
  'cargo',
  [
    'build',
    '--manifest-path',
    manifest,
    '--target',
    'wasm32-unknown-unknown',
    '--release',
  ],
  { stdio: 'inherit' }
)

mkdirSync(dirname(output), { recursive: true })
copyFileSync(built, output)

const { size } = statSync(output)
console.log(`Built ${output} (${(size / 1024).toFixed(1)} KiB)`)
