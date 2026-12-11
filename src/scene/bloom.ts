import * as THREE from 'three'
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js'
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js'
import type { QualityProfile } from './quality.ts'

export interface BloomPipeline {
  isEnabled: () => boolean
  configure: (
    width: number,
    height: number,
    dpr: number,
    profile: QualityProfile
  ) => void
  render: () => void
  dispose: () => void
}

/**
 * Wraps Three.js EffectComposer with a downsampled HDR UnrealBloomPass so only
 * emissive filament cores, topper jewel, and fairy lights emit soft optical halation.
 */
export function createBloomPipeline(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera
): BloomPipeline {
  let composer: EffectComposer | null = null
  let renderTarget: THREE.WebGLRenderTarget | null = null
  let bloomPass: UnrealBloomPass | null = null
  let enabled = false
  let activeSamples = -1

  function tearDown() {
    composer?.dispose()
    renderTarget?.dispose()
    composer = null
    renderTarget = null
    bloomPass = null
    enabled = false
    activeSamples = -1
  }

  return {
    isEnabled: () => enabled,
    configure(width, height, dpr, profile) {
      if (!profile.bloomEnabled || profile.bloomScale <= 0) {
        tearDown()
        return
      }

      const pixelW = Math.max(1, Math.round(width * dpr))
      const pixelH = Math.max(1, Math.round(height * dpr))
      const bloomW = Math.max(2, Math.round(pixelW * profile.bloomScale))
      const bloomH = Math.max(2, Math.round(pixelH * profile.bloomScale))
      const desiredSamples = renderer.capabilities.isWebGL2
        ? Math.min(profile.bloomSamples, renderer.capabilities.maxSamples)
        : 0

      if (!composer || !bloomPass || activeSamples !== desiredSamples) {
        tearDown()
        renderTarget = new THREE.WebGLRenderTarget(pixelW, pixelH, {
          type: THREE.HalfFloatType,
          depthBuffer: true,
          stencilBuffer: false,
          samples: desiredSamples,
        })
        composer = new EffectComposer(renderer, renderTarget)
        composer.setPixelRatio(1)
        composer.setSize(pixelW, pixelH)

        const renderPass = new RenderPass(scene, camera)
        bloomPass = new UnrealBloomPass(
          new THREE.Vector2(bloomW, bloomH),
          profile.tier === 'high' ? 0.34 : 0.28,
          0.48,
          1.02
        )
        const outputPass = new OutputPass()
        composer.addPass(renderPass)
        composer.addPass(bloomPass)
        composer.addPass(outputPass)
        activeSamples = desiredSamples
      } else {
        composer.setSize(pixelW, pixelH)
        bloomPass.resolution.set(bloomW, bloomH)
        bloomPass.strength = profile.tier === 'high' ? 0.34 : 0.28
      }
      enabled = true
    },
    render() {
      if (enabled && composer) {
        composer.render()
      } else {
        renderer.render(scene, camera)
      }
    },
    dispose() {
      tearDown()
    },
  }
}
