import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { sampleSnowHeight } from './buildSnow.ts'
import {
  createBrassPlaqueTexture,
  createContactShadowTexture,
  createKnitFabricTextures,
  type SurfaceDetailTextures,
} from './textures.ts'

// Seated on the front-right snow shelf clear of both lower spruce boughs and the r = 1.77 plow lane.
const SNOWMAN_X = 0.96
const SNOWMAN_Z = 0.98

export interface BuiltSnowman {
  root: THREE.Group
  anchor: THREE.Object3D
  triggerHop: () => void
  update: (
    dt: number,
    elapsed: number,
    visible: boolean,
    allowAmbient: boolean,
    reducedMotion: boolean
  ) => { active: boolean; shadowDirty: boolean }
  dispose: () => void
}

function createPackedSnowballGeometry(
  radius: number,
  sx: number,
  sy: number,
  sz: number,
  seed: number,
  flattenBottom = 0
): THREE.BufferGeometry {
  const geom = new THREE.SphereGeometry(radius, 30, 22)
  const pos = geom.attributes.position as THREE.BufferAttribute
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i)
    const y = pos.getY(i)
    const z = pos.getZ(i)
    const nx = x / radius
    const ny = y / radius
    const nz = z / radius
    const lump =
      Math.sin(nx * 3.7 + seed) * Math.cos(ny * 4.1 - seed * 0.7) * 0.028 +
      Math.sin(nz * 6.3 + ny * 5.2 + seed * 1.4) * 0.014
    const scale = 1 + lump
    let py = y * sy * scale
    if (flattenBottom > 0 && ny < -0.58) {
      const k = THREE.MathUtils.smoothstep(-ny, 0.58, 1)
      py += k * flattenBottom * radius
    }
    pos.setXYZ(i, x * sx * scale, py, z * sz * scale)
  }
  geom.computeVertexNormals()
  return geom
}

function createCarrotNoseGeometry(): THREE.BufferGeometry {
  const pts: THREE.Vector2[] = []
  const steps = 14
  for (let i = 0; i <= steps; i++) {
    const t = i / steps
    const ridge = 1 + Math.sin(t * Math.PI * 12) * 0.055 * (1 - t * 0.5)
    const r = Math.max(0.0025, 0.027 * Math.pow(1 - t, 0.78) * ridge)
    pts.push(new THREE.Vector2(r, t * 0.105))
  }
  const geom = new THREE.LatheGeometry(pts, 16)
  // Slight organic downward curve and orient tip along +Z.
  const pos = geom.attributes.position as THREE.BufferAttribute
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i)
    const y = pos.getY(i)
    const z = pos.getZ(i)
    const t = y / 0.105
    const droop = -t * t * 0.014
    const sway = t * t * 0.009
    pos.setXYZ(i, x + sway, z + droop, y)
  }
  geom.computeVertexNormals()
  return geom
}

function createTwigArmGeometry(mirror: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = []
  const mainCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0.01 * mirror, 0.068, 0.008),
    new THREE.Vector3(-0.006 * mirror, 0.145, 0.014),
    new THREE.Vector3(0.008 * mirror, 0.215, 0.02),
  ])
  parts.push(new THREE.TubeGeometry(mainCurve, 10, 0.0105, 7, false))

  const forkA = new THREE.QuadraticBezierCurve3(
    new THREE.Vector3(0.002 * mirror, 0.142, 0.014),
    new THREE.Vector3(0.032 * mirror, 0.168, 0.022),
    new THREE.Vector3(0.056 * mirror, 0.194, 0.018)
  )
  parts.push(new THREE.TubeGeometry(forkA, 6, 0.0068, 6, false))

  const forkB = new THREE.QuadraticBezierCurve3(
    new THREE.Vector3(-0.003 * mirror, 0.128, 0.012),
    new THREE.Vector3(-0.028 * mirror, 0.152, 0.006),
    new THREE.Vector3(-0.048 * mirror, 0.172, 0.01)
  )
  parts.push(new THREE.TubeGeometry(forkB, 6, 0.0062, 6, false))

  const forkC = new THREE.QuadraticBezierCurve3(
    new THREE.Vector3(0.004 * mirror, 0.178, 0.018),
    new THREE.Vector3(0.012 * mirror, 0.206, 0.036),
    new THREE.Vector3(0.018 * mirror, 0.228, 0.044)
  )
  parts.push(new THREE.TubeGeometry(forkC, 5, 0.0052, 5, false))

  const merged = mergeGeometries(parts, false)
  for (const part of parts) part.dispose()
  merged.computeVertexNormals()
  return merged
}

