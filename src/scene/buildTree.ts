import * as THREE from 'three'
import { BOUGHS, CANOPY_HEIGHT, type BoughTone } from '@/data/tree.ts'
import {
  createContactShadowTexture,
  createTurnedWoodTextures,
} from './textures.ts'

export const CANOPY_SCALE = 1 / 115
export const CANOPY_BOTTOM_Y = 0.95
export const CANOPY_TOP_Y = CANOPY_BOTTOM_Y + CANOPY_HEIGHT * CANOPY_SCALE
export const TIER_HEIGHT = 50 * CANOPY_SCALE
export const PLATTER_TOP_Y = 0
export const PLATTER_BOTTOM_Y = -0.6
export const PLATTER_SNOW_RADIUS = 2.27
export const TRUNK_PIVOT_Y = 0.19
export const STAR_CENTER_Y = CANOPY_TOP_Y + 0.35

export type StarState = 'idle' | 'ready' | 'inviting' | 'playing'

export interface TierContour {
  tier: number
  centerY: number
  halfH: number
  outerRadius: number
}

const BOUGH_PALETTE: Record<
  BoughTone,
  { base: string; grain: string; highlight: string; seed: number }
> = {
  'bough-1': {
    base: '#214e46',
    grain: '#173a34',
    highlight: '#2e675d',
    seed: 101,
  },
  'bough-2': {
    base: '#286056',
    grain: '#1c473f',
    highlight: '#377b6f',
    seed: 202,
  },
  'bough-3': {
    base: '#246b42',
    grain: '#184e2f',
    highlight: '#338455',
    seed: 303,
  },
  'bough-4': {
    base: '#34764f',
    grain: '#245739',
    highlight: '#458f63',
    seed: 404,
  },
}

export const TIER_CONTOURS: readonly TierContour[] = BOUGHS.map(
  (bough, index) => {
    const outerRadius =
      bough.tier === 1 ? 0.225 : bough.width * CANOPY_SCALE * 0.5
    return {
      tier: bough.tier,
      centerY: CANOPY_TOP_Y - (index + 0.5) * TIER_HEIGHT,
      halfH: TIER_HEIGHT * 0.52,
      outerRadius,
    }
  }
)

/**
 * Returns the maximum radial extent of the turned-wood canopy around a vertical coordinate.
 */
export function sampleCanopyRadiusAt(y: number, margin = 0.085): number {
  let maxR = 0.16
  for (const contour of TIER_CONTOURS) {
    const dy = Math.abs(y - contour.centerY)
    if (dy <= contour.halfH + margin) {
      const clamped = Math.min(
        Math.max(dy - margin * 0.45, 0) / contour.halfH,
        1
      )
      const capFactor = Math.sqrt(Math.max(0, 1 - clamped * clamped * 0.72))
      const r = contour.outerRadius * (0.42 + 0.58 * capFactor)
      if (r > maxR) {
        maxR = r
      }
    }
  }
  return maxR
}

function createTierGeometry(
  contour: TierContour,
  upperRadius: number
): THREE.LatheGeometry {
  const { outerRadius, halfH, tier } = contour
  const points: THREE.Vector2[] = []

  if (tier === 1) {
    // Softly domed finial crown flowing into the brass star collar instead of a bare sphere.
    const steps = 18
    for (let i = 0; i <= steps; i++) {
      const t = i / steps
      const angle = -Math.PI * 0.44 + t * Math.PI * 0.92
      const y = Math.sin(angle) * halfH * 1.06
      const bulge = t > 0.55 ? 1 - Math.pow((t - 0.55) / 0.45, 1.8) * 0.44 : 1
      const r = Math.max(0.058, Math.cos(angle) * outerRadius * bulge)
      points.push(new THREE.Vector2(r, y))
    }
    points.push(new THREE.Vector2(0.056, halfH * 1.04))
    const geom = new THREE.LatheGeometry(points, 64)
    geom.computeVertexNormals()
    return geom
  }

  const lowerNest = Math.max(0.16, outerRadius * 0.62)
  const upperNest = Math.max(0.09, upperRadius * 0.72)

  points.push(new THREE.Vector2(lowerNest, -halfH))
  points.push(new THREE.Vector2(outerRadius - halfH * 0.78, -halfH * 0.98))

  // Rounded equatorial contour preserving the 2023 layered pill silhouette with a subtle undercut.
  const arcSteps = 18
  const rimRadius = halfH * 0.94
  const rimCenterX = Math.max(0.06, outerRadius - rimRadius)
  for (let i = 0; i <= arcSteps; i++) {
    const t = i / arcSteps
    const theta = -Math.PI * 0.48 + t * Math.PI * 0.96
    const shoulderEase = theta > 0 ? 1 - Math.sin(theta) * 0.08 : 1
    const r = rimCenterX + Math.cos(theta) * rimRadius * shoulderEase
    const y = Math.sin(theta) * rimRadius * 0.98
    points.push(new THREE.Vector2(Math.max(0.04, r), y))
  }

  points.push(new THREE.Vector2(upperNest, halfH))
  const geom = new THREE.LatheGeometry(points, 72)
  geom.computeVertexNormals()
  return geom
}

function createFrostAlphaTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = 4
  canvas.height = 64
  const ctx = canvas.getContext('2d')!
  const grad = ctx.createLinearGradient(0, 0, 0, 64)
  grad.addColorStop(0, 'rgba(255,255,255,0.62)')
  grad.addColorStop(0.52, 'rgba(255,255,255,0.92)')
  grad.addColorStop(0.78, 'rgba(255,255,255,0.58)')
  grad.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, 4, 64)
  const tex = new THREE.CanvasTexture(canvas)
  tex.flipY = false
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.ClampToEdgeWrapping
  tex.needsUpdate = true
  return tex
}

function createTierFrostRing(
  contour: TierContour,
  upperRadius: number
): THREE.BufferGeometry {
  const { outerRadius, halfH, tier } = contour
  const radialSegs = 72
  const ringSegs = 6
  const innerBase = Math.max(upperRadius * 0.78, outerRadius * 0.62)
  const outerBase = outerRadius - halfH * 0.42

  const positions = new Float32Array((radialSegs + 1) * (ringSegs + 1) * 3)
  const uvs = new Float32Array((radialSegs + 1) * (ringSegs + 1) * 2)
  const indices: number[] = []

  for (let i = 0; i <= radialSegs; i++) {
    const u = i / radialSegs
    const theta = u * Math.PI * 2
    const driftWave =
      Math.sin(theta * 3 + tier * 1.9) * 0.036 +
      Math.cos(theta * 5 - tier * 2.4) * 0.02 +
      Math.sin(theta * 8 + tier * 0.7) * 0.009

    for (let j = 0; j <= ringSegs; j++) {
      const v = j / ringSegs
      const rEdge = outerBase + driftWave * v
      const r = THREE.MathUtils.lerp(innerBase, rEdge, v)
      const curveDrop = Math.pow(v, 2.35) * halfH * 0.24
      const thickness = Math.sin(v * Math.PI) * 0.022
      const y = contour.centerY + halfH * 0.935 - curveDrop + thickness

      const vert = i * (ringSegs + 1) + j
      positions[vert * 3] = Math.cos(theta) * r
      positions[vert * 3 + 1] = y
      positions[vert * 3 + 2] = Math.sin(theta) * r
      uvs[vert * 2] = u * 4
      uvs[vert * 2 + 1] = v
    }
  }

  for (let i = 0; i < radialSegs; i++) {
    for (let j = 0; j < ringSegs; j++) {
      const a = i * (ringSegs + 1) + j
      const b = (i + 1) * (ringSegs + 1) + j
      const c = a + 1
      const d = b + 1
      // Outward +Y winding when theta sweeps from +X toward +Z.
      indices.push(a, b, c, b, d, c)
    }
  }

  const geom = new THREE.BufferGeometry()
  geom.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  geom.setAttribute('uv', new THREE.BufferAttribute(uvs, 2))
  geom.setIndex(indices)
  geom.computeVertexNormals()
  return geom
}

