import * as THREE from 'three'
import {
  createBrassPlaqueTexture,
  createContactShadowTexture,
} from './textures.ts'
import { sampleSnowHeight } from './buildSnow.ts'

// Seated snugly inside the front-right snow shelf, clear of the plow lane at r = 1.79.
const SNOWMAN_X = 1.01
const SNOWMAN_Z = 0.78

export interface BuiltSnowman {
  root: THREE.Group
  hitMesh: THREE.Mesh
  anchor: THREE.Object3D
  triggerHop: () => void
  update: (
    dt: number,
    elapsed: number,
    visible: boolean,
    reducedMotion: boolean
  ) => { active: boolean; shadowDirty: boolean }
  dispose: () => void
}

function buildTwigArm(material: THREE.Material, mirror: number): THREE.Group {
  const arm = new THREE.Group()
  const main = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.011, 0.16, 4, 8),
    material
  )
  main.position.set(0, 0.085, 0)
  main.castShadow = true
  arm.add(main)

  const twigA = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.008, 0.045, 3, 6),
    material
  )
  twigA.position.set(0.022 * mirror, 0.145, 0.006)
  twigA.rotation.z = -0.62 * mirror
  arm.add(twigA)

  const twigB = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.008, 0.04, 3, 6),
    material
  )
  twigB.position.set(-0.02 * mirror, 0.135, -0.005)
  twigB.rotation.z = 0.72 * mirror
  arm.add(twigB)

  return arm
}

/**
 * Recreates the repository's 2022 waving snowman (66e4402) as a flocked-ceramic figurine
 * complete with blinking bead eyes, carrot nose, coral coat buttons, twig wave, and 2022 brass plate.
 */