function createBeanieCrownGeometry(): THREE.LatheGeometry {
  const pts: THREE.Vector2[] = []
  const steps = 16
  for (let i = 0; i <= steps; i++) {
    const t = i / steps
    const theta = t * Math.PI * 0.5
    const pinch = 1 - Math.pow(t, 3.2) * 0.18
    const r = Math.max(0.003, Math.cos(theta) * 0.162 * pinch)
    const y = Math.sin(theta) * 0.155
    pts.push(new THREE.Vector2(r, y))
  }
  const geom = new THREE.LatheGeometry(pts, 28)
  geom.computeVertexNormals()
  return geom
}

function createScarfTailGeometry(): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape()
  shape.moveTo(-0.036, 0)
  shape.quadraticCurveTo(-0.046, -0.095, -0.056, -0.195)
  shape.lineTo(0.044, -0.205)
  shape.quadraticCurveTo(0.042, -0.098, 0.034, 0)
  shape.closePath()
  const geom = new THREE.ExtrudeGeometry(shape, {
    depth: 0.018,
    bevelEnabled: true,
    bevelThickness: 0.006,
    bevelSize: 0.005,
    bevelSegments: 2,
    curveSegments: 10,
  })
  const pos = geom.attributes.position as THREE.BufferAttribute
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i)
    const z = pos.getZ(i)
    const t = Math.min(1, Math.max(0, -y / 0.205))
    // Drape naturally outward over the round lower snow belly.
    pos.setZ(i, z + Math.sin(t * Math.PI * 0.85) * 0.042)
  }
  geom.computeVertexNormals()
  return geom
}

function createButtonGeometry(): THREE.BufferGeometry {
  const rim = new THREE.TorusGeometry(0.021, 0.006, 8, 16)
  const disc = new THREE.CylinderGeometry(0.021, 0.022, 0.009, 16)
  disc.rotateX(Math.PI / 2)
  const merged = mergeGeometries([rim, disc], false)
  rim.dispose()
  disc.dispose()
  merged.computeVertexNormals()
  return merged
}

/**
 * Hand-packed miniature homage to the repository's 2022 waving snowman (66e4402),
 * dressed in wool-knit scarf and beanie with coal features, curved carrot nose,
 * branching twigs, and a dark-etched 2022 bronze nameplate.
 */
