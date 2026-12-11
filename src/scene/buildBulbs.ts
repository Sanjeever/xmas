import * as THREE from 'three'
import { BULBS, CANOPY_WIDTH, type BulbColor } from '@/data/tree.ts'
import {
  CANOPY_SCALE,
  CANOPY_TOP_Y,
  TRUNK_PIVOT_Y,
  sampleCanopyRadiusAt,
} from './buildTree.ts'

interface BulbPalette {
  glass: string
  ember: string
  coreLit: string
  halo: string
  light: string
}

// Calibrated vintage blown-glass hues preserving the 2023 quartet without neon saturation.
const BULB_PALETTES: Record<BulbColor, BulbPalette> = {
  red: {
    glass: '#b83c35',
    ember: '#4f1714',
    coreLit: '#ffd9bd',
    halo: '#e86a5e',
    light: '#f06858',
  },
  gold: {
    glass: '#dfb24a',
    ember: '#5c4412',
    coreLit: '#fff7d8',
    halo: '#f2ca6b',
    light: '#f7c85c',
  },
  blue: {
    glass: '#3c7391',
    ember: '#153140',
    coreLit: '#d8f1ff',
    halo: '#74bbe0',
    light: '#68b8e6',
  },
  pink: {
    glass: '#cf7696',
    ember: '#57283b',
    coreLit: '#ffe5ee',
    halo: '#eb96b6',
    light: '#ee8cb2',
  },
}

// Winding order from crown to lowest bough matching the original garland flow.
const GARLAND_ORDER = [7, 6, 5, 3, 4, 2, 1, 0] as const
const BULB_RADIUS = 0.154
const HOOK_DROP = 0.21
const LIGHT_POOL_SIZE = 2
const MAX_WIRE_PULSES = 6
const MAX_MOTES = 48

interface BulbRuntime {
  index: number
  decayTauSec: number
  pivot: THREE.Group
  orbWorldAnchor: THREE.Object3D
  hitMesh: THREE.Mesh
  glassMat: THREE.MeshPhysicalMaterial
  coreMat: THREE.MeshBasicMaterial
  haloSprite: THREE.Sprite
  haloMat: THREE.SpriteMaterial
  ringSprite: THREE.Sprite
  ringMat: THREE.SpriteMaterial
  emberColor: THREE.Color
  litCoreColor: THREE.Color
  lightColor: THREE.Color
  wireU: number
  flash: number
  glow: number
  ringAge: number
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
  sprite: THREE.Sprite
  mat: THREE.SpriteMaterial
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
  update: (
    dt: number,
    elapsed: number,
    idleHint: boolean,
    reducedMotion: boolean
  ) => { active: boolean; shadowDirty: boolean }
  dispose: () => void
}

function createCapGeometry(): THREE.LatheGeometry {
  const pts = [
    new THREE.Vector2(0.058, -0.015),
    new THREE.Vector2(0.062, 0.018),
    new THREE.Vector2(0.048, 0.048),
    new THREE.Vector2(0.036, 0.056),
    new THREE.Vector2(0.008, 0.06),
  ]
  const geom = new THREE.LatheGeometry(pts, 20)
  geom.computeVertexNormals()
  return geom
}

