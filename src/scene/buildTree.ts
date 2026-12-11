import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import {
  createBarkTextures,
  createBrushedBrassTextures,
  createContactShadowTexture,
  createSpruceBranchTextures,
  createWalnutWoodTextures,
  type SurfaceDetailTextures,
} from './textures.ts'

export const CANOPY_SCALE = 1 / 112
export const CANOPY_BOTTOM_Y = 1.12
export const CANOPY_TOP_Y = 4.52
export const CANOPY_SPAN_Y = CANOPY_TOP_Y - CANOPY_BOTTOM_Y
export const PLATTER_TOP_Y = 0
export const PLATTER_BOTTOM_Y = -0.62
export const PLATTER_SNOW_RADIUS = 2.28
export const TRUNK_PIVOT_Y = 0.14
export const STAR_CENTER_Y = CANOPY_TOP_Y + 0.34

export type StarState = 'idle' | 'ready' | 'inviting' | 'playing'

export interface CanopyBand {
  y: number
  radius: number
}

export const CANOPY_BANDS: readonly CanopyBand[] = Array.from(
  { length: 9 },
  (_, index) => {
    const t = (index + 0.5) / 9
    const y = CANOPY_TOP_Y - t * CANOPY_SPAN_Y
    return { y, radius: sampleCanopyRadiusAt(y, 0) }
  }
)

function createRng(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0
    return state / 0x100000000
  }
}

/**
 * Evaluates the outer radial silhouette of the layered Norway-spruce crown.
 */
export function sampleCanopyRadiusAt(y: number, margin = 0): number {
  const t = THREE.MathUtils.clamp((y - CANOPY_BOTTOM_Y) / CANOPY_SPAN_Y, 0, 1)
  if (y < CANOPY_BOTTOM_Y - 0.18 || y > CANOPY_TOP_Y + 0.1) {
    return 0.16 + margin
  }
  const cone = 1.56 * Math.pow(1 - t, 0.86) + 0.08 * Math.sin(t * Math.PI)
  const whorl = 1 + 0.08 * Math.sin(t * 9 * Math.PI * 2) * (1 - t * 0.45)
  const skirtEase =
    y < CANOPY_BOTTOM_Y
      ? THREE.MathUtils.smoothstep(y, CANOPY_BOTTOM_Y - 0.18, CANOPY_BOTTOM_Y)
      : 1
  return Math.max(0.08, cone * whorl * skirtEase) + margin
}

function createWalnutPlatterGeometry(): THREE.LatheGeometry {
  const profile = [
    new THREE.Vector2(0.001, -0.53),
    new THREE.Vector2(2.04, -0.53),
    new THREE.Vector2(2.14, -0.51),
    new THREE.Vector2(2.26, -0.49),
    new THREE.Vector2(2.36, -0.44),
    new THREE.Vector2(2.43, -0.37),
    new THREE.Vector2(2.48, -0.3),
    new THREE.Vector2(2.52, -0.24),
    new THREE.Vector2(2.5, -0.2),
    new THREE.Vector2(2.455, -0.185),
    new THREE.Vector2(2.485, -0.155),
    new THREE.Vector2(2.47, -0.09),
    new THREE.Vector2(2.41, -0.03),
    new THREE.Vector2(2.445, 0.006),
    new THREE.Vector2(2.42, 0.036),
    new THREE.Vector2(2.33, 0.042),
    new THREE.Vector2(2.28, 0.005),
    new THREE.Vector2(2.26, -0.06),
    new THREE.Vector2(0.001, -0.06),
  ]
  const geom = new THREE.LatheGeometry(profile, 88)
  geom.computeVertexNormals()
  return geom
}

function createFootGeometry(): THREE.LatheGeometry {
  const profile = [
    new THREE.Vector2(0.001, 0),
    new THREE.Vector2(0.115, 0),
    new THREE.Vector2(0.145, 0.018),
    new THREE.Vector2(0.152, 0.046),
    new THREE.Vector2(0.128, 0.072),
    new THREE.Vector2(0.105, 0.088),
    new THREE.Vector2(0.132, 0.106),
  ]
  const geom = new THREE.LatheGeometry(profile, 22)
  geom.computeVertexNormals()
  return geom
}

function createWindupKeyBow(): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape()
  shape.moveTo(-0.04, -0.075)
  shape.bezierCurveTo(0.08, -0.34, 0.45, -0.37, 0.49, -0.15)
  shape.bezierCurveTo(0.51, -0.035, 0.35, -0.01, 0.28, 0)
  shape.bezierCurveTo(0.35, 0.01, 0.51, 0.035, 0.49, 0.15)
  shape.bezierCurveTo(0.45, 0.37, 0.08, 0.34, -0.04, 0.075)
  shape.closePath()

  const lowerHole = new THREE.Path()
  lowerHole.absellipse(0.245, -0.155, 0.132, 0.082, 0, Math.PI * 2, true, -0.18)
  shape.holes.push(lowerHole)

  const upperHole = new THREE.Path()
  upperHole.absellipse(0.245, 0.155, 0.132, 0.082, 0, Math.PI * 2, true, 0.18)
  shape.holes.push(upperHole)

  const geom = new THREE.ExtrudeGeometry(shape, {
    depth: 0.042,
    bevelEnabled: true,
    bevelThickness: 0.018,
    bevelSize: 0.014,
    bevelSegments: 4,
    curveSegments: 24,
  })
  geom.translate(0, 0, -0.021)
  geom.computeVertexNormals()
  return geom
}

/**
 * Builds a slightly curved spruce trunk with organic fluted root flare seated inside the snow mound.
 */