export function buildSnowman(options: {
  snowDetail: SurfaceDetailTextures
  brassMaterial: THREE.MeshStandardMaterial
  anisotropy: number
}): BuiltSnowman {
  const disposables: Array<{ dispose: () => void }> = []
  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item)
    return item
  }

  const root = new THREE.Group()
  const groundY = sampleSnowHeight(SNOWMAN_X, SNOWMAN_Z)
  root.position.set(SNOWMAN_X, groundY - 0.012, SNOWMAN_Z)
  root.rotation.y = -0.38
  root.scale.setScalar(1.08)
  root.visible = false

  const shadowTex = track(createContactShadowTexture(0.58, 2.05))
  const shadow = new THREE.Mesh(
    track(new THREE.PlaneGeometry(0.68, 0.68)),
    track(
      new THREE.MeshBasicMaterial({
        map: shadowTex,
        transparent: true,
        depthWrite: false,
      })
    )
  )
  shadow.rotation.x = -Math.PI / 2
  shadow.position.y = 0.016
  root.add(shadow)

  const figure = new THREE.Group()
  root.add(figure)

  const bodyMat = track(
    new THREE.MeshStandardMaterial({
      color: '#edf2f7',
      normalMap: options.snowDetail.normalMap,
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughnessMap: options.snowDetail.roughnessMap,
      roughness: 1,
      metalness: 0,
    })
  )
  const coalMat = track(
    new THREE.MeshStandardMaterial({
      color: '#181e24',
      roughness: 0.28,
      metalness: 0.14,
    })
  )
  const noseMat = track(
    new THREE.MeshStandardMaterial({
      color: '#d96e3c',
      roughness: 0.72,
      metalness: 0,
    })
  )
  const blushMat = track(
    new THREE.MeshStandardMaterial({
      color: '#e6a5ac',
      roughness: 0.92,
      transparent: true,
      opacity: 0.58,
    })
  )
  const buttonMat = track(
    new THREE.MeshStandardMaterial({
      color: '#bf3e3b',
      roughness: 0.24,
      metalness: 0.08,
    })
  )
  const twigMat = track(
    new THREE.MeshStandardMaterial({
      color: '#5a3a24',
      roughness: 0.92,
      metalness: 0,
    })
  )
  const knitTex = track(
    createKnitFabricTextures('#8b252a', '#e9dec8', options.anisotropy)
  )
  const knitMat = track(
    new THREE.MeshStandardMaterial({
      map: knitTex.map,
      normalMap: knitTex.normalMap,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughnessMap: knitTex.roughnessMap,
      roughness: 1,
      metalness: 0,
    })
  )
  const creamWoolMat = track(
    new THREE.MeshStandardMaterial({
      color: '#eae0cc',
      normalMap: knitTex.normalMap,
      normalScale: new THREE.Vector2(0.7, 0.7),
      roughness: 0.95,
      metalness: 0,
    })
  )

  const belly = new THREE.Mesh(
    track(createPackedSnowballGeometry(0.225, 1.05, 0.9, 0.97, 1.3, 0.16)),
    bodyMat
  )
  belly.position.y = 0.185
  belly.castShadow = true
  belly.receiveShadow = true
  figure.add(belly)

  const head = new THREE.Mesh(
    track(createPackedSnowballGeometry(0.19, 1.09, 0.89, 0.98, 4.7)),
    bodyMat
  )
  head.position.y = 0.445
  head.castShadow = true
  head.receiveShadow = true
  figure.add(head)

  // Wool-knit scarf tucked neatly into the waist seam with side knot and fringed tail.
  const scarfWrap = new THREE.Mesh(
    track(new THREE.TorusGeometry(0.156, 0.036, 12, 32)),
    knitMat
  )
  scarfWrap.rotation.x = Math.PI / 2 + 0.06
  scarfWrap.position.y = 0.312
  scarfWrap.scale.set(1.06, 1.0, 0.95)
  scarfWrap.castShadow = true
  scarfWrap.receiveShadow = true
  figure.add(scarfWrap)

  const scarfKnot = new THREE.Mesh(
    track(createPackedSnowballGeometry(0.044, 1.15, 0.9, 0.88, 9.1)),
    knitMat
  )
  scarfKnot.position.set(0.088, 0.304, 0.145)
  scarfKnot.castShadow = true
  figure.add(scarfKnot)

  const scarfTail = new THREE.Mesh(track(createScarfTailGeometry()), knitMat)
  scarfTail.position.set(0.095, 0.296, 0.152)
  scarfTail.rotation.y = 0.42
  scarfTail.rotation.z = 0.14
  scarfTail.castShadow = true
  figure.add(scarfTail)

  const fringeGeom = track(new THREE.CylinderGeometry(0.0045, 0.0038, 0.036, 5))
  for (let i = 0; i < 4; i++) {
    const f = new THREE.Mesh(fringeGeom, creamWoolMat)
    f.position.set(-0.042 + i * 0.026, -0.214, 0.022)
    scarfTail.add(f)
  }

  // Jauntily tilted knitted beanie with folded cuff and fluffy cream pom-pom.
  const hatGroup = new THREE.Group()
  hatGroup.position.set(-0.028, 0.562, -0.015)
  hatGroup.rotation.z = 0.26
  hatGroup.rotation.x = -0.14
  figure.add(hatGroup)

  const cuff = new THREE.Mesh(
    track(new THREE.TorusGeometry(0.158, 0.034, 12, 30)),
    knitMat
  )
  cuff.rotation.x = Math.PI / 2
  cuff.scale.set(1.05, 0.97, 1.05)
  cuff.castShadow = true
  hatGroup.add(cuff)

  const crown = new THREE.Mesh(track(createBeanieCrownGeometry()), knitMat)
  crown.position.y = 0.008
  crown.scale.set(1.04, 1, 0.96)
  crown.castShadow = true
  crown.receiveShadow = true
  hatGroup.add(crown)

  const pom = new THREE.Mesh(
    track(createPackedSnowballGeometry(0.048, 1.06, 0.96, 1.04, 13.4)),
    creamWoolMat
  )
  pom.position.set(-0.012, 0.184, -0.008)
  pom.castShadow = true
  hatGroup.add(pom)

  // Irregular faceted coal eyes preserving the periodic double-blink.
  const eyeGeom = track(new THREE.DodecahedronGeometry(0.023, 0))
  const leftEye = new THREE.Mesh(eyeGeom, coalMat)
  leftEye.position.set(-0.068, 0.466, 0.174)
  leftEye.rotation.set(0.3, 0.4, 0.1)
  const rightEye = new THREE.Mesh(eyeGeom, coalMat)
  rightEye.position.set(0.068, 0.466, 0.174)
  rightEye.rotation.set(-0.2, 0.9, 0.3)
  figure.add(leftEye, rightEye)

  const blushGeom = track(new THREE.SphereGeometry(0.031, 12, 10))
  const leftBlush = new THREE.Mesh(blushGeom, blushMat)
  leftBlush.scale.set(1.24, 0.72, 0.28)
  leftBlush.position.set(-0.114, 0.425, 0.158)
  const rightBlush = new THREE.Mesh(blushGeom, blushMat)
  rightBlush.scale.set(1.24, 0.72, 0.28)
  rightBlush.position.set(0.114, 0.425, 0.158)
  figure.add(leftBlush, rightBlush)

  const nose = new THREE.Mesh(track(createCarrotNoseGeometry()), noseMat)
  nose.position.set(0.002, 0.442, 0.174)
  nose.rotation.y = 0.08
  nose.castShadow = true
  figure.add(nose)

  const pebbleGeom = track(new THREE.DodecahedronGeometry(0.0085, 0))
  for (let i = 0; i < 5; i++) {
    const t = i / 4 - 0.5
    const pebble = new THREE.Mesh(pebbleGeom, coalMat)
    pebble.position.set(t * 0.082, 0.4 + t * t * 0.052, 0.181 - t * t * 0.032)
    figure.add(pebble)
  }

  // Twin rimmed coral-red coat buttons echoing the original design.
  const buttonGeom = track(createButtonGeometry())
  const topBtn = new THREE.Mesh(buttonGeom, buttonMat)
  topBtn.position.set(-0.008, 0.232, 0.212)
  topBtn.rotation.x = -0.18
  const lowBtn = new THREE.Mesh(buttonGeom, buttonMat)
  lowBtn.position.set(-0.006, 0.16, 0.222)
  lowBtn.rotation.x = 0.08
  figure.add(topBtn, lowBtn)

  const leftArm = new THREE.Mesh(track(createTwigArmGeometry(-1)), twigMat)
  leftArm.position.set(-0.205, 0.262, 0.015)
  leftArm.rotation.z = 0.96
  leftArm.castShadow = true
  const rightArm = new THREE.Mesh(track(createTwigArmGeometry(1)), twigMat)
  rightArm.position.set(0.205, 0.262, 0.015)
  rightArm.rotation.z = -0.84
  rightArm.castShadow = true
  figure.add(leftArm, rightArm)

  // Low-glare dark-etched bronze "2022" nameplate nestled in the snow ahead of the snowman.
  const plaqueTex = track(createBrassPlaqueTexture('2022', options.anisotropy))
  const plaqueMat = track(
    new THREE.MeshStandardMaterial({
      map: plaqueTex,
      metalness: 0.24,
      roughness: 0.64,
      envMapIntensity: 0.72,
    })
  )
  const plaqueBase = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.26, 0.098, 0.022)),
    options.brassMaterial
  )
  plaqueBase.position.set(0, 0.052, 0.305)
  plaqueBase.rotation.x = -0.48
  plaqueBase.castShadow = true
  root.add(plaqueBase)

  const plaqueFace = new THREE.Mesh(
    track(new THREE.PlaneGeometry(0.246, 0.086)),
    plaqueMat
  )
  plaqueFace.position.z = 0.012
  plaqueBase.add(plaqueFace)

  const anchor = new THREE.Object3D()
  anchor.position.set(0, 0.38, 0)
  root.add(anchor)

  let reveal = 0
  let revealVel = 0
  let hopAge = 10
  let wasShown = false
  let animClock = 0

  return {
    root,
    anchor,
    triggerHop() {
      hopAge = 0
    },
    update(dt, _elapsed, visible, allowAmbient, reducedMotion) {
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
      if (!shown) {
        return { active: false, shadowDirty: visibilityFlipped }
      }

      if (allowAmbient) animClock += dt

      const clampedScale = Math.max(0.001, reveal)
      let hopY = 0
      let stretchX = 1
      let stretchY = 1
      const hopping = hopAge < 0.5 && !reducedMotion
      if (hopping) {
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
        rightArm.rotation.z = -0.84 - Math.sin(animClock * 3.4) * 0.3
        figure.rotation.z = Math.sin(animClock * 1.7) * 0.025
        const cycle = animClock % 6
        const blink =
          (cycle > 0.55 && cycle < 0.67) ||
          (cycle > 1.15 && cycle < 1.27) ||
          (cycle > 4.15 && cycle < 4.27)
        const eyeScaleY = blink ? 0.12 : 1
        leftEye.scale.y = eyeScaleY
        rightEye.scale.y = eyeScaleY
      } else {
        rightArm.rotation.z = -0.94
        figure.rotation.z = 0
        leftEye.scale.y = 1
        rightEye.scale.y = 1
      }

      const transitioning =
        Math.abs(reveal - target) > 0.002 || Math.abs(revealVel) > 0.01
      return {
        active: allowAmbient || transitioning || hopping,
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
