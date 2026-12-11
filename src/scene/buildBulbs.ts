import * as THREE from 'three'
import {
  BULBS,
  CANOPY_HEIGHT,
  CANOPY_WIDTH,
  type BulbColor,
} from '@/data/tree.ts'
import {
  CANOPY_BOTTOM_Y,
  CANOPY_TOP_Y,
  TRUNK_PIVOT_Y,
  sampleCanopyRadiusAt,
} from './buildTree.ts'

interface BulbPalette {
  glass: string
  deep: string
  coreIdle: string
  coreLit: string
  halo: string
  light: string
}

// Calibrated jewel-toned blown-glass palette echoing the 2023 quartet without neon flatness.
const BULB_PALETTES: Record<BulbColor, BulbPalette> = {
  red: {
    glass: '#a42b26',
    deep: '#3d0c0a',
    coreIdle: '#5a1e16',
    coreLit: '#ffdcb8',
    halo: '#e86852',
    light: '#f26a52',
  },
  gold: {
    glass: '#d2a13b',
    deep: '#4f3509',
    coreIdle: '#6b4d16',
    coreLit: '#fff6d2',
    halo: '#f3ca68',
    light: '#f8cb5e',
  },
  blue: {
    glass: '#2d6382',
    deep: '#0c2636',
    coreIdle: '#163b50',
    coreLit: '#dcf3ff',
    halo: '#6dbbe6',
    light: '#64bae8',
  },
  pink: {
    glass: '#bf6082',
    deep: '#47182a',
    coreIdle: '#5e2438',
    coreLit: '#ffe4ee',
    halo: '#eb90b2',
    light: '#f08ab0',
  },
}

const BULB_RADIUS = 0.148
const HOOK_DROP = 0.195
const LIGHT_POOL_SIZE = 2
const MAX_WIRE_PULSES = 4
const MAX_MOTES = 56

function createRng(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0
    return state / 0x100000000
  }
}

/**
 * Classic necked blown-glass ornament silhouette seating snugly under its scalloped brass crown cap.
 */
function createBaubleGlassGeometry(radius: number): THREE.LatheGeometry {
  const pts: THREE.Vector2[] = []
  const steps = 24
  for (let i = 0; i <= steps; i++) {
    const t = i / steps
    const theta = -Math.PI * 0.5 + t * Math.PI * 0.91
    const r = Math.max(0.002, Math.cos(theta) * radius)
    const y = Math.sin(theta) * radius
    pts.push(new THREE.Vector2(r, y))
  }
  pts.push(new THREE.Vector2(radius * 0.28, radius * 1.03))
  pts.push(new THREE.Vector2(radius * 0.29, radius * 1.14))
  const geom = new THREE.LatheGeometry(pts, 32)
  geom.computeVertexNormals()
  return geom
}

/**
 * Scalloped pike-crown ornament cap with subtle fluted lip.
 */