export function buildBulbs(options: {
  treeRig: THREE.Group
  brassMaterial: THREE.MeshStandardMaterial
  glowTexture: THREE.Texture
  ringTexture: THREE.Texture
}): BuiltBulbs {
  const disposables: Array<{ dispose: () => void }> = []
  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item)
    return item
  }

  const group = new THREE.Group()
  options.treeRig.add(group)

  const sharedSphere = track(new THREE.SphereGeometry(BULB_RADIUS, 36, 26))
  const sharedCore = track(new THREE.SphereGeometry(BULB_RADIUS * 0.56, 20, 14))
  const sharedHit = track(new THREE.SphereGeometry(BULB_RADIUS * 1.48, 14, 10))
  const sharedCap = track(createCapGeometry())
  const sharedLoop = track(new THREE.TorusGeometry(0.025, 0.0065, 8, 18))
  const sharedCollar = track(new THREE.CylinderGeometry(0.016, 0.02, 0.018, 12))
  const invisibleMat = track(new THREE.MeshBasicMaterial({ visible: false }))

  const hookPositions: THREE.Vector3[] = []
  const runtimes: BulbRuntime[] = []
  const colorTmp = new THREE.Color()

  for (const bulb of BULBS) {
    const palette = BULB_PALETTES[bulb.color]
    const x = (bulb.centerX - CANOPY_WIDTH / 2) * CANOPY_SCALE
    const worldY = CANOPY_TOP_Y - bulb.centerY * CANOPY_SCALE
    const rigY = worldY - TRUNK_PIVOT_Y

    const canopyR = sampleCanopyRadiusAt(worldY, 0.1)
    const clampedX = Math.min(Math.abs(x), canopyR * 0.91)
    const surfaceZ = Math.sqrt(
      Math.max(0.035, canopyR * canopyR - clampedX * clampedX)
    )
    const z = surfaceZ + BULB_RADIUS + 0.045
    const hookY = rigY + HOOK_DROP

    const hookPos = new THREE.Vector3(x, hookY, z)
    hookPositions[bulb.index] = hookPos

    // Small radial brass mounting pin seating each bauble cleanly into the turned tier behind it.
    const hookWorldY = worldY + HOOK_DROP
    const pinCanopyR = sampleCanopyRadiusAt(hookWorldY, 0.04)
    const pinAngle = Math.atan2(x, Math.max(0.14, surfaceZ))
    const anchorX = Math.sin(pinAngle) * Math.max(0.05, pinCanopyR - 0.09)
    const anchorZ = Math.cos(pinAngle) * Math.max(0.05, pinCanopyR - 0.09)
    const pinCurve = new THREE.QuadraticBezierCurve3(
      new THREE.Vector3(anchorX, hookY - 0.025, anchorZ),
      new THREE.Vector3(
        (anchorX + x) * 0.52,
        hookY + 0.048,
        (anchorZ + z) * 0.56
      ),
      hookPos
    )
    const pinMesh = new THREE.Mesh(
      track(new THREE.TubeGeometry(pinCurve, 12, 0.0085, 7, false)),
      options.brassMaterial
    )
    group.add(pinMesh)

    const collar = new THREE.Mesh(sharedCollar, options.brassMaterial)
    collar.position.set(
      Math.sin(pinAngle) * Math.max(0.06, pinCanopyR - 0.015),
      hookY - 0.012,
      Math.cos(pinAngle) * Math.max(0.06, pinCanopyR - 0.015)
    )
    collar.rotation.x = Math.PI / 2
    collar.rotation.z = -pinAngle
    group.add(collar)

    const pivot = new THREE.Group()
    pivot.position.copy(hookPos)
    group.add(pivot)

    const loop = new THREE.Mesh(sharedLoop, options.brassMaterial)
    loop.position.y = -0.012
    pivot.add(loop)

    const cap = new THREE.Mesh(sharedCap, options.brassMaterial)
    cap.position.y = -HOOK_DROP + BULB_RADIUS - 0.004
    pivot.add(cap)

    const emberColor = new THREE.Color(palette.ember)
    const litCoreColor = new THREE.Color(palette.coreLit)
    const glassColor = new THREE.Color(palette.glass)
    const lightColor = new THREE.Color(palette.light)

    const coreMat = track(
      new THREE.MeshBasicMaterial({
        color: emberColor.clone().lerp(litCoreColor, 0.16),
      })
    )
    const coreMesh = new THREE.Mesh(sharedCore, coreMat)
    coreMesh.position.y = -HOOK_DROP
    pivot.add(coreMesh)

    const glassMat = track(
      new THREE.MeshPhysicalMaterial({
        color: glassColor,
        emissive: glassColor.clone(),
        emissiveIntensity: 0.1,
        roughness: 0.12,
        metalness: 0.04,
        clearcoat: 1,
        clearcoatRoughness: 0.06,
        reflectivity: 1,
        transparent: true,
        opacity: 0.87,
      })
    )
    const orbMesh = new THREE.Mesh(sharedSphere, glassMat)
    orbMesh.position.y = -HOOK_DROP
    orbMesh.castShadow = true
    pivot.add(orbMesh)

    const orbWorldAnchor = new THREE.Object3D()
    orbWorldAnchor.position.set(0, -HOOK_DROP, BULB_RADIUS * 0.45)
    pivot.add(orbWorldAnchor)

    const hitMesh = new THREE.Mesh(sharedHit, invisibleMat)
    hitMesh.position.y = -HOOK_DROP
    hitMesh.userData = { hitKind: 'bulb', index: bulb.index }
    pivot.add(hitMesh)

    const haloMat = track(
      new THREE.SpriteMaterial({
        map: options.glowTexture,
        color: palette.halo,
        transparent: true,
        opacity: 0.14,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    )
    const haloSprite = new THREE.Sprite(haloMat)
    haloSprite.position.set(0, -HOOK_DROP, 0.08)
    haloSprite.scale.setScalar(0.56)
    pivot.add(haloSprite)

    const ringMat = track(
      new THREE.SpriteMaterial({
        map: options.ringTexture,
        color: palette.coreLit,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    )
    const ringSprite = new THREE.Sprite(ringMat)
    ringSprite.position.set(0, -HOOK_DROP, 0.12)
    ringSprite.visible = false
    pivot.add(ringSprite)

    runtimes.push({
      index: bulb.index,
      decayTauSec: bulb.decayTauSec,
      pivot,
      orbWorldAnchor,
      hitMesh,
      glassMat,
      coreMat,
      haloSprite,
      haloMat,
      ringSprite,
      ringMat,
      emberColor,
      litCoreColor,
      lightColor,
      wireU: 0,
      flash: 0,
      glow: 0,
      ringAge: 10,
      hover: 0,
      swingX: 0,
      swingZ: 0,
      velX: 0,
      velZ: 0,
    })
  }

  // Build draped brass garland curve threading through every bulb eyelet from crown to base.
  const controlPoints: THREE.Vector3[] = [
    new THREE.Vector3(0, CANOPY_TOP_Y - TRUNK_PIVOT_Y + 0.02, 0.13),
  ]
  const hookControlIndices = new Map<number, number>()
  const pushWithSag = (a: THREE.Vector3, b: THREE.Vector3, sag: number) => {
    const mid = a.clone().lerp(b, 0.5)
    mid.y -= sag
    const worldY = mid.y + TRUNK_PIVOT_Y
    const minR = sampleCanopyRadiusAt(worldY, 0.08) + 0.11
    const radial = Math.hypot(mid.x, mid.z)
    if (radial < minR && radial > 0.001) {
      const scale = minR / radial
      mid.x *= scale
      mid.z = Math.max(mid.z * scale, 0.16)
    }
    controlPoints.push(mid)
  }

  for (const bulbIndex of GARLAND_ORDER) {
    const prev = controlPoints[controlPoints.length - 1]!
    const target = hookPositions[bulbIndex]!
    pushWithSag(prev, target, 0.11)
    hookControlIndices.set(bulbIndex, controlPoints.length)
    controlPoints.push(target.clone())
  }

  const garlandCurve = new THREE.CatmullRomCurve3(
    controlPoints,
    false,
    'centripetal',
    0.45
  )
  const garlandMat = track(
    new THREE.MeshStandardMaterial({
      color: '#cfb06b',
      emissive: new THREE.Color('#c89c42'),
      emissiveIntensity: 0.06,
      metalness: 0.85,
      roughness: 0.34,
      transparent: true,
      opacity: 0.72,
    })
  )
  const garlandMesh = new THREE.Mesh(
    track(new THREE.TubeGeometry(garlandCurve, 150, 0.009, 7, false)),
    garlandMat
  )
  group.add(garlandMesh)

  // Locate arc parameter `u` closest to each bulb hook for traveling light sparks.
  const samples = 240
  const sampledPts = garlandCurve.getSpacedPoints(samples)
  for (const [bulbIndex] of hookControlIndices) {
    const target = hookPositions[bulbIndex]!
    let bestDist = Infinity
    let bestU = 0
    for (let i = 0; i <= samples; i++) {
      const dist = sampledPts[i]!.distanceToSquared(target)
      if (dist < bestDist) {
        bestDist = dist
        bestU = i / samples
      }
    }
    runtimes[bulbIndex]!.wireU = bestU
  }

  // Traveling spark sprites gliding along the brass wire between consecutive notes.
  const wirePulses: WirePulse[] = Array.from(
    { length: MAX_WIRE_PULSES },
    () => {
      const mat = track(
        new THREE.SpriteMaterial({
          map: options.glowTexture,
          color: '#ffebb2',
          transparent: true,
          opacity: 0,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      )
      const sprite = new THREE.Sprite(mat)
      sprite.visible = false
      group.add(sprite)
      return {
        active: false,
        uStart: 0,
        uEnd: 0,
        age: 0,
        duration: 0.34,
        sprite,
        mat,
      }
    }
  )

  // Fixed pool of colored dynamic point lights allocated to the brightest ringing bulbs.
  const lightPool = Array.from({ length: LIGHT_POOL_SIZE }, () => {
    const light = new THREE.PointLight('#fff0c8', 0, 2.75, 2)
    group.add(light)
    return light
  })

  // Subtle golden frost motes released gently upward whenever a bell rings.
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
        uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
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
          gl_PointSize = aSize * uPixelRatio * (18.0 / max(1.0, -mv.z));
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vColor;
        void main() {
          vec2 uv = gl_PointCoord - 0.5;
          float d = length(uv) * 2.0;
          if (d > 1.0) discard;
          float alpha = pow(1.0 - d, 2.4);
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
  let hoveredIndex = -1

  const ranked = [...runtimes]
  const wireTmp = new THREE.Vector3()
  const moteWarmMix = new THREE.Color('#fff6dc')

  function spawnMotes(origin: THREE.Vector3, tint: THREE.Color) {
    const count = 5
    motesDirty = true
    for (let i = 0; i < count; i++) {
      const mote = motes[moteCursor]!
      moteCursor = (moteCursor + 1) % MAX_MOTES
      const angle = Math.random() * Math.PI * 2
      const spread = 0.07 + Math.random() * 0.1
      mote.age = 0
      mote.life = 0.9 + Math.random() * 0.65
      mote.pos.set(
        origin.x + Math.cos(angle) * spread,
        origin.y - HOOK_DROP + (Math.random() - 0.3) * 0.12,
        origin.z + 0.08 + Math.sin(angle) * spread * 0.6
      )
      mote.vel.set(
        Math.cos(angle) * 0.14,
        0.34 + Math.random() * 0.24,
        0.04 + Math.random() * 0.08
      )
      mote.color.copy(tint).lerp(moteWarmMix, 0.55)
    }
  }

  return {
    orbAnchors: runtimes.map(r => r.orbWorldAnchor),
    setHovered(index) {
      hoveredIndex = index
    },
    setPixelRatio(dpr) {
      moteMat.uniforms.uPixelRatio!.value = dpr
    },
    triggerBulb(index, velocity = 0.9) {
      const bulb = runtimes[index]
      if (!bulb) return
      const strength = THREE.MathUtils.clamp(velocity, 0.35, 1.15)
      bulb.flash = Math.min(1.2, 0.45 + strength * 0.78)
      bulb.glow = Math.min(
        1.15,
        Math.max(bulb.glow * 0.45, 0) + strength * 0.92
      )
      bulb.ringAge = 0
      // Gentle inward knock with tiny lateral pendulum kick.
      bulb.velX += -2.85 * strength
      bulb.velZ += (Math.random() - 0.5) * 3.1 * strength
      spawnMotes(bulb.pivot.position, bulb.litCoreColor)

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
        pulse.duration = 0.28 + Math.abs(pulse.uEnd - pulse.uStart) * 0.22
        pulse.mat.color.copy(bulb.litCoreColor)
      }
      lastTriggeredBulb = index
      lastTriggeredAt = clockNow
    },
    update(dt, elapsed, idleHint, reducedMotion) {
      clockNow = elapsed
      let totalGlow = 0
      let anyEnergy = false
      let anySwing = false
      let anyPulse = false

      for (const bulb of runtimes) {
        const targetHover = bulb.index === hoveredIndex ? 1 : 0
        bulb.hover = THREE.MathUtils.lerp(
          bulb.hover,
          targetHover,
          1 - Math.exp(-dt * 12)
        )

        // Dual exponential envelope anchored to the Rust synthesizer's pitch-dependent tau.
        bulb.flash *= Math.exp(-dt / (bulb.decayTauSec * 0.22))
        bulb.glow *= Math.exp(-dt / (bulb.decayTauSec * 0.96))

        // Subtle quiet invitation glint on idle compose view so baubles read as playable.
        let hint = 0
        if (idleHint && !reducedMotion) {
          const wave = Math.sin(elapsed * 0.85 - bulb.index * 0.92)
          hint = Math.pow(Math.max(0, wave), 8) * 0.16
        }

        const energy = bulb.glow * 0.78 + bulb.flash * 0.56
        if (
          energy > 0.002 ||
          Math.abs(bulb.hover - targetHover) > 0.002 ||
          (bulb.ringAge < 0.44 && !reducedMotion)
        ) {
          anyEnergy = true
        }
        const visual = energy + bulb.hover * 0.22 + hint
        totalGlow += bulb.glow

        colorTmp
          .copy(bulb.emberColor)
          .lerp(bulb.litCoreColor, Math.min(1, 0.18 + visual * 0.96))
        bulb.coreMat.color.copy(colorTmp)
        bulb.glassMat.emissiveIntensity =
          0.1 + bulb.hover * 0.3 + hint * 0.45 + energy * 1.95
        bulb.glassMat.opacity = THREE.MathUtils.clamp(
          0.89 - energy * 0.14,
          0.72,
          0.9
        )

        bulb.haloMat.opacity = Math.min(
          0.98,
          0.12 + bulb.hover * 0.2 + hint * 0.28 + energy * 0.88
        )
        bulb.haloSprite.scale.setScalar(
          0.52 + bulb.hover * 0.14 + energy * 1.24
        )

        if (bulb.ringAge < 0.44 && !reducedMotion) {
          bulb.ringAge += dt
          const t = Math.min(bulb.ringAge / 0.44, 1)
          const eased = 1 - Math.pow(1 - t, 2.8)
          bulb.ringSprite.visible = true
          bulb.ringSprite.scale.setScalar(0.32 + eased * 0.68)
          bulb.ringMat.opacity = (1 - t) * 0.72
        } else {
          bulb.ringSprite.visible = false
        }

        // Damped pendulum swing pivoted at the brass hanging jump ring.
        const omegaSq = 48
        const damp = 4.6
        bulb.velX += (-omegaSq * bulb.swingX - damp * bulb.velX) * dt
        bulb.velZ += (-omegaSq * bulb.swingZ - damp * bulb.velZ) * dt
        bulb.swingX = THREE.MathUtils.clamp(
          bulb.swingX + bulb.velX * dt,
          -0.36,
          0.36
        )
        bulb.swingZ = THREE.MathUtils.clamp(
          bulb.swingZ + bulb.velZ * dt,
          -0.36,
          0.36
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
        const scale = 1 + bulb.hover * 0.055 + bulb.flash * 0.085
        bulb.pivot.scale.setScalar(
          reducedMotion ? 1 + bulb.hover * 0.04 : scale
        )
      }

      garlandMat.emissiveIntensity = 0.05 + Math.min(0.45, totalGlow * 0.18)
      garlandMat.opacity = 0.68 + Math.min(0.3, totalGlow * 0.14)

      // Update pooled colored point lights from the brightest bulbs.
      ranked.sort((a, b) => b.glow + b.flash - (a.glow + a.flash))
      for (let i = 0; i < LIGHT_POOL_SIZE; i++) {
        const bulb = ranked[i]!
        const light = lightPool[i]!
        const energy = bulb.glow * 0.8 + bulb.flash * 0.55
        if (energy > 0.008) {
          light.intensity = energy * 4.5
          light.color.copy(bulb.lightColor)
          light.position.set(
            bulb.pivot.position.x,
            bulb.pivot.position.y - HOOK_DROP,
            bulb.pivot.position.z + 0.14
          )
        } else {
          light.intensity = 0
        }
      }

      // Advance brass-wire chime sparks.
      for (const pulse of wirePulses) {
        if (!pulse.active) continue
        pulse.age += dt
        if (pulse.age >= pulse.duration || reducedMotion) {
          pulse.active = false
          pulse.sprite.visible = false
          continue
        }
        anyPulse = true
        const t = pulse.age / pulse.duration
        const eased = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2
        const u = THREE.MathUtils.clamp(
          THREE.MathUtils.lerp(pulse.uStart, pulse.uEnd, eased),
          0,
          1
        )
        garlandCurve.getPointAt(u, wireTmp)
        pulse.sprite.visible = true
        pulse.sprite.position.copy(wireTmp)
        const envelope = Math.sin(t * Math.PI)
        pulse.mat.opacity = envelope * 0.92
        pulse.sprite.scale.setScalar(0.18 + envelope * 0.18)
      }

      // Advance rising frost/gold motes.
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
        mote.vel.y *= Math.exp(-dt * 1.1)
        mote.pos.x += Math.sin(elapsed * 3.2 + i) * dt * 0.05
        const lifeT = mote.age / mote.life
        const alpha = Math.sin(lifeT * Math.PI)
        motePositions[i * 3] = mote.pos.x
        motePositions[i * 3 + 1] = mote.pos.y
        motePositions[i * 3 + 2] = mote.pos.z
        moteColors[i * 3] = mote.color.r * alpha
        moteColors[i * 3 + 1] = mote.color.g * alpha
        moteColors[i * 3 + 2] = mote.color.b * alpha
        moteSizes[i] = (0.9 + (i % 3) * 0.45) * alpha
      }
      if (anyMote || motesDirty) {
        motesDirty = anyMote
        moteGeom.attributes.position!.needsUpdate = true
        moteGeom.attributes.color!.needsUpdate = true
        moteGeom.attributes.aSize!.needsUpdate = true
      }
      return {
        active:
          anyEnergy ||
          anySwing ||
          anyPulse ||
          anyMote ||
          (idleHint && !reducedMotion),
        shadowDirty: anySwing,
      }
    },
    dispose() {
      for (const item of disposables) {
        item.dispose()
      }
    },
  }
}