function createOrganicTrunkGeometry(totalHeight: number): THREE.BufferGeometry {
  const radialSegs = 28
  const heightSegs = 22
  const positions = new Float32Array((radialSegs + 1) * (heightSegs + 1) * 3)
  const uvs = new Float32Array((radialSegs + 1) * (heightSegs + 1) * 2)
  const indices: number[] = []

  for (let j = 0; j <= heightSegs; j++) {
    const v = j / heightSegs
    const y = -0.06 + v * totalHeight
    const baseR = THREE.MathUtils.lerp(0.195, 0.028, Math.pow(v, 0.82))
    const flare = Math.pow(Math.max(0, 1 - v / 0.24), 2.35)
    const bendX = Math.sin(v * Math.PI * 1.15) * 0.028 * (1 - v)
    const bendZ = Math.cos(v * Math.PI * 0.9) * 0.014 * Math.sin(v * Math.PI)

    for (let i = 0; i <= radialSegs; i++) {
      const u = i / radialSegs
      const theta = u * Math.PI * 2
      const rootLobe =
        0.5 +
        0.5 * Math.sin(theta * 5 + 0.4 + Math.sin(theta * 2) * 0.45) * 0.72 +
        0.28 * Math.cos(theta * 3 - 0.9)
      const barkRipple =
        Math.sin(theta * 9 + v * 7) * 0.0045 +
        Math.cos(theta * 14 - v * 11) * 0.0025
      const r = baseR + flare * (0.065 + rootLobe * 0.105) + barkRipple

      const idx = j * (radialSegs + 1) + i
      positions[idx * 3] = bendX + Math.cos(theta) * r
      positions[idx * 3 + 1] = y
      positions[idx * 3 + 2] = bendZ + Math.sin(theta) * r
      uvs[idx * 2] = u
      uvs[idx * 2 + 1] = v * 2.4
    }
  }

  for (let j = 0; j < heightSegs; j++) {
    for (let i = 0; i < radialSegs; i++) {
      const a = j * (radialSegs + 1) + i
      const b = a + 1
      const c = a + (radialSegs + 1)
      const d = c + 1
      indices.push(a, c, b, b, c, d)
    }
  }

  const geom = new THREE.BufferGeometry()
  geom.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  geom.setAttribute('uv', new THREE.BufferAttribute(uvs, 2))
  geom.setIndex(indices)
  geom.computeVertexNormals()
  return geom
}

/**
 * Builds a subtly arched, V-cupped low-poly sprig card with upward-biased smooth normals
 * so overlapping instanced cards shade like plush continuous foliage volume.
 */
function createFrondCardGeometry(): THREE.BufferGeometry {
  const segX = 2
  const segZ = 3
  const positions: number[] = []
  const normals: number[] = []
  const uvs: number[] = []
  const indices: number[] = []
  const tmpN = new THREE.Vector3()

  for (let iz = 0; iz <= segZ; iz++) {
    const v = iz / segZ
    const z = v
    // Graceful downward drape through the middle with a subtle upward spruce tip flick.
    const archY = -Math.sin(v * Math.PI) * 0.095 + Math.pow(v, 2.8) * 0.07
    for (let ix = 0; ix <= segX; ix++) {
      const u = ix / segX
      const side = (u - 0.5) * 2
      const widthScale =
        0.74 + 0.26 * Math.sin(Math.min(1, v * 1.08 + 0.1) * Math.PI)
      const x = side * 0.52 * widthScale
      const cupY = -Math.abs(side) * 0.075 * (0.45 + 0.55 * v)
      positions.push(x, archY + cupY, z)
      uvs.push(u, v)

      tmpN.set(side * 0.36, 0.88, 0.34 * v + 0.14).normalize()
      normals.push(tmpN.x, tmpN.y, tmpN.z)
    }
  }

  for (let iz = 0; iz < segZ; iz++) {
    for (let ix = 0; ix < segX; ix++) {
      const a = iz * (segX + 1) + ix
      const b = a + 1
      const c = a + (segX + 1)
      const d = c + 1
      indices.push(a, c, b, b, c, d)
    }
  }

  const geom = new THREE.BufferGeometry()
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geom.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3))
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  geom.setIndex(indices)
  return geom
}

function createInnerCoreGeometry(): THREE.BufferGeometry {
  const radialSegs = 20
  const heightSegs = 14
  const positions = new Float32Array((radialSegs + 1) * (heightSegs + 1) * 3)
  const indices: number[] = []
  const startY = CANOPY_BOTTOM_Y - TRUNK_PIVOT_Y + 0.12
  const span = CANOPY_SPAN_Y - 0.34

  for (let j = 0; j <= heightSegs; j++) {
    const t = j / heightSegs
    const y = startY + t * span
    const worldY = y + TRUNK_PIVOT_Y
    const rBase = sampleCanopyRadiusAt(worldY, 0) * (0.48 * (1 - t * 0.25))
    for (let i = 0; i <= radialSegs; i++) {
      const theta = (i / radialSegs) * Math.PI * 2
      const jitter =
        1 +
        0.12 * Math.sin(theta * 5 + t * 8) +
        0.07 * Math.cos(theta * 7 - t * 11)
      const r = j === heightSegs ? 0.01 : Math.max(0.025, rBase * jitter)
      const idx = j * (radialSegs + 1) + i
      positions[idx * 3] = Math.cos(theta) * r
      positions[idx * 3 + 1] = y
      positions[idx * 3 + 2] = Math.sin(theta) * r
    }
  }

  for (let j = 0; j < heightSegs; j++) {
    for (let i = 0; i < radialSegs; i++) {
      const a = j * (radialSegs + 1) + i
      const b = a + 1
      const c = a + (radialSegs + 1)
      const d = c + 1
      indices.push(a, c, b, b, c, d)
    }
  }

  const geom = new THREE.BufferGeometry()
  geom.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  geom.setIndex(indices)
  geom.computeVertexNormals()
  return geom
}

function createTaperedLimb(
  curve: THREE.QuadraticBezierCurve3,
  rStart: number,
  rEnd: number
): THREE.BufferGeometry {
  const segs = 4
  const radSegs = 5
  const positions: number[] = []
  const indices: number[] = []
  const up = new THREE.Vector3(0, 1, 0)
  const pt = new THREE.Vector3()
  const tangent = new THREE.Vector3()
  const side = new THREE.Vector3()
  const normal = new THREE.Vector3()

  for (let i = 0; i <= segs; i++) {
    const t = i / segs
    curve.getPoint(t, pt)
    curve.getTangent(t, tangent).normalize()
    side.crossVectors(tangent, up)
    if (side.lengthSq() < 1e-4) side.set(1, 0, 0)
    else side.normalize()
    normal.crossVectors(side, tangent).normalize()
    const r = THREE.MathUtils.lerp(rStart, rEnd, t)
    for (let j = 0; j <= radSegs; j++) {
      const a = (j / radSegs) * Math.PI * 2
      const ca = Math.cos(a) * r
      const sa = Math.sin(a) * r
      positions.push(
        pt.x + side.x * ca + normal.x * sa,
        pt.y + side.y * ca + normal.y * sa,
        pt.z + side.z * ca + normal.z * sa
      )
    }
  }

  for (let i = 0; i < segs; i++) {
    for (let j = 0; j < radSegs; j++) {
      const a = i * (radSegs + 1) + j
      const b = a + 1
      const c = a + (radSegs + 1)
      const d = c + 1
      indices.push(a, c, b, b, c, d)
    }
  }

  const geom = new THREE.BufferGeometry()
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geom.setIndex(indices)
  geom.computeVertexNormals()
  return geom
}