function createCrownCapGeometry(): THREE.BufferGeometry {
  const radialSegs = 24
  const rings = 5
  const profile: Array<[number, number, number]> = [
    [0.056, -0.018, 0.009],
    [0.06, 0.01, 0.004],
    [0.052, 0.036, 0.002],
    [0.036, 0.052, 0],
    [0.008, 0.06, 0],
  ]
  const positions = new Float32Array((radialSegs + 1) * rings * 3)
  const indices: number[] = []

  for (let r = 0; r < rings; r++) {
    const [baseRad, baseY, scallop] = profile[r]!
    for (let i = 0; i <= radialSegs; i++) {
      const a = (i / radialSegs) * Math.PI * 2
      const flute = Math.sin(a * 8)
      const rad = baseRad + flute * scallop * 0.35
      const y = baseY - Math.abs(flute) * scallop
      const idx = r * (radialSegs + 1) + i
      positions[idx * 3] = Math.cos(a) * rad
      positions[idx * 3 + 1] = y
      positions[idx * 3 + 2] = Math.sin(a) * rad
    }
  }

  for (let r = 0; r < rings - 1; r++) {
    for (let i = 0; i < radialSegs; i++) {
      const a = r * (radialSegs + 1) + i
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

interface BulbRuntime {
  index: number
  decayTauSec: number
  pivot: THREE.Group
  orbWorldAnchor: THREE.Object3D
  glassUniforms: {
    uEnergy: { value: number }
    uDeepColor: { value: THREE.Color }
    uCoreColor: { value: THREE.Color }
  }
  filamentMat: THREE.MeshBasicMaterial
  innerShadeMat: THREE.MeshBasicMaterial
  haloSprite: THREE.Sprite
  haloMat: THREE.SpriteMaterial
  idleColor: THREE.Color
  litColor: THREE.Color
  glassColor: THREE.Color
  lightColor: THREE.Color
  wireU: number
  flash: number
  glow: number
  hover: number
  swingX: number
  swingZ: number
  velX: number
  velZ: number
}

interface WirePulse {
  active: boolean
  uStart: number
  uEnd: number
  age: number
  duration: number
  color: THREE.Color
}

interface DustMote {
  age: number
  life: number
  pos: THREE.Vector3
  vel: THREE.Vector3
  color: THREE.Color
}

export interface BuiltBulbs {
  orbAnchors: THREE.Object3D[]
  triggerBulb: (index: number, velocity?: number) => void
  setHovered: (index: number) => void
  setPixelRatio: (dpr: number) => void
  setBloomActive: (enabled: boolean) => void
  update: (
    dt: number,
    elapsed: number,
    idleHint: boolean,
    allowAmbient: boolean,
    reducedMotion: boolean
  ) => { active: boolean; shadowDirty: boolean; totalGlow: number }
  dispose: () => void
}

export function buildBulbs(options: {
  treeRig: THREE.Group
  brassMaterial: THREE.MeshStandardMaterial
  glowTexture: THREE.Texture
  fairyLightCount: number
  bloomActive: boolean
}): BuiltBulbs {
  const disposables: Array<{ dispose: () => void }> = []
  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item)
    return item
  }

  const group = new THREE.Group()
  options.treeRig.add(group)

  const sharedGlass = track(createBaubleGlassGeometry(BULB_RADIUS))
  const sharedInner = track(new THREE.SphereGeometry(BULB_RADIUS * 0.5, 16, 12))
  const sharedFilament = track(
    new THREE.SphereGeometry(BULB_RADIUS * 0.24, 12, 10)
  )
  const sharedCap = track(createCrownCapGeometry())
  const sharedLoop = track(new THREE.TorusGeometry(0.022, 0.0055, 8, 18))
  const sharedThread = track(
    new THREE.CylinderGeometry(0.0032, 0.0032, 0.14, 6)
  )

  const bulbCenters: THREE.Vector3[] = []
  const runtimes: BulbRuntime[] = []
  const colorTmp = new THREE.Color()
  const moteWarmMix = new THREE.Color('#fff5d6')
  let bloomEnabled = options.bloomActive

  for (const bulb of BULBS) {
    const palette = BULB_PALETTES[bulb.color]
    const normX = (bulb.centerX / CANOPY_WIDTH) * 2 - 1
    const normY = bulb.centerY / CANOPY_HEIGHT
    const worldY = THREE.MathUtils.lerp(
      CANOPY_TOP_Y - 0.56,
      CANOPY_BOTTOM_Y + 0.34,
      normY
    )
    const rigY = worldY - TRUNK_PIVOT_Y

    const canopyR = sampleCanopyRadiusAt(worldY, 0.02)
    // Preserve the recognizable frontal melody silhouette while nesting each bauble along outer bough tips.
    const x = THREE.MathUtils.clamp(
      normX * 1.48,
      -canopyR * 0.84,
      canopyR * 0.84
    )
    const surfaceZ = Math.sqrt(Math.max(0.04, canopyR * canopyR - x * x))
    const z = surfaceZ + BULB_RADIUS * 0.42
    const hookY = rigY + HOOK_DROP
    bulbCenters.push(new THREE.Vector3(x, rigY, z))

    // Delicate tucked brass hanger arching gently back into the overhanging spruce shoot.
    const radialAngle = Math.atan2(x, Math.max(0.12, surfaceZ))
    const backR = Math.max(
      0.08,
      sampleCanopyRadiusAt(worldY + HOOK_DROP, -0.08)
    )
    const hookCurve = new THREE.QuadraticBezierCurve3(
      new THREE.Vector3(
        Math.sin(radialAngle) * backR,
        hookY + 0.075,
        Math.cos(radialAngle) * backR
      ),
      new THREE.Vector3(x * 0.94, hookY + 0.068, z * 0.96),
      new THREE.Vector3(x, hookY, z)
    )
    const hookMesh = new THREE.Mesh(
      track(new THREE.TubeGeometry(hookCurve, 8, 0.005, 6, false)),
      options.brassMaterial
    )
    group.add(hookMesh)

    const pivot = new THREE.Group()
    pivot.position.set(x, hookY, z)
    group.add(pivot)

    const thread = new THREE.Mesh(sharedThread, options.brassMaterial)
    thread.position.y = -0.032
    pivot.add(thread)

    const loop = new THREE.Mesh(sharedLoop, options.brassMaterial)
    loop.position.y = -HOOK_DROP + BULB_RADIUS + 0.062
    pivot.add(loop)

    const cap = new THREE.Mesh(sharedCap, options.brassMaterial)
    cap.position.y = -HOOK_DROP + BULB_RADIUS + 0.002
    pivot.add(cap)

    const idleColor = new THREE.Color(palette.coreIdle)
    const litColor = new THREE.Color(palette.coreLit)
    const glassColor = new THREE.Color(palette.glass)
    const deepColor = new THREE.Color(palette.deep)
    const lightColor = new THREE.Color(palette.light)

    const filamentMat = track(
      new THREE.MeshBasicMaterial({
        color: idleColor.clone().lerp(litColor, 0.25),
        toneMapped: false,
      })
    )
    const filamentMesh = new THREE.Mesh(sharedFilament, filamentMat)
    filamentMesh.position.y = -HOOK_DROP + 0.01
    pivot.add(filamentMesh)

    const innerShadeMat = track(
      new THREE.MeshBasicMaterial({
        color: idleColor.clone().lerp(glassColor, 0.35),
        transparent: true,
        opacity: 0.56,
        depthWrite: false,
      })
    )
    const innerMesh = new THREE.Mesh(sharedInner, innerShadeMat)
    innerMesh.position.y = -HOOK_DROP
    pivot.add(innerMesh)

    const glassUniforms = {
      uEnergy: { value: 0 },
      uDeepColor: { value: deepColor },
      uCoreColor: { value: litColor.clone() },
    }
    const glassMat = track(
      new THREE.MeshStandardMaterial({
        color: glassColor,
        roughness: 0.09,
        metalness: 0.18,
        envMapIntensity: 1.65,
        transparent: true,
        opacity: 0.84,
      })
    )
    glassMat.onBeforeCompile = shader => {
      shader.uniforms.uEnergy = glassUniforms.uEnergy
      shader.uniforms.uDeepColor = glassUniforms.uDeepColor
      shader.uniforms.uCoreColor = glassUniforms.uCoreColor
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          /* glsl */ `
          #include <common>
          uniform float uEnergy;
          uniform vec3 uDeepColor;
          uniform vec3 uCoreColor;
          `
        )
        .replace(
          '#include <color_fragment>',
          /* glsl */ `
          #include <color_fragment>
          vec3 gView = normalize(vViewPosition);
          vec3 gNorm = normalize(vNormal);
          float gNdotV = clamp(abs(dot(gNorm, gView)), 0.0, 1.0);
          float gRim = pow(1.0 - gNdotV, 2.5);
          diffuseColor.rgb = mix(diffuseColor.rgb, uDeepColor, gRim * 0.72);
          diffuseColor.a = clamp(mix(0.84 - uEnergy * 0.1, 0.97, gRim), 0.72, 0.97);
          `
        )
        .replace(
          '#include <emissivemap_fragment>',
          /* glsl */ `
          #include <emissivemap_fragment>
          vec3 eView = normalize(vViewPosition);
          vec3 eNorm = normalize(vNormal);
          float eCenter = pow(clamp(abs(dot(eNorm, eView)), 0.0, 1.0), 1.55);
          float eRim = pow(1.0 - clamp(abs(dot(eNorm, eView)), 0.0, 1.0), 3.4);
          vec3 bodyEmit = mix(diffuseColor.rgb, uCoreColor, eCenter * (0.38 + min(uEnergy, 1.2) * 0.42));
          totalEmissiveRadiance += bodyEmit * (0.06 + uEnergy * (0.48 + eCenter * 0.98));
          totalEmissiveRadiance += vec3(0.45, 0.56, 0.68) * eRim * 0.16;
          `
        )
    }

    const orbMesh = new THREE.Mesh(sharedGlass, glassMat)
    orbMesh.position.y = -HOOK_DROP
    orbMesh.castShadow = true
    pivot.add(orbMesh)

    const orbWorldAnchor = new THREE.Object3D()
    orbWorldAnchor.position.set(0, -HOOK_DROP, BULB_RADIUS * 0.55)
    pivot.add(orbWorldAnchor)

    const haloMat = track(
      new THREE.SpriteMaterial({
        map: options.glowTexture,
        color: palette.halo,
        transparent: true,
        opacity: 0.08,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    )
    const haloSprite = new THREE.Sprite(haloMat)
    haloSprite.position.set(0, -HOOK_DROP, 0.06)
    haloSprite.scale.setScalar(0.48)
    pivot.add(haloSprite)

    runtimes.push({
      index: bulb.index,
      decayTauSec: bulb.decayTauSec,
      pivot,
      orbWorldAnchor,
      glassUniforms,
      filamentMat,
      innerShadeMat,
      haloSprite,
      haloMat,
      idleColor,
      litColor,
      glassColor,
      lightColor,
      wireU: 0,
      flash: 0,
      glow: 0,
      hover: 0,
      swingX: 0,
      swingZ: 0,
      velX: 0,
      velZ: 0,
    })
  }

  // Full 360° scalloped copper-wire garland wrapping naturally from apex ferrule down to skirt tips.
  const spiralPoints: THREE.Vector3[] = []
  const turns = 5.4
  const ptCount = 78
  for (let i = 0; i <= ptCount; i++) {
    const t = i / ptCount
    const theta = Math.PI * 0.35 + t * Math.PI * 2 * turns
    const sag = Math.sin(t * turns * 7 * Math.PI) * 0.048 * (0.35 + t * 0.65)
    const worldY =
      THREE.MathUtils.lerp(CANOPY_TOP_Y - 0.18, CANOPY_BOTTOM_Y + 0.14, t) - sag
    const r =
      sampleCanopyRadiusAt(worldY, 0.015) * (0.94 + 0.045 * Math.cos(theta * 3))
    spiralPoints.push(
      new THREE.Vector3(
        Math.cos(theta) * r,
        worldY - TRUNK_PIVOT_Y,
        Math.sin(theta) * r
      )
    )
  }
  const garlandCurve = new THREE.CatmullRomCurve3(
    spiralPoints,
    false,
    'centripetal',
    0.45
  )

  const pulseUniformData = Array.from(
    { length: MAX_WIRE_PULSES },
    () => new THREE.Vector4(-10, 0.05, 0, 0)
  )
  const pulseUniformColors = Array.from(
    { length: MAX_WIRE_PULSES },
    () => new THREE.Color('#ffebb8')
  )
  const wireUniforms = {
    uBaseGlow: { value: 0.05 },
    uPulses: { value: pulseUniformData },
    uPulseColors: { value: pulseUniformColors },
  }

  const garlandMat = track(
    new THREE.MeshStandardMaterial({
      color: '#6e5633',
      metalness: 0.78,
      roughness: 0.46,
    })
  )
  garlandMat.onBeforeCompile = shader => {
    shader.uniforms.uBaseGlow = wireUniforms.uBaseGlow
    shader.uniforms.uPulses = wireUniforms.uPulses
    shader.uniforms.uPulseColors = wireUniforms.uPulseColors
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        varying float vWireU;
        `
      )
      .replace(
        '#include <uv_vertex>',
        /* glsl */ `
        #include <uv_vertex>
        vWireU = uv.x;
        `
      )
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        uniform float uBaseGlow;
        uniform vec4 uPulses[${MAX_WIRE_PULSES}];
        uniform vec3 uPulseColors[${MAX_WIRE_PULSES}];
        varying float vWireU;
        `
      )
      .replace(
        '#include <emissivemap_fragment>',
        /* glsl */ `
        #include <emissivemap_fragment>
        totalEmissiveRadiance += vec3(0.55, 0.38, 0.14) * uBaseGlow;
        for (int i = 0; i < ${MAX_WIRE_PULSES}; i++) {
          vec4 p = uPulses[i];
          if (p.z > 0.001) {
            float d = (vWireU - p.x) / p.y;
            float wave = exp(-d * d);
            totalEmissiveRadiance += uPulseColors[i] * wave * p.z * 2.1;
          }
        }
        `
      )
  }

  const garlandMesh = new THREE.Mesh(
    track(new THREE.TubeGeometry(garlandCurve, 210, 0.007, 5, false)),
    garlandMat
  )
  group.add(garlandMesh)

  // Map each playable bauble to its closest arc position along the wrapping wire for traveling warm waves.
  const curveSamples = garlandCurve.getSpacedPoints(260)
  for (let b = 0; b < runtimes.length; b++) {
    const target = bulbCenters[b]!
    let bestDist = Infinity
    let bestU = 0
    for (let i = 0; i <= 260; i++) {
      const dist = curveSamples[i]!.distanceToSquared(target)
      if (dist < bestDist) {
        bestDist = dist
        bestU = i / 260
      }
    }
    runtimes[b]!.wireU = bestU
  }

  const wirePulses: WirePulse[] = Array.from(
    { length: MAX_WIRE_PULSES },
    () => ({
      active: false,
      uStart: 0,
      uEnd: 0,
      age: 0,
      duration: 0.42,
      color: new THREE.Color('#ffebb2'),
    })
  )

  // Warm-white instanced fairy micro-lights woven evenly around all 360° of the spruce.
  const rand = createRng(992026)
  const fairyCount = Math.max(32, options.fairyLightCount)
  const fairyGeom = track(new THREE.SphereGeometry(0.023, 8, 6))
  const fairyPhases = new Float32Array(fairyCount)
  fairyGeom.setAttribute(
    'aPhase',
    new THREE.InstancedBufferAttribute(fairyPhases, 1)
  )
  const fairyUniforms = {
    uTime: { value: 0 },
    uBoost: { value: 1 },
  }
  const fairyMat = track(
    new THREE.ShaderMaterial({
      toneMapped: false,
      uniforms: fairyUniforms,
      vertexShader: /* glsl */ `
        attribute float aPhase;
        uniform float uTime;
        varying float vTwinkle;
        void main() {
          float waveA = 0.5 + 0.5 * sin(uTime * 1.45 + aPhase);
          float waveB = 0.5 + 0.5 * sin(uTime * 2.9 - aPhase * 1.7);
          vTwinkle = 0.62 + waveA * 0.28 + pow(waveB, 3.0) * 0.48;
          vec4 worldPos = modelMatrix * instanceMatrix * vec4(position * (0.88 + vTwinkle * 0.18), 1.0);
          gl_Position = projectionMatrix * viewMatrix * worldPos;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uBoost;
        varying float vTwinkle;
        void main() {
          vec3 warmAmber = vec3(1.0, 0.72, 0.34);
          vec3 warmCream = vec3(1.0, 0.93, 0.72);
          vec3 col = mix(warmAmber, warmCream, clamp((vTwinkle - 0.62) * 1.25, 0.0, 1.0));
          gl_FragColor = vec4(col * (0.98 + vTwinkle * 0.65) * uBoost, 1.0);
        }
      `,
    })
  )
  const fairyMesh = new THREE.InstancedMesh(fairyGeom, fairyMat, fairyCount)
  const fairyHaloPositions = new Float32Array(fairyCount * 3)
  const fairyMatrix = new THREE.Matrix4()
  const fairyQuat = new THREE.Quaternion()
  const fairyScale = new THREE.Vector3()
  const fairyPos = new THREE.Vector3()
  for (let i = 0; i < fairyCount; i++) {
    const u = THREE.MathUtils.clamp(
      (i + 0.3 + rand() * 0.4) / fairyCount,
      0.02,
      0.99
    )
    garlandCurve.getPointAt(u, fairyPos)
    const radial = Math.hypot(fairyPos.x, fairyPos.z)
    if (radial > 0.05) {
      const nudge = 0.02 + (rand() - 0.3) * 0.055
      fairyPos.x += (fairyPos.x / radial) * nudge
      fairyPos.z += (fairyPos.z / radial) * nudge
    }
    fairyPos.y += (rand() - 0.5) * 0.035
    fairyHaloPositions[i * 3] = fairyPos.x
    fairyHaloPositions[i * 3 + 1] = fairyPos.y
    fairyHaloPositions[i * 3 + 2] = fairyPos.z
    const s = 0.78 + rand() * 0.46
    fairyScale.set(s, s * 1.12, s)
    fairyMatrix.compose(fairyPos, fairyQuat, fairyScale)
    fairyMesh.setMatrixAt(i, fairyMatrix)
    fairyPhases[i] = rand() * Math.PI * 2
  }
  fairyMesh.instanceMatrix.needsUpdate = true
  group.add(fairyMesh)

  // Single-draw-call soft optical halo behind each fairy bead on direct-rendered tiers.
  const fairyHaloGeom = track(new THREE.BufferGeometry())
  fairyHaloGeom.setAttribute(
    'position',
    new THREE.BufferAttribute(fairyHaloPositions, 3)
  )
  fairyHaloGeom.setAttribute(
    'aPhase',
    new THREE.BufferAttribute(fairyPhases, 1)
  )
  const fairyHaloUniforms = {
    uTime: { value: 0 },
    uPixelRatio: { value: 1 },
    uOpacity: { value: bloomEnabled ? 0.14 : 0.64 },
  }
  const fairyHaloMat = track(
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: fairyHaloUniforms,
      vertexShader: /* glsl */ `
        attribute float aPhase;
        uniform float uTime;
        uniform float uPixelRatio;
        varying float vTwinkle;
        void main() {
          float waveA = 0.5 + 0.5 * sin(uTime * 1.45 + aPhase);
          float waveB = 0.5 + 0.5 * sin(uTime * 2.9 - aPhase * 1.7);
          vTwinkle = 0.58 + waveA * 0.3 + pow(waveB, 3.0) * 0.45;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = (14.0 + vTwinkle * 8.0) * uPixelRatio * (11.0 / max(1.5, -mv.z));
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uOpacity;
        varying float vTwinkle;
        void main() {
          vec2 uv = (gl_PointCoord - 0.5) * 2.0;
          float r2 = dot(uv, uv);
          if (r2 > 1.0) discard;
          float falloff = exp(-r2 * 5.6) * (1.0 - r2);
          float alpha = falloff * vTwinkle * uOpacity;
          gl_FragColor = vec4(vec3(1.0, 0.80, 0.44) * alpha, alpha);
        }
      `,
    })
  )
  const fairyHalos = new THREE.Points(fairyHaloGeom, fairyHaloMat)
  group.add(fairyHalos)

  // Smaller decorative matte and brushed-metal filler baubles completing the 360° silhouette.
  const mattePalette = ['#7d2326', '#214c5e', '#b9a68a', '#6d3145']
  const metallicPalette = ['#d5b265', '#b98948', '#c6cfd8', '#a23a35']
  const matteItems: Array<{ pos: THREE.Vector3; r: number; color: string }> = []
  const metalItems: Array<{ pos: THREE.Vector3; r: number; color: string }> = []
  const golden = 2.39996323

  for (let i = 0; i < 34; i++) {
    const t = THREE.MathUtils.lerp(0.14, 0.92, i / 33)
    const worldY = THREE.MathUtils.lerp(
      CANOPY_TOP_Y - 0.38,
      CANOPY_BOTTOM_Y + 0.24,
      t
    )
    const rigY = worldY - TRUNK_PIVOT_Y
    const theta = i * golden + 0.9 + (rand() - 0.5) * 0.22
    const rad = sampleCanopyRadiusAt(worldY, 0) * (0.86 + rand() * 0.14)
    const pos = new THREE.Vector3(
      Math.cos(theta) * rad,
      rigY,
      Math.sin(theta) * rad
    )

    // Leave generous visual margin around the eight larger playable melody ornaments.
    let tooClose = false
    for (const center of bulbCenters) {
      if (center.distanceTo(pos) < 0.48) {
        tooClose = true
        break
      }
    }
    if (tooClose) continue

    const r = THREE.MathUtils.lerp(0.068, 0.092, t) * (0.88 + rand() * 0.22)
    if (i % 2 === 0) {
      matteItems.push({
        pos,
        r,
        color: mattePalette[matteItems.length % mattePalette.length]!,
      })
    } else {
      metalItems.push({
        pos,
        r,
        color: metallicPalette[metalItems.length % metallicPalette.length]!,
      })
    }
  }

  const decorGeom = track(new THREE.SphereGeometry(1, 16, 12))
  const decorCapGeom = track(new THREE.CylinderGeometry(0.24, 0.3, 0.28, 10))
  const allDecor = [...matteItems, ...metalItems]

  const buildDecorLayer = (
    items: Array<{ pos: THREE.Vector3; r: number; color: string }>,
    material: THREE.MeshStandardMaterial
  ) => {
    if (items.length === 0) return
    const inst = new THREE.InstancedMesh(decorGeom, material, items.length)
    inst.castShadow = false
    inst.receiveShadow = true
    const m = new THREE.Matrix4()
    const q = new THREE.Quaternion()
    const s = new THREE.Vector3()
    const c = new THREE.Color()
    for (let i = 0; i < items.length; i++) {
      const item = items[i]!
      s.setScalar(item.r)
      m.compose(item.pos, q, s)
      inst.setMatrixAt(i, m)
      c.set(item.color)
      inst.setColorAt(i, c)
    }
    inst.instanceMatrix.needsUpdate = true
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true
    group.add(inst)
  }

  buildDecorLayer(
    matteItems,
    track(
      new THREE.MeshStandardMaterial({
        roughness: 0.72,
        metalness: 0.06,
      })
    )
  )
  buildDecorLayer(
    metalItems,
    track(
      new THREE.MeshStandardMaterial({
        roughness: 0.24,
        metalness: 0.86,
        envMapIntensity: 1.35,
      })
    )
  )

  if (allDecor.length > 0) {
    const capInst = new THREE.InstancedMesh(
      decorCapGeom,
      options.brassMaterial,
      allDecor.length
    )
    const m = new THREE.Matrix4()
    const q = new THREE.Quaternion()
    const s = new THREE.Vector3()
    const p = new THREE.Vector3()
    for (let i = 0; i < allDecor.length; i++) {
      const item = allDecor[i]!
      p.set(item.pos.x, item.pos.y + item.r * 0.96, item.pos.z)
      s.setScalar(item.r)
      m.compose(p, q, s)
      capInst.setMatrixAt(i, m)
    }
    capInst.instanceMatrix.needsUpdate = true
    group.add(capInst)
  }

  // Two pooled colored point lights illuminating nearby frosted needles around the loudest notes.
  const lightPool = Array.from({ length: LIGHT_POOL_SIZE }, () => {
    const light = new THREE.PointLight('#fff0c8', 0, 2.9, 2)
    group.add(light)
    return light
  })

  // Delicate rising golden motes launched when a bell rings.
  const motePositions = new Float32Array(MAX_MOTES * 3)
  const moteColors = new Float32Array(MAX_MOTES * 3)
  const moteSizes = new Float32Array(MAX_MOTES)
  const moteGeom = track(new THREE.BufferGeometry())
  moteGeom.setAttribute('position', new THREE.BufferAttribute(motePositions, 3))
  moteGeom.setAttribute('color', new THREE.BufferAttribute(moteColors, 3))
  moteGeom.setAttribute('aSize', new THREE.BufferAttribute(moteSizes, 1))
  const moteMat = track(
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uPixelRatio: { value: 1 },
      },
      vertexShader: /* glsl */ `
        attribute float aSize;
        attribute vec3 color;
        varying vec3 vColor;
        uniform float uPixelRatio;
        void main() {
          vColor = color;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = aSize * uPixelRatio * (16.5 / max(1.0, -mv.z));
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vColor;
        void main() {
          float d = length(gl_PointCoord - 0.5) * 2.0;
          if (d > 1.0) discard;
          float alpha = pow(1.0 - d, 2.5);
          gl_FragColor = vec4(vColor * alpha, alpha);
        }
      `,
    })
  )
  const motePoints = new THREE.Points(moteGeom, moteMat)
  motePoints.frustumCulled = false
  group.add(motePoints)

  const motes: DustMote[] = Array.from({ length: MAX_MOTES }, () => ({
    age: 10,
    life: 1,
    pos: new THREE.Vector3(),
    vel: new THREE.Vector3(),
    color: new THREE.Color('#fff2cc'),
  }))
  let moteCursor = 0
  let motesDirty = true
  let pulseCursor = 0
  let lastTriggeredBulb = -1
  let lastTriggeredAt = -10
  let clockNow = 0
  let ambientClock = 0
  let hoveredIndex = -1
  const ranked = [...runtimes]

  function spawnMotes(origin: THREE.Vector3, tint: THREE.Color) {
    motesDirty = true
    for (let i = 0; i < 5; i++) {
      const mote = motes[moteCursor]!
      moteCursor = (moteCursor + 1) % MAX_MOTES
      const angle = Math.random() * Math.PI * 2
      const spread = 0.06 + Math.random() * 0.09
      mote.age = 0
      mote.life = 0.88 + Math.random() * 0.62
      mote.pos.set(
        origin.x + Math.cos(angle) * spread,
        origin.y - HOOK_DROP + (Math.random() - 0.25) * 0.1,
        origin.z + 0.06 + Math.sin(angle) * spread * 0.6
      )
      mote.vel.set(
        Math.cos(angle) * 0.12,
        0.3 + Math.random() * 0.22,
        0.04 + Math.random() * 0.07
      )
      mote.color.copy(tint).lerp(moteWarmMix, 0.58)
    }
  }

  return {
    orbAnchors: runtimes.map(r => r.orbWorldAnchor),
    setHovered(index) {
      hoveredIndex = index
    },
    setPixelRatio(dpr) {
      moteMat.uniforms.uPixelRatio!.value = dpr
      fairyHaloUniforms.uPixelRatio.value = dpr
    },
    setBloomActive(enabled) {
      bloomEnabled = enabled
      fairyHaloUniforms.uOpacity.value = enabled ? 0.14 : 0.64
    },
    triggerBulb(index, velocity = 0.9) {
      const bulb = runtimes[index]
      if (!bulb) return
      const strength = THREE.MathUtils.clamp(velocity, 0.35, 1.15)
      bulb.flash = Math.min(1.25, 0.46 + strength * 0.78)
      bulb.glow = Math.min(
        1.18,
        Math.max(bulb.glow * 0.45, 0) + strength * 0.92
      )
      bulb.velX += -2.55 * strength
      bulb.velZ += (Math.random() - 0.5) * 2.75 * strength
      spawnMotes(bulb.pivot.position, bulb.litColor)

      if (
        lastTriggeredBulb >= 0 &&
        lastTriggeredBulb !== index &&
        clockNow - lastTriggeredAt < 2.8
      ) {
        const pulse = wirePulses[pulseCursor]!
        pulseCursor = (pulseCursor + 1) % MAX_WIRE_PULSES
        pulse.active = true
        pulse.uStart = runtimes[lastTriggeredBulb]!.wireU
        pulse.uEnd = bulb.wireU
        pulse.age = 0
        pulse.duration = 0.34 + Math.abs(pulse.uEnd - pulse.uStart) * 0.28
        pulse.color.copy(bulb.litColor)
      }
      lastTriggeredBulb = index
      lastTriggeredAt = clockNow
    },
    update(dt, elapsed, idleHint, allowAmbient, reducedMotion) {
      clockNow = elapsed
      if (allowAmbient) ambientClock += dt
      let totalGlow = 0
      let anyEnergy = false
      let anySwing = false
      let anyPulse = false

      const haloGain = bloomEnabled ? 0.44 : 0.98

      for (const bulb of runtimes) {
        const targetHover = bulb.index === hoveredIndex ? 1 : 0
        bulb.hover = THREE.MathUtils.lerp(
          bulb.hover,
          targetHover,
          1 - Math.exp(-dt * 12)
        )

        bulb.flash *= Math.exp(-dt / (bulb.decayTauSec * 0.22))
        bulb.glow *= Math.exp(-dt / (bulb.decayTauSec * 0.96))

        let hint = 0
        if (idleHint && allowAmbient) {
          const wave = Math.sin(ambientClock * 0.85 - bulb.index * 0.92)
          hint = Math.pow(Math.max(0, wave), 8) * 0.16
        }

        const energy = bulb.glow * 0.78 + bulb.flash * 0.58
        if (energy > 0.002 || Math.abs(bulb.hover - targetHover) > 0.002) {
          anyEnergy = true
        }
        const visual = energy + bulb.hover * 0.24 + hint
        totalGlow += bulb.glow

        const hdrBoost = 0.48 + visual * 2.55
        colorTmp
          .copy(bulb.idleColor)
          .lerp(bulb.litColor, Math.min(1, 0.26 + visual * 0.88))
          .multiplyScalar(hdrBoost)
        bulb.filamentMat.color.copy(colorTmp)

        bulb.innerShadeMat.color
          .copy(bulb.glassColor)
          .lerp(bulb.litColor, Math.min(1, 0.2 + visual * 0.72))
        bulb.innerShadeMat.opacity = THREE.MathUtils.clamp(
          0.42 + visual * 0.46,
          0.4,
          0.9
        )
        bulb.glassUniforms.uEnergy.value = visual * 1.18

        bulb.haloMat.opacity = Math.min(
          0.86,
          (0.08 + bulb.hover * 0.18 + hint * 0.22 + energy * 0.72) * haloGain
        )
        bulb.haloSprite.scale.setScalar(
          0.44 + bulb.hover * 0.12 + energy * 1.05
        )

        const omegaSq = 46
        const damp = 4.8
        bulb.velX += (-omegaSq * bulb.swingX - damp * bulb.velX) * dt
        bulb.velZ += (-omegaSq * bulb.swingZ - damp * bulb.velZ) * dt
        bulb.swingX = THREE.MathUtils.clamp(
          bulb.swingX + bulb.velX * dt,
          -0.28,
          0.28
        )
        bulb.swingZ = THREE.MathUtils.clamp(
          bulb.swingZ + bulb.velZ * dt,
          -0.28,
          0.28
        )

        if (reducedMotion) {
          bulb.pivot.rotation.set(0, 0, 0)
        } else {
          bulb.pivot.rotation.x = bulb.swingX
          bulb.pivot.rotation.z = bulb.swingZ
        }
        if (
          !reducedMotion &&
          (Math.abs(bulb.swingX) > 0.002 ||
            Math.abs(bulb.swingZ) > 0.002 ||
            Math.abs(bulb.velX) > 0.01 ||
            Math.abs(bulb.velZ) > 0.01)
        ) {
          anySwing = true
        }
        const scale = 1 + bulb.hover * 0.05 + bulb.flash * 0.065
        bulb.pivot.scale.setScalar(
          reducedMotion ? 1 + bulb.hover * 0.04 : scale
        )
      }

      fairyUniforms.uTime.value = reducedMotion ? 0 : ambientClock
      fairyUniforms.uBoost.value = 1 + Math.min(0.45, totalGlow * 0.18)
      fairyHaloUniforms.uTime.value = reducedMotion ? 0 : ambientClock
      wireUniforms.uBaseGlow.value = 0.05 + Math.min(0.32, totalGlow * 0.14)

      for (let i = 0; i < MAX_WIRE_PULSES; i++) {
        const pulse = wirePulses[i]!
        const slot = pulseUniformData[i]!
        if (!pulse.active) {
          slot.z = 0
          continue
        }
        pulse.age += dt
        if (pulse.age >= pulse.duration || reducedMotion) {
          pulse.active = false
          slot.z = 0
          continue
        }
        anyPulse = true
        const t = pulse.age / pulse.duration
        const eased = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2
        slot.x = THREE.MathUtils.lerp(pulse.uStart, pulse.uEnd, eased)
        slot.y = 0.036
        slot.z = Math.sin(t * Math.PI)
        pulseUniformColors[i]!.copy(pulse.color)
      }

      ranked.sort((a, b) => b.glow + b.flash - (a.glow + a.flash))
      for (let i = 0; i < LIGHT_POOL_SIZE; i++) {
        const bulb = ranked[i]!
        const light = lightPool[i]!
        const energy = bulb.glow * 0.8 + bulb.flash * 0.56
        if (energy > 0.008) {
          light.intensity = energy * 4.8
          light.color.copy(bulb.lightColor)
          light.position.set(
            bulb.pivot.position.x,
            bulb.pivot.position.y - HOOK_DROP,
            bulb.pivot.position.z + 0.18
          )
        } else {
          light.intensity = 0
        }
      }

      let anyMote = false
      for (let i = 0; i < MAX_MOTES; i++) {
        const mote = motes[i]!
        if (mote.age >= mote.life || reducedMotion) {
          if (moteSizes[i] !== 0) {
            moteSizes[i] = 0
            motesDirty = true
          }
          continue
        }
        anyMote = true
        mote.age += dt
        mote.pos.addScaledVector(mote.vel, dt)
        mote.vel.y *= Math.exp(-dt * 1.15)
        mote.pos.x += Math.sin(elapsed * 3.1 + i) * dt * 0.045
        const lifeT = mote.age / mote.life
        const alpha = Math.sin(lifeT * Math.PI)
        motePositions[i * 3] = mote.pos.x
        motePositions[i * 3 + 1] = mote.pos.y
        motePositions[i * 3 + 2] = mote.pos.z
        moteColors[i * 3] = mote.color.r * alpha
        moteColors[i * 3 + 1] = mote.color.g * alpha
        moteColors[i * 3 + 2] = mote.color.b * alpha
        moteSizes[i] = (0.85 + (i % 3) * 0.42) * alpha
      }
      if (anyMote || motesDirty) {
        motesDirty = anyMote
        moteGeom.attributes.position!.needsUpdate = true
        moteGeom.attributes.color!.needsUpdate = true
        moteGeom.attributes.aSize!.needsUpdate = true
      }

      return {
        active: anyEnergy || anySwing || anyPulse || anyMote || allowAmbient,
        shadowDirty: false,
        totalGlow,
      }
    },
    dispose() {
      for (const item of disposables) {
        item.dispose()
      }
    },
  }
}