function createFacetedStarGeometry(
  outerR = 0.365,
  innerR = 0.148,
  depth = 0.135
): THREE.BufferGeometry {
  const perimeter: Array<[number, number]> = []
  for (let i = 0; i < 10; i++) {
    const angle = Math.PI / 2 + (i * Math.PI) / 5
    const r = i % 2 === 0 ? outerR : innerR
    perimeter.push([Math.cos(angle) * r, Math.sin(angle) * r])
  }

  const coords: number[] = []
  for (let i = 0; i < 10; i++) {
    const [x0, y0] = perimeter[i]!
    const [x1, y1] = perimeter[(i + 1) % 10]!
    // Front ridge facet (+Z normal)
    coords.push(0, 0, depth, x0, y0, 0, x1, y1, 0)
    // Back ridge facet (-Z normal)
    coords.push(0, 0, -depth, x1, y1, 0, x0, y0, 0)
  }

  const geom = new THREE.BufferGeometry()
  geom.setAttribute('position', new THREE.Float32BufferAttribute(coords, 3))
  geom.computeVertexNormals()
  return geom
}

function createWalnutPlatterGeometry(): THREE.LatheGeometry {
  const profile = [
    new THREE.Vector2(0.001, -0.56),
    new THREE.Vector2(2.04, -0.56),
    new THREE.Vector2(2.08, -0.53),
    new THREE.Vector2(2.3, -0.52),
    new THREE.Vector2(2.41, -0.45),
    new THREE.Vector2(2.49, -0.34),
    new THREE.Vector2(2.51, -0.25),
    new THREE.Vector2(2.47, -0.14),
    new THREE.Vector2(2.41, -0.05),
    new THREE.Vector2(2.44, -0.01),
    new THREE.Vector2(2.39, 0.03),
    new THREE.Vector2(2.3, 0.03),
    new THREE.Vector2(2.26, -0.04),
    new THREE.Vector2(0.001, -0.04),
  ]
  const geom = new THREE.LatheGeometry(profile, 84)
  geom.computeVertexNormals()
  return geom
}

function createWindupKeyBow(): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape()
  shape.moveTo(-0.04, -0.08)
  shape.bezierCurveTo(0.08, -0.34, 0.44, -0.38, 0.48, -0.16)
  shape.bezierCurveTo(0.51, -0.04, 0.36, -0.01, 0.29, 0)
  shape.bezierCurveTo(0.36, 0.01, 0.51, 0.04, 0.48, 0.16)
  shape.bezierCurveTo(0.44, 0.38, 0.08, 0.34, -0.04, 0.08)
  shape.closePath()

  const lowerHole = new THREE.Path()
  lowerHole.absellipse(0.24, -0.16, 0.135, 0.085, 0, Math.PI * 2, true, -0.18)
  shape.holes.push(lowerHole)

  const upperHole = new THREE.Path()
  upperHole.absellipse(0.24, 0.16, 0.135, 0.085, 0, Math.PI * 2, true, 0.18)
  shape.holes.push(upperHole)

  const geom = new THREE.ExtrudeGeometry(shape, {
    depth: 0.045,
    bevelEnabled: true,
    bevelThickness: 0.018,
    bevelSize: 0.014,
    bevelSegments: 4,
    curveSegments: 24,
  })
  geom.translate(0, 0, -0.0225)
  geom.computeVertexNormals()
  return geom
}

export interface BuiltMusicTree {
  root: THREE.Group
  /** Pivots around TRUNK_PIVOT_Y so tapping the trunk rocks tree and attached bulbs together. */
  treeRig: THREE.Group
  starGroup: THREE.Group
  starHitMesh: THREE.Mesh
  trunkHitMesh: THREE.Mesh
  brassMaterial: THREE.MeshStandardMaterial
  triggerStarSpark: () => void
  triggerNoteStarBoost: () => void
  triggerTrunkNudge: () => void
  update: (
    dt: number,
    elapsed: number,
    starState: StarState,
    reducedMotion: boolean
  ) => { active: boolean; shadowDirty: boolean }
  dispose: () => void
}

