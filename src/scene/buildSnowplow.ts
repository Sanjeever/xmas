import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { PLOW_ORBIT_RADIUS, sampleSnowHeight } from './buildSnow.ts'
import {
  createContactShadowTexture,
  createPlowTrackTexture,
  type SurfaceDetailTextures,
} from './textures.ts'

const START_ANGLE = Math.PI * 0.96
const DROP_ANGLE = Math.PI * 0.18
const END_ANGLE = Math.PI * -0.02
const PASS_DURATION = 7.8
const TRACK_SEGMENTS = 80
const TRUCK_SCALE = 1.34
const WHEEL_HALF_SPAN = 0.098
const WHEEL_RADIUS = 0.056

export interface BuiltSnowplow {
  root: THREE.Group
  update: (
    dt: number,
    started: boolean,
    paused: boolean,
    reducedMotion: boolean
  ) => { active: boolean; shadowDirty: boolean }
  dispose: () => void
}

function createTrackArcGeometry(
  radius: number,
  halfWidth: number
): THREE.BufferGeometry {
  const positions = new Float32Array((TRACK_SEGMENTS + 1) * 2 * 3)
  const uvs = new Float32Array((TRACK_SEGMENTS + 1) * 2 * 2)
  const indices: number[] = []

  for (let i = 0; i <= TRACK_SEGMENTS; i++) {
    const t = i / TRACK_SEGMENTS
    const angle = THREE.MathUtils.lerp(START_ANGLE, END_ANGLE, t)
    const cosA = Math.cos(angle)
    const sinA = Math.sin(angle)

    const rIn = radius - halfWidth
    const rOut = radius + halfWidth
    const xIn = cosA * rIn
    const zIn = sinA * rIn
    const xOut = cosA * rOut
    const zOut = sinA * rOut

    const base = i * 2
    positions[base * 3] = xIn
    positions[base * 3 + 1] = sampleSnowHeight(xIn, zIn) + 0.008
    positions[base * 3 + 2] = zIn
    positions[(base + 1) * 3] = xOut
    positions[(base + 1) * 3 + 1] = sampleSnowHeight(xOut, zOut) + 0.008
    positions[(base + 1) * 3 + 2] = zOut
    uvs[base * 2] = 0
    uvs[base * 2 + 1] = t
    uvs[(base + 1) * 2] = 1
    uvs[(base + 1) * 2 + 1] = t
  }

  for (let i = 0; i < TRACK_SEGMENTS; i++) {
    const a = i * 2
    const b = a + 1
    const c = a + 2
    const d = a + 3
    indices.push(a, b, c, b, d, c)
  }

  const geom = new THREE.BufferGeometry()
  geom.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  geom.setAttribute('uv', new THREE.BufferAttribute(uvs, 2))
  geom.setIndex(indices)
  geom.setDrawRange(0, 0)
  geom.computeVertexNormals()
  return geom
}

/**
 * Vintage rounded 1950s truck lower cowl, sloped hood, and nose profile extruded with soft bevels.
 */
function createCabLowerGeometry(): THREE.ExtrudeGeometry {
  const s = new THREE.Shape()
  s.moveTo(-0.055, 0.082)
  s.lineTo(0.172, 0.082)
  s.quadraticCurveTo(0.194, 0.084, 0.194, 0.118)
  s.lineTo(0.188, 0.158)
  s.quadraticCurveTo(0.184, 0.18, 0.154, 0.184)
  s.lineTo(0.088, 0.19)
  s.quadraticCurveTo(0.068, 0.192, 0.062, 0.196)
  s.lineTo(-0.055, 0.196)
  s.closePath()
  const geom = new THREE.ExtrudeGeometry(s, {
    depth: 0.172,
    bevelEnabled: true,
    bevelThickness: 0.014,
    bevelSize: 0.01,
    bevelSegments: 3,
    curveSegments: 10,
  })
  geom.translate(0, 0, -0.086)
  geom.computeVertexNormals()
  return geom
}