/**
 * Generates a faceted, shoulder-beveled five-point brass star so crisp highlights travel across every ridge.
 */
function createBeveledStarGeometry(
  outerR: number,
  innerR: number,
  depth: number,
  bevelDepth: number
): THREE.BufferGeometry {
  const outer: Array<[number, number]> = []
  const shoulder: Array<[number, number]> = []
  for (let i = 0; i < 10; i++) {
    const angle = Math.PI / 2 + (i * Math.PI) / 5
    const r = i % 2 === 0 ? outerR : innerR
    const sr = i % 2 === 0 ? outerR * 0.87 : innerR * 0.88
    outer.push([Math.cos(angle) * r, Math.sin(angle) * r])
    shoulder.push([Math.cos(angle) * sr, Math.sin(angle) * sr])
  }

  const coords: number[] = []
  const pushTri = (
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number,
    cx: number,
    cy: number,
    cz: number
  ) => {
    coords.push(ax, ay, az, bx, by, bz, cx, cy, cz)
  }

  for (let i = 0; i < 10; i++) {
    const next = (i + 1) % 10
    const [ox0, oy0] = outer[i]!
    const [ox1, oy1] = outer[next]!
    const [sx0, sy0] = shoulder[i]!
    const [sx1, sy1] = shoulder[next]!

    // Front main ridge and angled bevel collar.
    pushTri(0, 0, depth, sx0, sy0, bevelDepth, sx1, sy1, bevelDepth)
    pushTri(sx0, sy0, bevelDepth, ox0, oy0, 0, ox1, oy1, 0)
    pushTri(sx0, sy0, bevelDepth, ox1, oy1, 0, sx1, sy1, bevelDepth)

    // Back mirrored ridge and bevel collar.
    pushTri(0, 0, -depth, sx1, sy1, -bevelDepth, sx0, sy0, -bevelDepth)
    pushTri(sx1, sy1, -bevelDepth, ox1, oy1, 0, ox0, oy0, 0)
    pushTri(sx1, sy1, -bevelDepth, ox0, oy0, 0, sx0, sy0, -bevelDepth)
  }

  const geom = new THREE.BufferGeometry()
  geom.setAttribute('position', new THREE.Float32BufferAttribute(coords, 3))
  geom.computeVertexNormals()
  return geom
}

function createRoundedBoxGeometry(
  width: number,
  height: number,
  depth: number,
  radius: number
): THREE.ExtrudeGeometry {
  const hw = width * 0.5 - radius
  const hh = depth * 0.5 - radius
  const shape = new THREE.Shape()
  shape.moveTo(-hw, -hh - radius)
  shape.lineTo(hw, -hh - radius)
  shape.quadraticCurveTo(hw + radius, -hh - radius, hw + radius, -hh)
  shape.lineTo(hw + radius, hh)
  shape.quadraticCurveTo(hw + radius, hh + radius, hw, hh + radius)
  shape.lineTo(-hw, hh + radius)
  shape.quadraticCurveTo(-hw - radius, hh + radius, -hw - radius, hh)
  shape.lineTo(-hw - radius, -hh)
  shape.quadraticCurveTo(-hw - radius, -hh - radius, -hw, -hh - radius)

  const innerH = Math.max(0.01, height - radius * 2)
  const geom = new THREE.ExtrudeGeometry(shape, {
    depth: innerH,
    bevelEnabled: true,
    bevelThickness: radius,
    bevelSize: radius,
    bevelSegments: 2,
    curveSegments: 4,
  })
  geom.rotateX(-Math.PI / 2)
  geom.translate(0, radius, 0)
  geom.computeVertexNormals()
  return geom
}

function buildGiftBox(
  options: {
    w: number
    h: number
    d: number
    wrapColor: string
    ribbonColor: string
  },
  track: <T extends { dispose: () => void }>(item: T) => T
): THREE.Group {
  const box = new THREE.Group()
  const wrapMat = track(
    new THREE.MeshStandardMaterial({
      color: options.wrapColor,
      roughness: 0.78,
      metalness: 0.02,
    })
  )
  const ribbonMat = track(
    new THREE.MeshStandardMaterial({
      color: options.ribbonColor,
      roughness: 0.34,
      metalness: 0.38,
    })
  )

  const body = new THREE.Mesh(
    track(
      createRoundedBoxGeometry(options.w, options.h * 0.82, options.d, 0.018)
    ),
    wrapMat
  )
  body.castShadow = true
  body.receiveShadow = true
  box.add(body)

  const lidH = options.h * 0.24
  const lid = new THREE.Mesh(
    track(
      createRoundedBoxGeometry(
        options.w + 0.026,
        lidH,
        options.d + 0.026,
        0.016
      )
    ),
    wrapMat
  )
  lid.position.y = options.h - lidH
  lid.castShadow = true
  lid.receiveShadow = true
  box.add(lid)

  const bandW = Math.min(options.w, options.d) * 0.17
  const bandX = new THREE.Mesh(
    track(new THREE.BoxGeometry(options.w + 0.032, options.h + 0.008, bandW)),
    ribbonMat
  )
  bandX.position.y = options.h * 0.5 + 0.002
  const bandZ = new THREE.Mesh(
    track(new THREE.BoxGeometry(bandW, options.h + 0.008, options.d + 0.032)),
    ribbonMat
  )
  bandZ.position.y = options.h * 0.5 + 0.002
  box.add(bandX, bandZ)

  const knot = new THREE.Mesh(
    track(new THREE.SphereGeometry(bandW * 0.52, 10, 8)),
    ribbonMat
  )
  knot.scale.set(1.1, 0.72, 1.1)
  knot.position.y = options.h + 0.018
  box.add(knot)

  const loopGeom = track(
    new THREE.TorusGeometry(bandW * 0.92, bandW * 0.24, 8, 16)
  )
  for (let i = 0; i < 4; i++) {
    const angle = (i * Math.PI) / 2 + Math.PI / 4
    const loop = new THREE.Mesh(loopGeom, ribbonMat)
    loop.position.set(
      Math.cos(angle) * bandW * 0.72,
      options.h + bandW * 0.54,
      Math.sin(angle) * bandW * 0.72
    )
    loop.rotation.y = -angle
    loop.rotation.x = 0.62
    loop.scale.set(1.18, 0.72, 0.85)
    box.add(loop)
  }

  return box
}

function createPineconeGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = []
  const layers = 5
  for (let l = 0; l < layers; l++) {
    const t = l / (layers - 1)
    const y = 0.02 + t * 0.115
    const ringR = Math.sin((0.18 + t * 0.76) * Math.PI) * 0.056
    const count = l === 0 || l === layers - 1 ? 5 : 7
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + l * 0.52
      const scale = new THREE.DodecahedronGeometry(0.026 * (1 - t * 0.34), 0)
      scale.scale(0.85, 0.58, 1.32)
      scale.rotateX(-0.52 + t * 0.32)
      scale.rotateY(-a + Math.PI / 2)
      scale.translate(Math.cos(a) * ringR * 0.62, y, Math.sin(a) * ringR * 0.62)
      parts.push(scale)
    }
  }
  const merged = mergeGeometries(parts, false)
  for (const part of parts) part.dispose()
  merged.computeVertexNormals()
  return merged
}

export interface BuiltMusicTree {
  root: THREE.Group
  /** Pivots around TRUNK_PIVOT_Y so tapping the trunk rocks tree and ornaments together. */
  treeRig: THREE.Group
  starGroup: THREE.Group
  brassMaterial: THREE.MeshStandardMaterial
  brassTextures: SurfaceDetailTextures
  branchTips: readonly THREE.Vector3[]
  setInnerWarmth: (level: number) => void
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
  glowTexture: THREE.Texture
  sampleSnowHeight: (x: number, z: number) => number
  branchInstances: number
  anisotropy: number
  alphaToCoverage: boolean
}): BuiltMusicTree {
  const disposables: Array<{ dispose: () => void }> = []
  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item)
    return item
  }

  const root = new THREE.Group()

  // Broad ambient contact shadow anchoring the walnut plinth onto the dark tabletop.
  const shadowTex = track(createContactShadowTexture(0.84, 1.75))
  const shadowPlane = new THREE.Mesh(
    track(new THREE.PlaneGeometry(7.6, 7.6)),
    track(
      new THREE.MeshBasicMaterial({
        map: shadowTex,
        transparent: true,
        depthWrite: false,
      })
    )
  )
  shadowPlane.rotation.x = -Math.PI / 2
  shadowPlane.position.y = PLATTER_BOTTOM_Y + 0.002
  root.add(shadowPlane)

  // Shared brushed antique-brass hardware material.
  const brassTextures = track(createBrushedBrassTextures(options.anisotropy))
  const brassMaterial = track(
    new THREE.MeshStandardMaterial({
      color: '#d8b463',
      roughnessMap: brassTextures.roughnessMap,
      normalMap: brassTextures.normalMap,
      normalScale: new THREE.Vector2(0.32, 0.32),
      metalness: 0.9,
      roughness: 1,
    })
  )

  // Four low-profile turned brass feet lifting the plinth slightly off the desk surface.
  const footGeom = track(createFootGeometry())
  for (let i = 0; i < 4; i++) {
    const angle = (i * Math.PI) / 2 + Math.PI / 4
    const foot = new THREE.Mesh(footGeom, brassMaterial)
    foot.position.set(
      Math.cos(angle) * 1.92,
      PLATTER_BOTTOM_Y,
      Math.sin(angle) * 1.92
    )
    foot.castShadow = true
    foot.receiveShadow = true
    root.add(foot)
  }

  // Oiled turned black-walnut plinth.
  const walnutTex = track(createWalnutWoodTextures(options.anisotropy))
  const walnutMat = track(
    new THREE.MeshStandardMaterial({
      map: walnutTex.map,
      normalMap: walnutTex.normalMap,
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughnessMap: walnutTex.roughnessMap,
      roughness: 1,
      metalness: 0.04,
      envMapIntensity: 1.05,
    })
  )
  const platterMesh = new THREE.Mesh(
    track(createWalnutPlatterGeometry()),
    walnutMat
  )
  platterMesh.rotation.y = Math.PI
  platterMesh.castShadow = true
  platterMesh.receiveShadow = true
  root.add(platterMesh)

  // Beveled upper lip ring and twin hairline waist moldings.
  const upperRim = new THREE.Mesh(
    track(new THREE.TorusGeometry(2.365, 0.025, 16, 96)),
    brassMaterial
  )
  upperRim.rotation.x = Math.PI / 2
  upperRim.position.y = 0.036
  root.add(upperRim)

  const waistUpper = new THREE.Mesh(
    track(new THREE.TorusGeometry(2.462, 0.009, 10, 96)),
    brassMaterial
  )
  waistUpper.rotation.x = Math.PI / 2
  waistUpper.position.y = -0.185
  root.add(waistUpper)

  const waistLower = new THREE.Mesh(
    track(new THREE.TorusGeometry(2.518, 0.011, 10, 96)),
    brassMaterial
  )
  waistLower.rotation.x = Math.PI / 2
  waistLower.position.y = -0.24
  root.add(waistLower)

  // Front inlaid brass lozenge marking the melody-playing face during 360° orbit inspection.
  const escutcheon = new THREE.Mesh(
    track(new THREE.OctahedronGeometry(0.058, 0)),
    brassMaterial
  )
  escutcheon.scale.set(1.45, 0.68, 0.24)
  escutcheon.position.set(0, -0.24, 2.522)
  root.add(escutcheon)

  // Side clockwork wind-up key with stepped collar bushing and beveled bow.
  const keyAnchor = new THREE.Group()
  keyAnchor.position.set(2.48, -0.24, 0.18)
  keyAnchor.rotation.y = -0.09
  root.add(keyAnchor)

  const bushing = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.118, 0.145, 0.068, 24)),
    brassMaterial
  )
  bushing.rotation.z = Math.PI / 2
  bushing.position.x = 0.012
  keyAnchor.add(bushing)

  const keySpinner = new THREE.Group()
  keySpinner.position.x = 0.036
  keySpinner.rotation.x = 0.34
  keyAnchor.add(keySpinner)

  const keyShaft = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.044, 0.054, 0.28, 20)),
    brassMaterial
  )
  keyShaft.rotation.z = Math.PI / 2
  keyShaft.position.x = 0.14
  keyShaft.castShadow = true
  keySpinner.add(keyShaft)

  const shaftCollar = new THREE.Mesh(
    track(new THREE.TorusGeometry(0.056, 0.012, 10, 20)),
    brassMaterial
  )
  shaftCollar.rotation.y = Math.PI / 2
  shaftCollar.position.x = 0.23
  keySpinner.add(shaftCollar)

  const keyBow = new THREE.Mesh(track(createWindupKeyBow()), brassMaterial)
  keyBow.position.x = 0.275
  keyBow.castShadow = true
  keySpinner.add(keyBow)

  // Soft trunk snow-nest grounding shadow.
  const rootShadowTex = track(createContactShadowTexture(0.56, 2.1))
  const rootShadow = new THREE.Mesh(
    track(new THREE.PlaneGeometry(1.18, 1.18)),
    track(
      new THREE.MeshBasicMaterial({
        map: rootShadowTex,
        transparent: true,
        depthWrite: false,
      })
    )
  )
  rootShadow.rotation.x = -Math.PI / 2
  rootShadow.position.y = options.sampleSnowHeight(0, 0) + 0.008
  root.add(rootShadow)

  // Resting miniature gift boxes and pinecones framing the spruce without obstructing snowman or plow lane.
  const propShadowTex = track(createContactShadowTexture(0.52, 2.15))
  const propShadowMat = track(
    new THREE.MeshBasicMaterial({
      map: propShadowTex,
      transparent: true,
      depthWrite: false,
    })
  )
  const giftSpecs = [
    {
      x: -0.94,
      z: 0.72,
      rotY: 0.42,
      w: 0.42,
      h: 0.31,
      d: 0.38,
      wrapColor: '#86282b',
      ribbonColor: '#deb96e',
    },
    {
      x: -0.52,
      z: 1.0,
      rotY: -0.26,
      w: 0.28,
      h: 0.22,
      d: 0.26,
      wrapColor: '#a6845c',
      ribbonColor: '#963032',
    },
    {
      x: -0.66,
      z: -0.88,
      rotY: 0.74,
      w: 0.44,
      h: 0.34,
      d: 0.36,
      wrapColor: '#254e3e',
      ribbonColor: '#dec486',
    },
    {
      x: 0.7,
      z: -0.82,
      rotY: -0.54,
      w: 0.36,
      h: 0.27,
      d: 0.34,
      wrapColor: '#782e39',
      ribbonColor: '#dcbe81',
    },
  ]
  for (const spec of giftSpecs) {
    const gy = options.sampleSnowHeight(spec.x, spec.z)
    const gift = buildGiftBox(spec, track)
    gift.position.set(spec.x, gy - 0.018, spec.z)
    gift.rotation.y = spec.rotY
    root.add(gift)

    const sSize = Math.max(spec.w, spec.d) * 1.65
    const pad = new THREE.Mesh(
      track(new THREE.PlaneGeometry(sSize, sSize)),
      propShadowMat
    )
    pad.rotation.x = -Math.PI / 2
    pad.position.set(spec.x, gy + 0.006, spec.z)
    root.add(pad)
  }

  const coneGeom = track(createPineconeGeometry())
  const coneMat = track(
    new THREE.MeshStandardMaterial({
      color: '#543520',
      roughness: 0.88,
      metalness: 0.02,
    })
  )
  const coneCoords: Array<[number, number, number, number, number]> = [
    [-0.36, 0.62, 1.05, 0.95, 0.28],
    [0.44, 0.68, 0.92, -0.5, 1.12],
    [-1.12, -0.14, 1.12, 1.24, 2.05],
    [0.12, -0.96, 0.98, 1.05, 0.8],
    [1.06, -0.22, 0.88, 1.15, 2.6],
  ]
  for (const [cx, cz, scale, tiltX, rotY] of coneCoords) {
    const cy = options.sampleSnowHeight(cx, cz)
    const cone = new THREE.Mesh(coneGeom, coneMat)
    cone.position.set(cx, cy + 0.01, cz)
    cone.scale.setScalar(scale)
    cone.rotation.set(tiltX, rotY, 0.22)
    cone.castShadow = true
    cone.receiveShadow = true
    root.add(cone)
  }

  // Pivoted rig holding trunk, limbs, flocked spruce needles, star topper, and ornaments.
  const treeRig = new THREE.Group()
  treeRig.position.y = TRUNK_PIVOT_Y
  root.add(treeRig)

  const barkTex = track(createBarkTextures(options.anisotropy))
  const barkMat = track(
    new THREE.MeshStandardMaterial({
      map: barkTex.map,
      normalMap: barkTex.normalMap,
      normalScale: new THREE.Vector2(0.95, 0.95),
      roughnessMap: barkTex.roughnessMap,
      roughness: 1,
      metalness: 0.01,
    })
  )
  const trunkHeight = CANOPY_TOP_Y - TRUNK_PIVOT_Y + 0.06
  const trunkMesh = new THREE.Mesh(
    track(createOrganicTrunkGeometry(trunkHeight)),
    barkMat
  )
  trunkMesh.castShadow = true
  trunkMesh.receiveShadow = true
  treeRig.add(trunkMesh)

  // Deep matte inner shadow core lending natural canopy opacity from steep angles.
  const coreMesh = new THREE.Mesh(
    track(createInnerCoreGeometry()),
    track(
      new THREE.MeshStandardMaterial({
        color: '#081611',
        roughness: 0.98,
        metalness: 0,
      })
    )
  )
  coreMesh.castShadow = true
  treeRig.add(coreMesh)

  // Build radial drooping Norway-spruce limbs merged into one draw call and populate sprig instances.
  const rand = createRng(771225)
  const goldenAngle = 2.39996323
  const limbGeoms: THREE.BufferGeometry[] = []
  const branchTips: THREE.Vector3[] = []

  interface Placement {
    pos: THREE.Vector3
    quat: THREE.Quaternion
    scale: THREE.Vector3
    color: THREE.Color
    snow: number
  }
  const placements: Placement[] = []

  const tiers = 13
  const baseTarget = Math.max(600, options.branchInstances)
  const upVec = new THREE.Vector3(0, 1, 0)
  const lookMat = new THREE.Matrix4()
  const localQuat = new THREE.Quaternion()
  const baseQuat = new THREE.Quaternion()
  const localEuler = new THREE.Euler()
  const pTmp = new THREE.Vector3()
  const tTmp = new THREE.Vector3()
  const targetTmp = new THREE.Vector3()

  interface LimbRecord {
    curve: THREE.QuadraticBezierCurve3
    tierT: number
    length: number
    angle: number
  }
  const limbs: LimbRecord[] = []

  for (let tier = 0; tier < tiers; tier++) {
    const tierT = tier / (tiers - 1) // 0 bottom skirt -> 1 crown leader collar
    const worldY = THREE.MathUtils.lerp(
      CANOPY_BOTTOM_Y + 0.08,
      CANOPY_TOP_Y - 0.14,
      Math.pow(tierT, 0.96)
    )
    const count = Math.max(4, Math.round(THREE.MathUtils.lerp(13, 4.4, tierT)))
    const tierRadius = sampleCanopyRadiusAt(worldY, 0)

    for (let b = 0; b < count; b++) {
      const angle =
        tier * goldenAngle +
        (b / count) * Math.PI * 2 +
        (rand() - 0.5) * (0.28 / Math.sqrt(count / 4))
      const yJitter = (rand() - 0.5) * 0.11 * (1 - tierT * 0.55)
      const startY = worldY + yJitter - TRUNK_PIVOT_Y
      const length = tierRadius * (0.86 + rand() * 0.22)
      const droop =
        THREE.MathUtils.lerp(0.18, -0.05, tierT) * (0.82 + rand() * 0.32)
      const tipLift = THREE.MathUtils.lerp(0.13, 0.16, tierT)
      const dirX = Math.cos(angle)
      const dirZ = Math.sin(angle)
      const perpX = -dirZ
      const perpZ = dirX
      const curveSide = (rand() - 0.5) * 0.12 * length

      const p0 = new THREE.Vector3(dirX * 0.06, startY + 0.05, dirZ * 0.06)
      const p1 = new THREE.Vector3(
        dirX * length * 0.56 + perpX * curveSide,
        startY - droop,
        dirZ * length * 0.56 + perpZ * curveSide
      )
      const p2 = new THREE.Vector3(
        dirX * length,
        startY - droop * 0.62 + tipLift,
        dirZ * length
      )
      const curve = new THREE.QuadraticBezierCurve3(p0, p1, p2)
      limbs.push({ curve, tierT, length, angle })
      branchTips.push(p2.clone())

      if (length > 0.22) {
        const rStart = THREE.MathUtils.lerp(0.036, 0.011, tierT)
        limbGeoms.push(createTaperedLimb(curve, rStart, rStart * 0.26))
      }
    }
  }

  const mergedLimbs = mergeGeometries(limbGeoms, false)
  for (const g of limbGeoms) g.dispose()
  const limbMat = track(
    new THREE.MeshStandardMaterial({
      color: '#3c2718',
      roughness: 0.94,
      metalness: 0,
    })
  )
  const limbMesh = new THREE.Mesh(track(mergedLimbs), limbMat)
  limbMesh.castShadow = true
  treeRig.add(limbMesh)

  const totalWeight = limbs.reduce(
    (sum, limb) => sum + Math.pow(limb.length, 1.15) + 0.18,
    0
  )
  const crownBudget = Math.round(baseTarget * 0.045)
  const limbBudget = baseTarget - crownBudget

  // Light neutral tints preserve the rich needle pigmentation already baked into spruceTex.map.
  const deepSpruce = new THREE.Color('#5c786a')
  const midSpruce = new THREE.Color('#97c4ac')
  const blueSpruce = new THREE.Color('#92c3bc')
  const tipSpruce = new THREE.Color('#c2e2cf')

  const pushFrond = (
    pos: THREE.Vector3,
    dir: THREE.Vector3,
    yawOff: number,
    pitchOff: number,
    rollOff: number,
    width: number,
    length: number,
    radialRatio: number,
    tierT: number,
    upBias: number
  ) => {
    targetTmp.copy(pos).add(dir)
    lookMat.lookAt(targetTmp, pos, upVec)
    baseQuat.setFromRotationMatrix(lookMat)
    localEuler.set(pitchOff, yawOff, rollOff, 'YXZ')
    localQuat.setFromEuler(localEuler)
    const quat = baseQuat.clone().multiply(localQuat)

    const col = deepSpruce.clone()
    const huePick = rand()
    const outerTint =
      huePick < 0.45 ? midSpruce : huePick < 0.8 ? blueSpruce : tipSpruce
    const ao = THREE.MathUtils.clamp(
      0.48 + radialRatio * 0.68 + tierT * 0.16,
      0.42,
      1.22
    )
    col.lerp(
      outerTint,
      THREE.MathUtils.clamp(radialRatio * 0.85 + rand() * 0.25, 0, 1)
    )
    col.multiplyScalar(ao * (0.88 + rand() * 0.22))

    const snowPatch =
      0.5 +
      0.5 *
        Math.sin(pos.x * 2.7 + pos.z * 2.1 + pos.y * 1.9) *
        Math.cos(pos.z * 3.1 - pos.y * 2.4)
    const snow = THREE.MathUtils.clamp(
      (0.18 + radialRatio * 0.72) *
        (0.58 + tierT * 0.48) *
        upBias *
        (0.66 + snowPatch * 0.56) *
        (0.76 + rand() * 0.44),
      0,
      1
    )

    placements.push({
      pos: pos.clone(),
      quat,
      scale: new THREE.Vector3(width, (width + length) * 0.5, length),
      color: col,
      snow,
    })
  }

  for (const limb of limbs) {
    const share = (Math.pow(limb.length, 1.15) + 0.18) / totalWeight
    const count = Math.max(5, Math.round(share * limbBudget))
    const baseScale = THREE.MathUtils.lerp(
      0.68,
      0.3,
      Math.pow(limb.tierT, 0.86)
    )

    for (let i = 0; i < count; i++) {
      const frac = i / Math.max(1, count - 1)
      const s = THREE.MathUtils.lerp(0.16, 0.99, Math.pow(frac, 0.92))
      limb.curve.getPoint(s, pTmp)
      limb.curve.getTangent(s, tTmp).normalize()

      const isTerminal = i === count - 1
      const side = i % 3 === 0 ? 0 : i % 2 === 0 ? 1 : -1
      const taper = THREE.MathUtils.lerp(1.06, 0.66, s) * (0.84 + rand() * 0.34)
      const yawOff = isTerminal
        ? (rand() - 0.5) * 0.18
        : side === 0
          ? (rand() - 0.5) * 0.38
          : side * THREE.MathUtils.lerp(0.92, 0.46, s) + (rand() - 0.5) * 0.24
      const pitchOff = isTerminal
        ? 0.22 + (rand() - 0.5) * 0.14
        : side === 0
          ? 0.26 + rand() * 0.24
          : THREE.MathUtils.lerp(-0.18, 0.18, s) + (rand() - 0.5) * 0.3
      const rollOff =
        side === 0
          ? (rand() - 0.5) * 0.34
          : -side * (0.28 + rand() * 0.32) + (rand() - 0.5) * 0.2

      pTmp.y += (rand() - 0.46) * 0.065 * baseScale
      const w = baseScale * taper * (isTerminal ? 0.82 : 0.96)
      const l = baseScale * taper * (isTerminal ? 0.88 : 1.05)
      const upBias = side === 0 || isTerminal ? 1.16 : 0.88

      pushFrond(
        pTmp,
        tTmp,
        yawOff,
        pitchOff,
        rollOff,
        w,
        l,
        s,
        limb.tierT,
        upBias
      )
    }
  }

  // Tight upturned apical leader shoots hugging the brass star ferrule cleanly.
  for (let i = 0; i < crownBudget; i++) {
    const u = i / Math.max(1, crownBudget - 1)
    const angle = i * goldenAngle + (rand() - 0.5) * 0.2
    const y =
      THREE.MathUtils.lerp(CANOPY_TOP_Y - 0.42, CANOPY_TOP_Y - 0.03, u) -
      TRUNK_PIVOT_Y
    const r = THREE.MathUtils.lerp(0.11, 0.018, u)
    pTmp.set(Math.cos(angle) * r, y, Math.sin(angle) * r)
    tTmp.set(Math.cos(angle) * 0.48, 0.88, Math.sin(angle) * 0.48).normalize()
    const sc = THREE.MathUtils.lerp(0.32, 0.16, u) * (0.85 + rand() * 0.3)
    pushFrond(
      pTmp,
      tTmp,
      (rand() - 0.5) * 0.24,
      0.08 + u * 0.24,
      (rand() - 0.5) * 0.32,
      sc,
      sc * 1.15,
      0.86,
      1,
      1.18
    )
  }

  const spruceTex = track(createSpruceBranchTextures(options.anisotropy))
  const frondGeom = track(createFrondCardGeometry())
  const snowLevels = new Float32Array(placements.length)
  frondGeom.setAttribute(
    'aSnowLevel',
    new THREE.InstancedBufferAttribute(snowLevels, 1)
  )

  const foliageUniforms = {
    uSnowMap: { value: spruceTex.snowMap },
    uInnerWarmth: { value: 0.42 },
  }

  const foliageMat = track(
    new THREE.MeshStandardMaterial({
      map: spruceTex.map,
      alphaMap: spruceTex.alphaMap,
      normalMap: spruceTex.normalMap,
      normalScale: new THREE.Vector2(0.75, 0.75),
      alphaTest: 0.42,
      alphaToCoverage: options.alphaToCoverage,
      side: THREE.DoubleSide,
      roughness: 0.76,
      metalness: 0.0,
      envMapIntensity: 0.72,
    })
  )

  foliageMat.onBeforeCompile = shader => {
    shader.uniforms.uSnowMap = foliageUniforms.uSnowMap
    shader.uniforms.uInnerWarmth = foliageUniforms.uInnerWarmth
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        attribute float aSnowLevel;
        varying float vSnowLevel;
        varying vec2 vFrondUv;
        varying vec3 vTreeLocalPos;
        varying vec3 vFoliageWorldNormal;
        `
      )
      .replace(
        '#include <worldpos_vertex>',
        /* glsl */ `
        #include <worldpos_vertex>
        vSnowLevel = aSnowLevel;
        vFrondUv = uv;
        vec4 instLocal = vec4(transformed, 1.0);
        vec3 instNorm = objectNormal;
        #ifdef USE_INSTANCING
          instLocal = instanceMatrix * instLocal;
          instNorm = mat3(instanceMatrix) * instNorm;
        #endif
        vTreeLocalPos = instLocal.xyz;
        vFoliageWorldNormal = normalize(mat3(modelMatrix) * instNorm);
        `
      )

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        uniform sampler2D uSnowMap;
        uniform float uInnerWarmth;
        varying float vSnowLevel;
        varying vec2 vFrondUv;
        varying vec3 vTreeLocalPos;
        varying vec3 vFoliageWorldNormal;
        `
      )
      .replace(
        '#include <color_fragment>',
        /* glsl */ `
        #include <color_fragment>
        float snowTex = texture2D(uSnowMap, vFrondUv).r;
        float upFacing = gl_FrontFacing
          ? smoothstep(-0.08, 0.68, vFoliageWorldNormal.y)
          : 0.0;
        float tipEase = smoothstep(0.16, 0.88, vFrondUv.y);
        float snowAmount = smoothstep(
          0.26,
          0.66,
          snowTex * vSnowLevel * (0.48 + tipEase * 0.74) * upFacing
        );
        vec3 snowAlbedo = mix(vec3(0.74, 0.83, 0.92), vec3(0.93, 0.96, 0.99), upFacing);
        diffuseColor.rgb = mix(diffuseColor.rgb, snowAlbedo, snowAmount * 0.86);
        `
      )
      .replace(
        '#include <roughnessmap_fragment>',
        /* glsl */ `
        #include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, 0.9, snowAmount * 0.82);
        `
      )
      .replace(
        '#include <emissivemap_fragment>',
        /* glsl */ `
        #include <emissivemap_fragment>
        float normH = clamp((vTreeLocalPos.y - 0.95) / 3.4, 0.0, 1.0);
        float radial = length(vTreeLocalPos.xz);
        float envR = max(0.18, 1.54 * pow(1.0 - normH, 0.86));
        float innerMask = exp(-pow(radial / (envR * 0.68), 2.0));
        float warmWave = 0.72 + 0.28 * sin(vTreeLocalPos.y * 5.2 + atan(vTreeLocalPos.z, vTreeLocalPos.x) * 3.0);
        vec3 innerGlow = mix(vec3(0.18, 0.15, 0.06), vec3(0.50, 0.30, 0.10), innerMask);
        totalEmissiveRadiance += innerGlow * innerMask * warmWave * (1.0 - snowAmount * 0.7) * uInnerWarmth * 0.56;
        `
      )
  }

  const foliageDepthMat = track(
    new THREE.MeshDepthMaterial({
      depthPacking: THREE.RGBADepthPacking,
      alphaMap: spruceTex.alphaMap,
      alphaTest: 0.46,
    })
  )

  const foliageMesh = new THREE.InstancedMesh(
    frondGeom,
    foliageMat,
    placements.length
  )
  foliageMesh.customDepthMaterial = foliageDepthMat
  foliageMesh.castShadow = true
  foliageMesh.receiveShadow = true

  const instMatrix = new THREE.Matrix4()
  for (let i = 0; i < placements.length; i++) {
    const p = placements[i]!
    instMatrix.compose(p.pos, p.quat, p.scale)
    foliageMesh.setMatrixAt(i, instMatrix)
    foliageMesh.setColorAt(i, p.color)
    snowLevels[i] = p.snow
  }
  foliageMesh.instanceMatrix.needsUpdate = true
  if (foliageMesh.instanceColor) foliageMesh.instanceColor.needsUpdate = true
  treeRig.add(foliageMesh)

  // Turned brass finial collar crowning the apex.
  const ferruleProfile = [
    new THREE.Vector2(0.032, -0.06),
    new THREE.Vector2(0.092, -0.02),
    new THREE.Vector2(0.084, 0.025),
    new THREE.Vector2(0.052, 0.068),
    new THREE.Vector2(0.044, 0.135),
    new THREE.Vector2(0.072, 0.168),
    new THREE.Vector2(0.036, 0.21),
  ]
  const ferrule = new THREE.Mesh(
    track(new THREE.LatheGeometry(ferruleProfile, 28)),
    brassMaterial
  )
  ferrule.position.y = CANOPY_TOP_Y - 0.03 - TRUNK_PIVOT_Y
  treeRig.add(ferrule)

  // Layered shoulder-beveled brass topper star with warm filament jewel core.
  const starGroup = new THREE.Group()
  starGroup.position.y = STAR_CENTER_Y - TRUNK_PIVOT_Y
  treeRig.add(starGroup)

  const starMat = track(
    new THREE.MeshStandardMaterial({
      color: '#e5c16a',
      emissive: new THREE.Color('#f7be52'),
      emissiveIntensity: 0.14,
      roughnessMap: brassTextures.roughnessMap,
      normalMap: brassTextures.normalMap,
      normalScale: new THREE.Vector2(0.24, 0.24),
      metalness: 0.92,
      roughness: 0.85,
    })
  )
  const starAssembly = new THREE.Group()
  starGroup.add(starAssembly)

  const primaryStar = new THREE.Mesh(
    track(createBeveledStarGeometry(0.355, 0.142, 0.12, 0.042)),
    starMat
  )
  primaryStar.castShadow = true
  starAssembly.add(primaryStar)

  const secondaryStar = new THREE.Mesh(
    track(createBeveledStarGeometry(0.225, 0.074, 0.07, 0.025)),
    brassMaterial
  )
  secondaryStar.rotation.z = Math.PI / 5
  starAssembly.add(secondaryStar)

  const jewelMat = track(
    new THREE.MeshStandardMaterial({
      color: '#fff2cc',
      emissive: new THREE.Color('#ffda82'),
      emissiveIntensity: 0.95,
      roughness: 0.18,
      metalness: 0.05,
      toneMapped: false,
    })
  )
  const jewelGeom = track(new THREE.OctahedronGeometry(0.068, 1))
  const jewelFront = new THREE.Mesh(jewelGeom, jewelMat)
  jewelFront.position.z = 0.095
  jewelFront.scale.set(1, 1, 0.55)
  const jewelBack = new THREE.Mesh(jewelGeom, jewelMat)
  jewelBack.position.z = -0.095
  jewelBack.scale.set(1, 1, 0.55)
  starAssembly.add(jewelFront, jewelBack)

  const starGlowMat = track(
    new THREE.SpriteMaterial({
      map: options.glowTexture,
      color: '#ffdf92',
      transparent: true,
      opacity: 0.14,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  )
  const starGlow = new THREE.Sprite(starGlowMat)
  starGlow.scale.setScalar(1.2)
  starGroup.add(starGlow)

  let sparkBoost = 0
  let noteBoost = 0
  let glowSmoothed = 0.16
  let keyVelocity = 0
  let trunkAngle = 0
  let trunkVel = 0

  return {
    root,
    treeRig,
    starGroup,
    brassMaterial,
    brassTextures,
    branchTips,
    setInnerWarmth(level) {
      foliageUniforms.uInnerWarmth.value =
        0.42 + THREE.MathUtils.clamp(level, 0, 1.5) * 0.45
    },
    triggerStarSpark() {
      sparkBoost = 1.15
      noteBoost = Math.max(noteBoost, 0.85)
      keyVelocity = Math.max(keyVelocity, 1.35)
    },
    triggerNoteStarBoost() {
      noteBoost = 0.62
    },
    triggerTrunkNudge() {
      const dir = trunkAngle >= 0 ? -1 : 1
      trunkVel += dir * 0.4
    },
    update(dt, elapsed, starState, reducedMotion) {
      const stiffness = 132
      const damping = 11.2
      trunkVel += (-stiffness * trunkAngle - damping * trunkVel) * dt
      trunkAngle += trunkVel * dt
      treeRig.rotation.z = reducedMotion ? 0 : trunkAngle

      const targetKeyVel = starState === 'playing' && !reducedMotion ? 1.05 : 0
      keyVelocity = THREE.MathUtils.lerp(
        keyVelocity,
        targetKeyVel,
        1 - Math.exp(-dt * 4.5)
      )
      keySpinner.rotation.x += keyVelocity * dt

      noteBoost *= Math.exp(-dt * 4.8)
      sparkBoost *= Math.exp(-dt * 3.1)
      let targetGlow = 0.16
      if (starState === 'ready') targetGlow = 0.46
      else if (starState === 'inviting') {
        const wave = reducedMotion ? 0.65 : 0.5 + 0.5 * Math.sin(elapsed * 2.1)
        targetGlow = 0.58 + wave * 0.42
      } else if (starState === 'playing') {
        targetGlow = 0.96
      }
      glowSmoothed = THREE.MathUtils.lerp(
        glowSmoothed,
        targetGlow,
        1 - Math.exp(-dt * 5.2)
      )
      const totalEnergy = glowSmoothed + noteBoost * 0.52 + sparkBoost * 0.68

      starMat.emissiveIntensity = 0.14 + totalEnergy * 0.88
      jewelMat.emissiveIntensity = 0.78 + totalEnergy * 1.95
      starGlowMat.opacity = Math.min(0.76, 0.22 + totalEnergy * 0.42)
      starGlow.scale.setScalar(1.18 + totalEnergy * 0.72)

      const targetYaw =
        starState === 'playing' && !reducedMotion
          ? Math.sin(elapsed * 1.45) * 0.26
          : starState === 'inviting' && !reducedMotion
            ? Math.sin(elapsed * 0.9) * 0.14
            : 0
      starAssembly.rotation.y = THREE.MathUtils.lerp(
        starAssembly.rotation.y,
        targetYaw,
        1 - Math.exp(-dt * 4.2)
      )
      starAssembly.scale.setScalar(
        reducedMotion ? 1 : 1 + noteBoost * 0.06 + sparkBoost * 0.08
      )

      const rocking =
        !reducedMotion &&
        (Math.abs(trunkAngle) > 0.0004 || Math.abs(trunkVel) > 0.002)
      const starSpinning =
        !reducedMotion &&
        (starState === 'playing' ||
          starState === 'inviting' ||
          Math.abs(starAssembly.rotation.y - targetYaw) > 0.002)
      const keySpinning = Math.abs(keyVelocity) > 0.002
      const glowing =
        Math.abs(glowSmoothed - targetGlow) > 0.002 ||
        noteBoost > 0.002 ||
        sparkBoost > 0.002
      return {
        active: rocking || starSpinning || keySpinning || glowing,
        shadowDirty: rocking || keySpinning,
      }
    },
    dispose() {
      for (const item of disposables) {
        item.dispose()
      }
    },
  }
}