export function buildMusicTree(options: {
  snowBump: THREE.Texture
  glowTexture: THREE.Texture
  ringTexture: THREE.Texture
}): BuiltMusicTree {
  const disposables: Array<{ dispose: () => void }> = []
  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item)
    return item
  }

  const root = new THREE.Group()

  // Grounding ambient shadow under the walnut music box platter.
  const shadowTex = track(createContactShadowTexture(0.76, 1.75))
  const shadowPlane = new THREE.Mesh(
    track(new THREE.PlaneGeometry(7.8, 7.8)),
    track(
      new THREE.MeshBasicMaterial({
        map: shadowTex,
        transparent: true,
        depthWrite: false,
      })
    )
  )
  shadowPlane.rotation.x = -Math.PI / 2
  shadowPlane.position.y = PLATTER_BOTTOM_Y
  root.add(shadowPlane)

  // Recessed felt pad.
  const feltMat = track(
    new THREE.MeshStandardMaterial({
      color: '#181e1d',
      roughness: 0.96,
      metalness: 0,
    })
  )
  const feltMesh = new THREE.Mesh(
    track(new THREE.CylinderGeometry(2.04, 2.02, 0.04, 64)),
    feltMat
  )
  feltMesh.position.y = -0.58
  root.add(feltMesh)

  // Shared brushed brass hardware material.
  const brassMaterial = track(
    new THREE.MeshStandardMaterial({
      color: '#d9b462',
      metalness: 0.88,
      roughness: 0.26,
    })
  )

  // Oiled walnut platter.
  const walnutTex = track(
    createTurnedWoodTextures({
      baseHex: '#4f3320',
      grainHex: '#2f1c10',
      highlightHex: '#6c472e',
      seed: 17,
      baseRoughness: 0.44,
      roughnessSpread: 0.18,
      ringDensity: 5.5,
      repeatX: 3,
      repeatY: 2,
    })
  )
  const walnutMat = track(
    new THREE.MeshPhysicalMaterial({
      map: walnutTex.map,
      roughnessMap: walnutTex.roughnessMap,
      bumpMap: walnutTex.bumpMap,
      bumpScale: 0.012,
      roughness: 1,
      metalness: 0.02,
      clearcoat: 0.36,
      clearcoatRoughness: 0.34,
    })
  )
  const platterMesh = new THREE.Mesh(
    track(createWalnutPlatterGeometry()),
    walnutMat
  )
  // Tuck the lathe UV seam cleanly to the back (-Z).
  platterMesh.rotation.y = Math.PI
  platterMesh.castShadow = true
  platterMesh.receiveShadow = true
  root.add(platterMesh)

  // Brass inlay rim & belly hairline band.
  const upperRim = new THREE.Mesh(
    track(new THREE.TorusGeometry(2.345, 0.022, 16, 96)),
    brassMaterial
  )
  upperRim.rotation.x = Math.PI / 2
  upperRim.position.y = 0.028
  root.add(upperRim)

  const bellyBand = new THREE.Mesh(
    track(new THREE.TorusGeometry(2.502, 0.012, 12, 96)),
    brassMaterial
  )
  bellyBand.rotation.x = Math.PI / 2
  bellyBand.position.y = -0.265
  root.add(bellyBand)

  // Front subtle inlaid brass diamond escutcheon.
  const escutcheon = new THREE.Mesh(
    track(new THREE.OctahedronGeometry(0.055, 0)),
    brassMaterial
  )
  escutcheon.scale.set(1.25, 0.72, 0.25)
  escutcheon.position.set(0, -0.265, 2.504)
  root.add(escutcheon)

  // Side clockwork wind-up key.
  const keyAnchor = new THREE.Group()
  keyAnchor.position.set(2.47, -0.27, 0.24)
  keyAnchor.rotation.y = -0.14
  root.add(keyAnchor)

  const bushing = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.115, 0.135, 0.06, 24)),
    brassMaterial
  )
  bushing.rotation.z = Math.PI / 2
  bushing.position.x = 0.015
  keyAnchor.add(bushing)

  const keySpinner = new THREE.Group()
  keySpinner.position.x = 0.03
  keySpinner.rotation.x = 0.38
  keyAnchor.add(keySpinner)

  const keyShaft = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.044, 0.052, 0.28, 20)),
    brassMaterial
  )
  keyShaft.rotation.z = Math.PI / 2
  keyShaft.position.x = 0.14
  keyShaft.castShadow = true
  keySpinner.add(keyShaft)

  const keyBow = new THREE.Mesh(track(createWindupKeyBow()), brassMaterial)
  keyBow.position.x = 0.27
  keyBow.castShadow = true
  keySpinner.add(keyBow)

  // Pivoted rig holding trunk, canopy, brass star, and externally attached bulbs.
  const treeRig = new THREE.Group()
  treeRig.position.y = TRUNK_PIVOT_Y
  root.add(treeRig)

  // Brass trunk flange anchored on the snow crest.
  const flangeProfile = [
    new THREE.Vector2(0.18, -0.02),
    new THREE.Vector2(0.32, -0.02),
    new THREE.Vector2(0.31, 0.02),
    new THREE.Vector2(0.24, 0.048),
    new THREE.Vector2(0.195, 0.065),
  ]
  const flange = new THREE.Mesh(
    track(new THREE.LatheGeometry(flangeProfile, 40)),
    brassMaterial
  )
  flange.position.y = 0
  flange.receiveShadow = true
  treeRig.add(flange)

  // Turned wooden trunk.
  const trunkTex = track(
    createTurnedWoodTextures({
      baseHex: '#945b2b',
      grainHex: '#633a17',
      highlightHex: '#b2753f',
      seed: 88,
      baseRoughness: 0.62,
      roughnessSpread: 0.16,
      ringDensity: 7,
      repeatX: 2,
      repeatY: 1,
      vertical: true,
    })
  )
  const trunkMat = track(
    new THREE.MeshStandardMaterial({
      map: trunkTex.map,
      roughnessMap: trunkTex.roughnessMap,
      bumpMap: trunkTex.bumpMap,
      bumpScale: 0.015,
      roughness: 1,
      metalness: 0.02,
    })
  )
  const trunkHeight = CANOPY_BOTTOM_Y - TRUNK_PIVOT_Y + 0.09
  const trunkMesh = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.178, 0.215, trunkHeight, 36)),
    trunkMat
  )
  trunkMesh.position.y = trunkHeight * 0.5 + 0.01
  trunkMesh.castShadow = true
  trunkMesh.receiveShadow = true
  trunkMesh.userData = { hitKind: 'trunk' }
  treeRig.add(trunkMesh)

  // Eight-tier satin lacquered spruce wood canopy + organic snow rim dusting.
  const boughMaterials = new Map<BoughTone, THREE.MeshPhysicalMaterial>()
  for (const [tone, spec] of Object.entries(BOUGH_PALETTE) as Array<
    [BoughTone, (typeof BOUGH_PALETTE)[BoughTone]]
  >) {
    const tex = track(
      createTurnedWoodTextures({
        baseHex: spec.base,
        grainHex: spec.grain,
        highlightHex: spec.highlight,
        seed: spec.seed,
        baseRoughness: 0.54,
        roughnessSpread: 0.15,
        ringDensity: 6,
        repeatX: 3,
        repeatY: 1,
      })
    )
    const mat = track(
      new THREE.MeshPhysicalMaterial({
        map: tex.map,
        roughnessMap: tex.roughnessMap,
        bumpMap: tex.bumpMap,
        bumpScale: 0.009,
        roughness: 1,
        metalness: 0.01,
        clearcoat: 0.2,
        clearcoatRoughness: 0.42,
      })
    )
    boughMaterials.set(tone, mat)
  }

  const frostAlpha = track(createFrostAlphaTexture())
  const frostMat = track(
    new THREE.MeshStandardMaterial({
      color: '#dce6ef',
      bumpMap: options.snowBump,
      bumpScale: 0.01,
      alphaMap: frostAlpha,
      transparent: true,
      depthWrite: false,
      roughness: 0.9,
      metalness: 0,
    })
  )

  BOUGHS.forEach((bough, index) => {
    const contour = TIER_CONTOURS[index]!
    const upperRadius = index > 0 ? TIER_CONTOURS[index - 1]!.outerRadius : 0.07
    const geom = track(createTierGeometry(contour, upperRadius))
    const mesh = new THREE.Mesh(geom, boughMaterials.get(bough.tone)!)
    mesh.position.y = contour.centerY - TRUNK_PIVOT_Y
    mesh.rotation.y = index * 2.39996
    mesh.castShadow = true
    mesh.receiveShadow = true
    treeRig.add(mesh)

    if (bough.tier >= 2) {
      const frostGeom = track(createTierFrostRing(contour, upperRadius))
      const frostMesh = new THREE.Mesh(frostGeom, frostMat)
      frostMesh.position.y = -TRUNK_PIVOT_Y + 0.004
      frostMesh.receiveShadow = true
      frostMesh.castShadow = false
      treeRig.add(frostMesh)

      const spacer = new THREE.Mesh(
        track(new THREE.TorusGeometry(upperRadius * 0.72, 0.009, 8, 48)),
        brassMaterial
      )
      spacer.rotation.x = Math.PI / 2
      spacer.position.y =
        contour.centerY + contour.halfH - 0.008 - TRUNK_PIVOT_Y
      treeRig.add(spacer)
    }
  })

  // Brass pedestal socket crowning tier 1.
  const ferruleProfile = [
    new THREE.Vector2(0.04, 0),
    new THREE.Vector2(0.112, 0),
    new THREE.Vector2(0.104, 0.035),
    new THREE.Vector2(0.068, 0.07),
    new THREE.Vector2(0.056, 0.14),
    new THREE.Vector2(0.082, 0.17),
    new THREE.Vector2(0.044, 0.21),
  ]
  const ferrule = new THREE.Mesh(
    track(new THREE.LatheGeometry(ferruleProfile, 32)),
    brassMaterial
  )
  ferrule.position.y = CANOPY_TOP_Y - 0.02 - TRUNK_PIVOT_Y
  treeRig.add(ferrule)

  // Faceted brass topper star.
  const starGroup = new THREE.Group()
  starGroup.position.y = STAR_CENTER_Y - TRUNK_PIVOT_Y
  treeRig.add(starGroup)

  const starMat = track(
    new THREE.MeshStandardMaterial({
      color: '#e3be68',
      emissive: new THREE.Color('#f4c45c'),
      emissiveIntensity: 0.08,
      metalness: 0.86,
      roughness: 0.21,
    })
  )
  const starMesh = new THREE.Mesh(track(createFacetedStarGeometry()), starMat)
  starMesh.castShadow = true
  starGroup.add(starMesh)

  // Generous invisible touch sphere for crisp pointer raycasting on the topper star.
  const starHitMesh = new THREE.Mesh(
    track(new THREE.SphereGeometry(0.46, 16, 12)),
    track(new THREE.MeshBasicMaterial({ visible: false }))
  )
  starHitMesh.userData = { hitKind: 'star' }
  starGroup.add(starHitMesh)

  const starGlowMat = track(
    new THREE.SpriteMaterial({
      map: options.glowTexture,
      color: '#ffe29a',
      transparent: true,
      opacity: 0.18,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  )
  const starGlow = new THREE.Sprite(starGlowMat)
  starGlow.scale.setScalar(1.35)
  starGroup.add(starGlow)

  const starBeaconMat = track(
    new THREE.SpriteMaterial({
      map: options.ringTexture,
      color: '#f5dc99',
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  )
  const starBeacon = new THREE.Sprite(starBeaconMat)
  starGroup.add(starBeacon)

  const starBurstMat = track(
    new THREE.SpriteMaterial({
      map: options.ringTexture,
      color: '#fff3ce',
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  )
  const starBurst = new THREE.Sprite(starBurstMat)
  starGroup.add(starBurst)

  const starLight = new THREE.PointLight('#ffdf93', 0.45, 4.4, 2)
  starLight.position.set(0, -0.05, 0.42)
  starGroup.add(starLight)

  let sparkAge = 10
  let noteBoost = 0
  let glowSmoothed = 0.14
  let keyVelocity = 0
  let trunkAngle = 0
  let trunkVel = 0

  return {
    root,
    treeRig,
    starGroup,
    starHitMesh,
    trunkHitMesh: trunkMesh,
    brassMaterial,
    triggerStarSpark() {
      sparkAge = 0
      noteBoost = Math.max(noteBoost, 0.85)
      keyVelocity = Math.max(keyVelocity, 1.35)
    },
    triggerNoteStarBoost() {
      noteBoost = 0.55
    },
    triggerTrunkNudge() {
      const dir = trunkAngle >= 0 ? -1 : 1
      trunkVel += dir * 0.42
    },
    update(dt, elapsed, starState, reducedMotion) {
      // Damped elastic trunk rock when tapped.
      const stiffness = 135
      const damping = 11.5
      trunkVel += (-stiffness * trunkAngle - damping * trunkVel) * dt
      trunkAngle += trunkVel * dt
      treeRig.rotation.z = reducedMotion ? 0 : trunkAngle

      // Clockwork wind-up key gently turns while playing a melody.
      const targetKeyVel = starState === 'playing' && !reducedMotion ? 1.05 : 0
      keyVelocity = THREE.MathUtils.lerp(
        keyVelocity,
        targetKeyVel,
        1 - Math.exp(-dt * 4.5)
      )
      keySpinner.rotation.x += keyVelocity * dt

      // Star luminance and micro motion mapped to semantic StarState.
      noteBoost *= Math.exp(-dt * 5.2)
      let targetGlow = 0.14
      if (starState === 'ready') targetGlow = 0.42
      else if (starState === 'inviting') {
        const wave = reducedMotion ? 0.6 : 0.5 + 0.5 * Math.sin(elapsed * 2.2)
        targetGlow = 0.56 + wave * 0.34
      } else if (starState === 'playing') {
        targetGlow = 0.92
      }
      glowSmoothed = THREE.MathUtils.lerp(
        glowSmoothed,
        targetGlow,
        1 - Math.exp(-dt * 5.5)
      )
      const totalEnergy = glowSmoothed + noteBoost * 0.48

      starMat.emissiveIntensity = 0.08 + totalEnergy * 1.05
      starGlowMat.opacity = Math.min(0.95, 0.12 + totalEnergy * 0.62)
      starGlow.scale.setScalar(1.25 + totalEnergy * 0.85)
      starLight.intensity = 0.32 + totalEnergy * 2.35

      const targetYaw =
        starState === 'playing' && !reducedMotion
          ? Math.sin(elapsed * 1.45) * 0.28
          : starState === 'inviting' && !reducedMotion
            ? Math.sin(elapsed * 0.9) * 0.14
            : 0
      starMesh.rotation.y = THREE.MathUtils.lerp(
        starMesh.rotation.y,
        targetYaw,
        1 - Math.exp(-dt * 4.2)
      )
      const scalePulse = reducedMotion ? 1 : 1 + noteBoost * 0.08
      starMesh.scale.setScalar(scalePulse)

      // Inviting ring beacon for unopened melody gifts.
      if (starState === 'inviting' && !reducedMotion) {
        const cycle = (elapsed % 2.8) / 2.8
        const eased = 1 - Math.pow(1 - cycle, 2.6)
        starBeacon.visible = true
        starBeacon.scale.setScalar(0.75 + eased * 1.15)
        starBeaconMat.opacity = (1 - cycle) * 0.52
      } else {
        starBeacon.visible = false
      }

      // Single expanding chime ring when pressed or triggered.
      if (sparkAge < 0.82 && !reducedMotion) {
        sparkAge += dt
        const t = Math.min(sparkAge / 0.82, 1)
        const eased = 1 - Math.pow(1 - t, 3)
        starBurst.visible = true
        starBurst.scale.setScalar(0.72 + eased * 1.55)
        starBurstMat.opacity = (1 - t) * 0.82
      } else {
        starBurst.visible = false
      }
      const rocking =
        !reducedMotion &&
        (Math.abs(trunkAngle) > 0.0004 || Math.abs(trunkVel) > 0.002)
      const starSpinning =
        !reducedMotion &&
        (starState === 'playing' ||
          starState === 'inviting' ||
          Math.abs(starMesh.rotation.y - targetYaw) > 0.002)
      const keySpinning = Math.abs(keyVelocity) > 0.002
      const glowing =
        Math.abs(glowSmoothed - targetGlow) > 0.002 ||
        noteBoost > 0.002 ||
        (sparkAge < 0.82 && !reducedMotion)
      return {
        active: rocking || starSpinning || keySpinning || glowing,
        shadowDirty: rocking || starSpinning || keySpinning,
      }
    },
    dispose() {
      for (const item of disposables) {
        item.dispose()
      }
    },
  }
}