export function buildSnowman(options: {
  snowBump: THREE.Texture
  brassMaterial: THREE.MeshStandardMaterial
}): BuiltSnowman {
  const disposables: Array<{ dispose: () => void }> = []
  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item)
    return item
  }

  const root = new THREE.Group()
  const groundY = sampleSnowHeight(SNOWMAN_X, SNOWMAN_Z)
  root.position.set(SNOWMAN_X, groundY, SNOWMAN_Z)
  root.rotation.y = -0.44
  root.visible = false

  // Soft snow-nest depression shadow.
  const shadowTex = track(createContactShadowTexture(0.5, 2.2))
  const shadow = new THREE.Mesh(
    track(new THREE.PlaneGeometry(0.56, 0.56)),
    track(
      new THREE.MeshBasicMaterial({
        map: shadowTex,
        transparent: true,
        depthWrite: false,
      })
    )
  )
  shadow.rotation.x = -Math.PI / 2
  shadow.position.y = 0.007
  root.add(shadow)

  const figure = new THREE.Group()
  root.add(figure)

  const bodyMat = track(
    new THREE.MeshStandardMaterial({
      color: '#f4efe7',
      bumpMap: options.snowBump,
      bumpScale: 0.008,
      roughness: 0.84,
      metalness: 0,
    })
  )
  const eyeMat = track(
    new THREE.MeshPhysicalMaterial({
      color: '#1b2933',
      roughness: 0.12,
      clearcoat: 1,
    })
  )
  const noseMat = track(
    new THREE.MeshStandardMaterial({
      color: '#ec8d6e',
      roughness: 0.55,
    })
  )
  const blushMat = track(
    new THREE.MeshStandardMaterial({
      color: '#f1bec4',
      roughness: 0.82,
    })
  )
  const buttonMat = track(
    new THREE.MeshPhysicalMaterial({
      color: '#dc6862',
      roughness: 0.24,
      clearcoat: 0.7,
    })
  )
  const armMat = track(
    new THREE.MeshStandardMaterial({
      color: '#bd7a59',
      roughness: 0.78,
    })
  )
  const mouthMat = track(
    new THREE.MeshStandardMaterial({
      color: '#b8948e',
      roughness: 0.7,
    })
  )

  // Plump lower belly.
  const belly = new THREE.Mesh(
    track(new THREE.SphereGeometry(0.215, 32, 24)),
    bodyMat
  )
  belly.scale.set(1.04, 0.92, 0.96)
  belly.position.y = 0.185
  belly.castShadow = true
  belly.receiveShadow = true
  figure.add(belly)

  // Wide round head echoing the 2022 silhouette.
  const head = new THREE.Mesh(
    track(new THREE.SphereGeometry(0.195, 32, 24)),
    bodyMat
  )
  head.scale.set(1.12, 0.88, 0.98)
  head.position.y = 0.445
  head.castShadow = true
  head.receiveShadow = true
  figure.add(head)

  // Blinking obsidian bead eyes.
  const eyeGeom = track(new THREE.SphereGeometry(0.023, 14, 12))
  const leftEye = new THREE.Mesh(eyeGeom, eyeMat)
  leftEye.position.set(-0.072, 0.468, 0.175)
  const rightEye = new THREE.Mesh(eyeGeom, eyeMat)
  rightEye.position.set(0.072, 0.468, 0.175)
  figure.add(leftEye, rightEye)

  // Soft pastel rosy cheeks.
  const blushGeom = track(new THREE.SphereGeometry(0.032, 12, 10))
  const leftBlush = new THREE.Mesh(blushGeom, blushMat)
  leftBlush.scale.set(1.25, 0.78, 0.35)
  leftBlush.position.set(-0.118, 0.422, 0.162)
  const rightBlush = new THREE.Mesh(blushGeom, blushMat)
  rightBlush.scale.set(1.25, 0.78, 0.35)
  rightBlush.position.set(0.118, 0.422, 0.162)
  figure.add(leftBlush, rightBlush)

  // Rounded coral carrot nose facing slightly right-forward.
  const nose = new THREE.Mesh(
    track(new THREE.ConeGeometry(0.024, 0.088, 16)),
    noseMat
  )
  nose.position.set(0.004, 0.442, 0.215)
  nose.rotation.x = Math.PI * 0.48
  nose.rotation.z = -0.14
  nose.castShadow = true
  figure.add(nose)

  // Tiny quiet smile curve.
  const mouth = new THREE.Mesh(
    track(new THREE.TorusGeometry(0.024, 0.0055, 8, 16, Math.PI * 0.72)),
    mouthMat
  )
  mouth.position.set(0.0, 0.408, 0.184)
  mouth.rotation.z = Math.PI * 1.14
  figure.add(mouth)

  // Signature twin coral-red coat buttons.
  const buttonGeom = track(new THREE.SphereGeometry(0.024, 14, 12))
  const topBtn = new THREE.Mesh(buttonGeom, buttonMat)
  topBtn.scale.set(1, 1, 0.58)
  topBtn.position.set(0, 0.24, 0.198)
  const lowBtn = new THREE.Mesh(buttonGeom, buttonMat)
  lowBtn.scale.set(1, 1, 0.58)
  lowBtn.position.set(0, 0.172, 0.205)
  figure.add(topBtn, lowBtn)

  // Cinnamon twig arms (viewer's right arm waves continuously).
  const leftArm = buildTwigArm(armMat, -1)
  leftArm.position.set(-0.202, 0.265, 0.02)
  leftArm.rotation.z = 0.88
  const rightArm = buildTwigArm(armMat, 1)
  rightArm.position.set(0.202, 0.265, 0.02)
  rightArm.rotation.z = -0.82
  figure.add(leftArm, rightArm)
  leftArm.traverse(obj => {
    if (obj instanceof THREE.Mesh) disposables.push(obj.geometry)
  })
  rightArm.traverse(obj => {
    if (obj instanceof THREE.Mesh) disposables.push(obj.geometry)
  })

  // Miniature tilted brushed-brass "2022" nameplate nestled in the snow ahead of the figurine.
  const plaqueTex = track(createBrassPlaqueTexture('2022'))
  const plaqueMat = track(
    new THREE.MeshStandardMaterial({
      map: plaqueTex,
      metalness: 0.78,
      roughness: 0.3,
    })
  )
  const plaqueBase = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.21, 0.08, 0.016)),
    options.brassMaterial
  )
  plaqueBase.position.set(0, 0.042, 0.275)
  plaqueBase.rotation.x = -0.56
  plaqueBase.castShadow = true
  root.add(plaqueBase)

  const plaqueFace = new THREE.Mesh(
    track(new THREE.PlaneGeometry(0.196, 0.068)),
    plaqueMat
  )
  plaqueFace.position.z = 0.009
  plaqueBase.add(plaqueFace)

  const hitMesh = new THREE.Mesh(
    track(new THREE.SphereGeometry(0.38, 12, 10)),
    track(new THREE.MeshBasicMaterial({ visible: false }))
  )
  hitMesh.position.y = 0.34
  hitMesh.userData = { hitKind: 'snowman' }
  hitMesh.visible = false
  root.add(hitMesh)

  const anchor = new THREE.Object3D()
  anchor.position.set(0, 0.34, 0)
  root.add(anchor)

  let reveal = 0
  let revealVel = 0
  let hopAge = 10
  let wasShown = false

  return {
    root,
    hitMesh,
    anchor,
    triggerHop() {
      hopAge = 0
    },
    update(dt, elapsed, visible, reducedMotion) {
      const target = visible ? 1 : 0
      if (reducedMotion) {
        reveal = target
        revealVel = 0
      } else {
        const k = visible ? 115 : 150
        const d = visible ? 13 : 20
        revealVel += (k * (target - reveal) - d * revealVel) * dt
        reveal = Math.max(0, reveal + revealVel * dt)
      }

      const shown = reveal > 0.01 || visible
      const visibilityFlipped = shown !== wasShown
      wasShown = shown
      root.visible = shown
      hitMesh.visible = visible
      if (!shown) {
        return { active: false, shadowDirty: visibilityFlipped }
      }

      const clampedScale = Math.max(0.001, reveal)
      let hopY = 0
      let stretchX = 1
      let stretchY = 1
      if (hopAge < 0.5 && !reducedMotion) {
        hopAge += dt
        const t = Math.min(hopAge / 0.5, 1)
        const arc = Math.sin(t * Math.PI)
        hopY = arc * 0.16
        stretchY = 1 + Math.sin(t * Math.PI * 2) * 0.08
        stretchX = 1 / Math.sqrt(stretchY)
      }

      figure.position.y = (1 - Math.min(reveal, 1)) * -0.26 + hopY
      figure.scale.set(
        clampedScale * stretchX,
        clampedScale * stretchY,
        clampedScale * stretchX
      )
      plaqueBase.scale.setScalar(Math.min(1, clampedScale))

      if (!reducedMotion) {
        rightArm.rotation.z = -0.82 - Math.sin(elapsed * 3.4) * 0.28
        figure.rotation.z = Math.sin(elapsed * 1.7) * 0.025
        // Periodic double-blink inspired by the original 6s keyframes.
        const cycle = elapsed % 6
        const blink =
          (cycle > 0.55 && cycle < 0.67) ||
          (cycle > 1.15 && cycle < 1.27) ||
          (cycle > 4.15 && cycle < 4.27)
        const eyeScaleY = blink ? 0.12 : 1
        leftEye.scale.y = eyeScaleY
        rightEye.scale.y = eyeScaleY
      } else {
        rightArm.rotation.z = -0.92
        figure.rotation.z = 0
        leftEye.scale.y = 1
        rightEye.scale.y = 1
      }
      const transitioning =
        Math.abs(reveal - target) > 0.002 || Math.abs(revealVel) > 0.01
      const hopping = hopAge < 0.5 && !reducedMotion
      return {
        active: !reducedMotion || transitioning,
        shadowDirty: visibilityFlipped || transitioning || hopping,
      }
    },
    dispose() {
      for (const item of disposables) {
        item.dispose()
      }
    },
  }
}