function createCabRoofGeometry(): THREE.ExtrudeGeometry {
  const s = new THREE.Shape()
  s.moveTo(-0.06, 0.258)
  s.lineTo(0.055, 0.258)
  s.quadraticCurveTo(0.064, 0.278, 0.036, 0.284)
  s.lineTo(-0.038, 0.284)
  s.quadraticCurveTo(-0.066, 0.278, -0.06, 0.258)
  s.closePath()
  const geom = new THREE.ExtrudeGeometry(s, {
    depth: 0.162,
    bevelEnabled: true,
    bevelThickness: 0.012,
    bevelSize: 0.008,
    bevelSegments: 3,
    curveSegments: 8,
  })
  geom.translate(0, 0, -0.081)
  geom.computeVertexNormals()
  return geom
}

function createFenderArchGeometry(): THREE.ExtrudeGeometry {
  const outer = new THREE.Shape()
  outer.absarc(0, 0, 0.074, 0, Math.PI, false)
  outer.lineTo(-0.058, 0)
  outer.absarc(0, 0, 0.058, Math.PI, 0, true)
  outer.closePath()
  const geom = new THREE.ExtrudeGeometry(outer, {
    depth: 0.044,
    bevelEnabled: true,
    bevelThickness: 0.005,
    bevelSize: 0.004,
    bevelSegments: 2,
    curveSegments: 14,
  })
  geom.translate(0, 0, -0.022)
  geom.computeVertexNormals()
  return geom
}

function createCurvedBladeGeometry(): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape()
  shape.moveTo(0, 0)
  shape.quadraticCurveTo(0.064, 0.052, 0.028, 0.128)
  shape.lineTo(0.044, 0.133)
  shape.quadraticCurveTo(0.084, 0.048, 0.018, -0.008)
  shape.closePath()

  const geom = new THREE.ExtrudeGeometry(shape, {
    depth: 0.285,
    bevelEnabled: true,
    bevelThickness: 0.005,
    bevelSize: 0.004,
    bevelSegments: 2,
    curveSegments: 12,
  })
  geom.translate(0, 0, -0.1425)
  geom.computeVertexNormals()
  return geom
}

function createLuggedTireGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = []
  const core = new THREE.CylinderGeometry(WHEEL_RADIUS, WHEEL_RADIUS, 0.044, 22)
  core.rotateX(Math.PI / 2)
  parts.push(core)

  const lugCount = 12
  for (let i = 0; i < lugCount; i++) {
    const a = (i / lugCount) * Math.PI * 2
    const lug = new THREE.BoxGeometry(0.011, 0.008, 0.04)
    lug.rotateZ(a)
    lug.translate(
      Math.cos(a) * (WHEEL_RADIUS - 0.001),
      Math.sin(a) * (WHEEL_RADIUS - 0.001),
      0
    )
    parts.push(lug)
  }
  const merged = mergeGeometries(parts, false)
  for (const part of parts) part.dispose()
  merged.computeVertexNormals()
  return merged
}

/**
 * Generates an organic wind-tumbled snow ridge geometry to avoid stacked-sphere mounds.
 */
function createOrganicDriftGeometry(
  rx: number,
  ry: number,
  rz: number,
  seed: number
): THREE.BufferGeometry {
  const geom = new THREE.SphereGeometry(
    1,
    22,
    14,
    0,
    Math.PI * 2,
    0,
    Math.PI * 0.58
  )
  const pos = geom.attributes.position as THREE.BufferAttribute
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i)
    const y = pos.getY(i)
    const z = pos.getZ(i)
    const wave =
      1 +
      0.18 * Math.sin(x * 3.8 + z * 2.9 + seed) +
      0.11 * Math.cos(z * 5.6 - x * 4.1 + seed * 1.6) +
      0.08 * Math.sin((x - z) * 7.2)
    const crest = Math.pow(Math.max(0, y), 0.85)
    pos.setXYZ(i, x * rx * wave, Math.max(0, crest * ry * wave), z * rz * wave)
  }
  geom.computeVertexNormals()
  return geom
}

function createVolumetricBeamMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uOpacity: { value: 0.2 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormView;
      varying vec3 vViewDir;
      void main() {
        vUv = uv;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vNormView = normalize(normalMatrix * normal);
        vViewDir = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uOpacity;
      varying vec2 vUv;
      varying vec3 vNormView;
      varying vec3 vViewDir;
      void main() {
        // Cone uv.y runs from 0 at the wide far rim up to 1 at the lamp apex.
        float distFade = pow(clamp(vUv.y, 0.0, 1.0), 1.9) * smoothstep(1.0, 0.86, vUv.y);
        float edgeSoft = pow(abs(dot(normalize(vNormView), normalize(vViewDir))), 2.1);
        float alpha = distFade * edgeSoft * uOpacity;
        vec3 col = mix(vec3(1.0, 0.84, 0.50), vec3(1.0, 0.94, 0.78), vUv.y);
        gl_FragColor = vec4(col * alpha, alpha);
      }
    `,
  })
}

/**
 * Vintage beveled-tinplate miniature red snowplow circling the front rim after playback finishes,
 * projecting an analytical warm headlamp wash onto the snow shader and leaving lugged tire ruts.
 */
export function buildSnowplow(options: {
  snowDetail: SurfaceDetailTextures
  glowTexture: THREE.Texture
  onHeadlampUpdate: (
    x: number,
    z: number,
    dirX: number,
    dirZ: number,
    strength: number
  ) => void
}): BuiltSnowplow {
  const disposables: Array<{ dispose: () => void }> = []
  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item)
    return item
  }

  const root = new THREE.Group()

  const trackTex = track(createPlowTrackTexture())
  const trackMat = track(
    new THREE.MeshBasicMaterial({
      map: trackTex,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
    })
  )
  const scaledSpan = WHEEL_HALF_SPAN * TRUCK_SCALE
  const innerTrackGeom = track(
    createTrackArcGeometry(PLOW_ORBIT_RADIUS - scaledSpan, 0.036)
  )
  const outerTrackGeom = track(
    createTrackArcGeometry(PLOW_ORBIT_RADIUS + scaledSpan, 0.036)
  )
  root.add(
    new THREE.Mesh(innerTrackGeom, trackMat),
    new THREE.Mesh(outerTrackGeom, trackMat)
  )

  const snowHeapMat = track(
    new THREE.MeshStandardMaterial({
      color: '#e5eef6',
      normalMap: options.snowDetail.normalMap,
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughnessMap: options.snowDetail.roughnessMap,
      roughness: 1,
      metalness: 0,
    })
  )

  const droppedDrift = new THREE.Mesh(
    track(createOrganicDriftGeometry(0.145, 0.095, 0.205, 3.2)),
    snowHeapMat
  )
  const dropFrontAngle = DROP_ANGLE - 0.19
  const dropX = Math.cos(dropFrontAngle) * (PLOW_ORBIT_RADIUS + 0.04)
  const dropZ = Math.sin(dropFrontAngle) * (PLOW_ORBIT_RADIUS + 0.04)
  droppedDrift.position.set(
    dropX,
    sampleSnowHeight(dropX, dropZ) - 0.008,
    dropZ
  )
  droppedDrift.rotation.y = Math.PI / 2 - dropFrontAngle
  droppedDrift.castShadow = true
  droppedDrift.receiveShadow = true
  droppedDrift.scale.setScalar(0.001)
  droppedDrift.visible = false
  root.add(droppedDrift)

  // Miniature truck oriented along local +X.
  const truck = new THREE.Group()
  truck.visible = false
  root.add(truck)

  const shadowTex = track(createContactShadowTexture(0.62, 1.95))
  const truckShadow = new THREE.Mesh(
    track(new THREE.PlaneGeometry(0.66, 0.36)),
    track(
      new THREE.MeshBasicMaterial({
        map: shadowTex,
        transparent: true,
        depthWrite: false,
      })
    )
  )
  truckShadow.rotation.x = -Math.PI / 2
  truckShadow.position.set(0.03, 0.009, 0)
  truck.add(truckShadow)

  const chassisMat = track(
    new THREE.MeshStandardMaterial({
      color: '#1e252c',
      roughness: 0.76,
      metalness: 0.25,
    })
  )
  const bodyRedMat = track(
    new THREE.MeshStandardMaterial({
      color: '#a8332b',
      roughness: 0.28,
      metalness: 0.22,
      envMapIntensity: 1.3,
    })
  )
  const bedRedMat = track(
    new THREE.MeshStandardMaterial({
      color: '#8c2822',
      roughness: 0.34,
      metalness: 0.2,
      envMapIntensity: 1.15,
    })
  )
  const woodRailMat = track(
    new THREE.MeshStandardMaterial({
      color: '#6b4528',
      roughness: 0.78,
      metalness: 0.02,
    })
  )
  const cabinDarkMat = track(
    new THREE.MeshStandardMaterial({
      color: '#151c22',
      roughness: 0.9,
      metalness: 0,
    })
  )
  const glassMat = track(
    new THREE.MeshStandardMaterial({
      color: '#8cb2c4',
      emissive: '#3d2d18',
      emissiveIntensity: 0.24,
      roughness: 0.1,
      metalness: 0.42,
      envMapIntensity: 1.65,
      transparent: true,
      opacity: 0.76,
    })
  )
  const chromeMat = track(
    new THREE.MeshStandardMaterial({
      color: '#d4dce2',
      metalness: 0.92,
      roughness: 0.2,
    })
  )
  const steelMat = track(
    new THREE.MeshStandardMaterial({
      color: '#b6c1c8',
      metalness: 0.78,
      roughness: 0.34,
    })
  )
  const rubberMat = track(
    new THREE.MeshStandardMaterial({
      color: '#181e24',
      roughness: 0.9,
      metalness: 0.02,
    })
  )
  const lampCoreMat = track(
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(2.2, 1.85, 1.12),
      toneMapped: false,
    })
  )
  const beaconMat = track(
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(1.9, 1.25, 0.38),
      toneMapped: false,
    })
  )

  // Frame rails and running boards.
  const chassis = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.45, 0.036, 0.165)),
    chassisMat
  )
  chassis.position.set(-0.015, 0.068, 0)
  chassis.castShadow = true
  truck.add(chassis)

  const boardGeom = track(new THREE.BoxGeometry(0.14, 0.012, 0.032))
  for (const side of [-0.098, 0.098]) {
    const board = new THREE.Mesh(boardGeom, chassisMat)
    board.position.set(-0.002, 0.064, side)
    truck.add(board)
  }

  // Beveled front hood and lower cab body.
  const cabLower = new THREE.Mesh(track(createCabLowerGeometry()), bodyRedMat)
  cabLower.castShadow = true
  cabLower.receiveShadow = true
  truck.add(cabLower)

  // Recessed interior cabin core framed by four corner pillars and recessed glazing.
  const cabinCore = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.1, 0.066, 0.146)),
    cabinDarkMat
  )
  cabinCore.position.set(-0.004, 0.228, 0)
  truck.add(cabinCore)

  const windshield = new THREE.Mesh(
    track(new THREE.PlaneGeometry(0.142, 0.058)),
    glassMat
  )
  windshield.position.set(0.056, 0.229, 0)
  windshield.rotation.y = Math.PI / 2
  windshield.rotation.order = 'YXZ'
  windshield.rotation.x = -0.14
  truck.add(windshield)

  const rearGlass = new THREE.Mesh(
    track(new THREE.PlaneGeometry(0.136, 0.052)),
    glassMat
  )
  rearGlass.position.set(-0.057, 0.229, 0)
  rearGlass.rotation.y = -Math.PI / 2
  truck.add(rearGlass)

  const sideGlassGeom = track(new THREE.PlaneGeometry(0.098, 0.054))
  const pillarGeom = track(new THREE.CylinderGeometry(0.0075, 0.0085, 0.072, 6))
  for (const side of [-1, 1]) {
    const sg = new THREE.Mesh(sideGlassGeom, glassMat)
    sg.position.set(-0.002, 0.229, side * 0.08)
    sg.rotation.y = side > 0 ? 0 : Math.PI
    truck.add(sg)

    const aPillar = new THREE.Mesh(pillarGeom, bodyRedMat)
    aPillar.position.set(0.054, 0.228, side * 0.08)
    aPillar.rotation.z = 0.14
    const bPillar = new THREE.Mesh(pillarGeom, bodyRedMat)
    bPillar.position.set(-0.056, 0.228, side * 0.08)
    truck.add(aPillar, bPillar)

    // Side wing mirror stem and chrome head.
    const mirror = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.008, 0.022, 0.015)),
      chromeMat
    )
    mirror.position.set(0.056, 0.214, side * 0.108)
    truck.add(mirror)
  }

  const cabRoof = new THREE.Mesh(track(createCabRoofGeometry()), bodyRedMat)
  cabRoof.castShadow = true
  cabRoof.receiveShadow = true
  truck.add(cabRoof)

  // Soft snow cap resting on the cab roof.
  const roofSnow = new THREE.Mesh(
    track(createOrganicDriftGeometry(0.064, 0.019, 0.078, 5.4)),
    snowHeapMat
  )
  roofSnow.position.set(-0.005, 0.286, 0)
  truck.add(roofSnow)

  // Chrome amber rooftop warning beacon.
  const beaconBase = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.017, 0.021, 0.012, 14)),
    chromeMat
  )
  beaconBase.position.set(-0.006, 0.296, 0)
  const beaconDome = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.013, 0.015, 0.022, 14)),
    beaconMat
  )
  beaconDome.position.set(-0.006, 0.312, 0)
  truck.add(beaconBase, beaconDome)

  // Side vertical chrome exhaust stack tucked behind the cab.
  const stack = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.008, 0.008, 0.18, 10)),
    chromeMat
  )
  stack.position.set(-0.07, 0.195, -0.088)
  truck.add(stack)

  // Slatted wooden side rails atop a recessed dark-red steel pickup bed.
  const bedBase = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.176, 0.086, 0.186)),
    bedRedMat
  )
  bedBase.position.set(-0.155, 0.132, 0)
  bedBase.castShadow = true
  bedBase.receiveShadow = true
  truck.add(bedBase)

  const railGeom = track(new THREE.BoxGeometry(0.168, 0.013, 0.01))
  for (const side of [-0.084, 0.084]) {
    for (const ry of [0.188, 0.21]) {
      const rail = new THREE.Mesh(railGeom, woodRailMat)
      rail.position.set(-0.155, ry, side)
      truck.add(rail)
    }
  }
  const bedSnow = new THREE.Mesh(
    track(createOrganicDriftGeometry(0.078, 0.036, 0.078, 8.1)),
    snowHeapMat
  )
  bedSnow.position.set(-0.156, 0.172, 0)
  truck.add(bedSnow)

  // Rounded wheel-arch fenders hugging all four lugged tires.
  const fenderGeom = track(createFenderArchGeometry())
  for (const fx of [-0.138, 0.118]) {
    for (const fz of [-0.095, 0.095]) {
      const fender = new THREE.Mesh(fenderGeom, bodyRedMat)
      fender.position.set(fx, 0.056, fz)
      fender.castShadow = true
      truck.add(fender)
    }
  }

  // Horizontal chrome radiator grille slats and curved front bumper.
  const grilleBarGeom = track(new THREE.BoxGeometry(0.01, 0.009, 0.118))
  for (let i = 0; i < 3; i++) {
    const bar = new THREE.Mesh(grilleBarGeom, chromeMat)
    bar.position.set(0.203, 0.112 + i * 0.019, 0)
    truck.add(bar)
  }
  const bumper = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.02, 0.02, 0.215)),
    chromeMat
  )
  bumper.position.set(0.208, 0.076, 0)
  truck.add(bumper)

  // Reinforced curved steel snowplow blade with rubber scraper edge and twin hydraulic struts.
  const strutGeom = track(new THREE.CylinderGeometry(0.008, 0.008, 0.115, 8))
  for (const side of [-0.068, 0.068]) {
    const strut = new THREE.Mesh(strutGeom, chassisMat)
    strut.position.set(0.228, 0.076, side)
    strut.rotation.z = Math.PI * 0.44
    truck.add(strut)

    const brace = new THREE.Mesh(strutGeom, steelMat)
    brace.scale.set(0.75, 0.85, 0.75)
    brace.position.set(0.225, 0.105, side * 0.72)
    brace.rotation.z = Math.PI * 0.34
    truck.add(brace)
  }

  const bladeGroup = new THREE.Group()
  bladeGroup.position.set(0.254, 0.022, 0)
  bladeGroup.rotation.y = -0.18
  truck.add(bladeGroup)

  const blade = new THREE.Mesh(track(createCurvedBladeGeometry()), steelMat)
  blade.castShadow = true
  blade.receiveShadow = true
  bladeGroup.add(blade)

  const scraperEdge = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.016, 0.018, 0.292)),
    rubberMat
  )
  scraperEdge.position.set(0.014, -0.006, 0)
  bladeGroup.add(scraperEdge)

  const ribGeom = track(new THREE.BoxGeometry(0.02, 0.102, 0.01))
  for (const rz of [-0.095, 0, 0.095]) {
    const rib = new THREE.Mesh(ribGeom, bodyRedMat)
    rib.position.set(0.018, 0.062, rz)
    bladeGroup.add(rib)
  }

  // Organic snow ridge piling steadily ahead of the blade.
  const pushedLoad = new THREE.Mesh(
    track(createOrganicDriftGeometry(0.11, 0.072, 0.155, 1.9)),
    snowHeapMat
  )
  pushedLoad.position.set(0.325, 0.004, 0.014)
  pushedLoad.castShadow = true
  pushedLoad.receiveShadow = true
  pushedLoad.scale.setScalar(0.1)
  truck.add(pushedLoad)

  // Chromed round headlamps paired with soft Fresnel-faded volumetric cones.
  const bezelGeom = track(new THREE.CylinderGeometry(0.021, 0.023, 0.018, 14))
  const lampLensGeom = track(new THREE.SphereGeometry(0.016, 12, 8))
  const beamGeom = track(new THREE.ConeGeometry(0.125, 0.56, 18, 1, true))
  const beamMat = track(createVolumetricBeamMaterial())
  const lampGlowMat = track(
    new THREE.SpriteMaterial({
      map: options.glowTexture,
      color: '#ffe29a',
      transparent: true,
      opacity: 0.45,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  )
  for (const side of [-0.068, 0.068]) {
    const bezel = new THREE.Mesh(bezelGeom, chromeMat)
    bezel.rotation.z = Math.PI / 2
    bezel.position.set(0.197, 0.144, side)
    truck.add(bezel)

    const lens = new THREE.Mesh(lampLensGeom, lampCoreMat)
    lens.position.set(0.204, 0.144, side)
    lens.scale.set(0.55, 1, 1)
    truck.add(lens)

    const glow = new THREE.Sprite(lampGlowMat)
    glow.position.set(0.218, 0.144, side)
    glow.scale.setScalar(0.14)
    truck.add(glow)

    const beam = new THREE.Mesh(beamGeom, beamMat)
    beam.position.set(0.47, 0.102, side * 1.18)
    beam.rotation.z = Math.PI * 0.54
    truck.add(beam)
  }

  // Four lugged off-road tires with recessed rims and domed chrome hubcaps.
  const wheels: THREE.Group[] = []
  const tireGeom = track(createLuggedTireGeometry())
  const rimGeom = track(
    new THREE.CylinderGeometry(
      WHEEL_RADIUS * 0.58,
      WHEEL_RADIUS * 0.58,
      0.048,
      14
    )
  )
  const capGeom = track(new THREE.SphereGeometry(WHEEL_RADIUS * 0.34, 12, 8))
  for (const x of [-0.138, 0.118]) {
    for (const z of [-WHEEL_HALF_SPAN, WHEEL_HALF_SPAN]) {
      const wheel = new THREE.Group()
      wheel.position.set(x, WHEEL_RADIUS, z)
      const tire = new THREE.Mesh(tireGeom, rubberMat)
      tire.castShadow = true
      const rim = new THREE.Mesh(rimGeom, bedRedMat)
      rim.rotation.x = Math.PI / 2
      const cap = new THREE.Mesh(capGeom, chromeMat)
      cap.scale.set(1, 1, 0.42)
      cap.position.z = z > 0 ? 0.022 : -0.022
      wheel.add(tire, rim, cap)
      truck.add(wheel)
      wheels.push(wheel)
    }
  }

  let progressTime = 0
  let prevAngle = START_ANGLE
  let finished = false
  let wasStarted = false

  function clearHeadlamp() {
    options.onHeadlampUpdate(0, 0, 1, 0, 0)
  }

  function evalAngle(t: number): number {
    if (t < 0.76) {
      const k = t / 0.76
      const eased =
        k < 0.18
          ? (k * k) / 0.36
          : k - 0.09 + 0.09 * Math.sin(((k - 0.18) / 0.82) * Math.PI * 0.5)
      return THREE.MathUtils.lerp(
        START_ANGLE,
        DROP_ANGLE,
        THREE.MathUtils.clamp(eased, 0, 1)
      )
    }
    if (t < 0.84) {
      return DROP_ANGLE
    }
    const k = (t - 0.84) / 0.16
    return THREE.MathUtils.lerp(DROP_ANGLE, END_ANGLE, k * k)
  }

  return {
    root,
    update(dt, started, paused, reducedMotion) {
      if (started && !wasStarted) {
        wasStarted = true
        progressTime = 0
        prevAngle = START_ANGLE
        finished = false
        droppedDrift.visible = false
        droppedDrift.scale.setScalar(0.001)
      }
      if (!started || reducedMotion) {
        const hadVisible = truck.visible || droppedDrift.visible
        truck.visible = false
        clearHeadlamp()
        innerTrackGeom.setDrawRange(0, 0)
        outerTrackGeom.setDrawRange(0, 0)
        droppedDrift.visible = false
        if (!started) {
          wasStarted = false
          finished = false
          progressTime = 0
        }
        return { active: false, shadowDirty: hadVisible }
      }

      if (finished) {
        truck.visible = false
        clearHeadlamp()
        return { active: false, shadowDirty: false }
      }

      if (!paused) {
        progressTime += dt
      }

      const t = Math.min(progressTime / PASS_DURATION, 1)
      if (t >= 1) {
        finished = true
        truck.visible = false
        clearHeadlamp()
        droppedDrift.visible = true
        droppedDrift.scale.setScalar(1.08)
        innerTrackGeom.setDrawRange(0, TRACK_SEGMENTS * 6)
        outerTrackGeom.setDrawRange(0, TRACK_SEGMENTS * 6)
        return { active: false, shadowDirty: true }
      }

      const angle = evalAngle(t)
      const x = Math.cos(angle) * PLOW_ORBIT_RADIUS
      const z = Math.sin(angle) * PLOW_ORBIT_RADIUS
      const y = sampleSnowHeight(x, z)
      const dirX = Math.sin(angle)
      const dirZ = -Math.cos(angle)

      const wasVisible = truck.visible
      truck.visible = true
      truck.position.set(x, y, z)
      truck.rotation.y = Math.PI / 2 - angle

      const fadeIn = THREE.MathUtils.smoothstep(t, 0, 0.065)
      const fadeOut = 1 - THREE.MathUtils.smoothstep(t, 0.91, 1)
      const envelope = fadeIn * fadeOut
      const scale = TRUCK_SCALE * (0.76 + envelope * 0.24)
      truck.scale.setScalar(scale)

      beamMat.uniforms.uOpacity!.value = 0.3 * envelope
      lampGlowMat.opacity = 0.56 * envelope
      const pulse = 0.65 + 0.55 * (0.5 + 0.5 * Math.sin(progressTime * 10.5))
      beaconMat.color.setRGB(1.9 * pulse, 1.2 * pulse, 0.36 * pulse)

      const noseOffset = 0.22 * scale
      options.onHeadlampUpdate(
        x + dirX * noseOffset,
        z + dirZ * noseOffset,
        dirX,
        dirZ,
        envelope
      )

      const arcDelta = (prevAngle - angle) * PLOW_ORBIT_RADIUS
      prevAngle = angle
      const wheelRot = arcDelta / (WHEEL_RADIUS * TRUCK_SCALE)
      for (const wheel of wheels) {
        wheel.rotation.z -= wheelRot
      }

      const trackFraction = THREE.MathUtils.clamp(
        (START_ANGLE - angle) / (START_ANGLE - END_ANGLE),
        0,
        1
      )
      const segCount = Math.floor(trackFraction * TRACK_SEGMENTS)
      innerTrackGeom.setDrawRange(0, segCount * 6)
      outerTrackGeom.setDrawRange(0, segCount * 6)

      if (t < 0.76) {
        const loadScale = THREE.MathUtils.lerp(0.18, 1.05, t / 0.76)
        pushedLoad.visible = true
        pushedLoad.scale.setScalar(loadScale)
      } else if (t < 0.84) {
        const k = (t - 0.76) / 0.08
        pushedLoad.scale.setScalar(
          Math.max(0.001, THREE.MathUtils.lerp(1.05, 0.001, k))
        )
        pushedLoad.visible = k < 0.95
        droppedDrift.visible = true
        droppedDrift.scale.setScalar(THREE.MathUtils.lerp(0.08, 1.08, k))
      } else {
        pushedLoad.visible = false
        droppedDrift.visible = true
        droppedDrift.scale.setScalar(1.08)
      }

      const dropChanged = t >= 0.76 && t <= 0.85
      return { active: !paused, shadowDirty: !wasVisible || dropChanged }
    },
    dispose() {
      clearHeadlamp()
      for (const item of disposables) {
        item.dispose()
      }
    },
  }
}
