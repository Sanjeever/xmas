import * as THREE from 'three'
import {
  CANOPY_BOTTOM_Y,
  CANOPY_TOP_Y,
  PLATTER_SNOW_RADIUS,
  TIER_CONTOURS,
} from './buildTree.ts'

export const PLOW_ORBIT_RADIUS = 1.79

/**
 * Shared heightfield for the circular snow mound resting inside the walnut platter.
 * Flattens softly around PLOW_ORBIT_RADIUS so the miniature snowplow runs cleanly.
 */
export function sampleSnowHeight(x: number, z: number): number {
  const r = Math.hypot(x, z)
  const normR = Math.min(r / PLATTER_SNOW_RADIUS, 1)
  const centerSwell = 0.165 * Math.exp(-r * r * 0.95)
  const basePlate = 0.045 * (1 - Math.pow(normR, 3.6))
  const edgeFade = Math.max(0, 1 - Math.pow(normR, 2.4))
  const laneDist = (r - PLOW_ORBIT_RADIUS) / 0.36
  const laneMask = 1 - 0.78 * Math.exp(-laneDist * laneDist)
  const drift =
    (0.028 * Math.sin(x * 1.45 + 0.5) * Math.cos(z * 1.25 - 0.35) +
      0.018 * Math.max(0, -z / PLATTER_SNOW_RADIUS)) *
    edgeFade *
    laneMask
  return 0.008 + basePlate + centerSwell + drift
}

function createSnowMoundGeometry(): THREE.BufferGeometry {
  const radialSegs = 92
  const ringSegs = 28
  const positions = new Float32Array((radialSegs + 1) * (ringSegs + 1) * 3)
  const colors = new Float32Array((radialSegs + 1) * (ringSegs + 1) * 3)
  const uvs = new Float32Array((radialSegs + 1) * (ringSegs + 1) * 2)
  const indices: number[] = []

  const crestTint = new THREE.Color('#eef4f9')
  const rimShade = new THREE.Color('#a4b7c9')
  const trunkShade = new THREE.Color('#b8c8d8')
  const vertTint = new THREE.Color()

  for (let i = 0; i <= radialSegs; i++) {
    const theta = (i / radialSegs) * Math.PI * 2
    const cosT = Math.cos(theta)
    const sinT = Math.sin(theta)
    for (let j = 0; j <= ringSegs; j++) {
      const frac = j / ringSegs
      const r = Math.max(0.002, frac * PLATTER_SNOW_RADIUS)
      const x = cosT * r
      const z = sinT * r
      const y = j === ringSegs ? -0.025 : sampleSnowHeight(x, z)
      const idx = i * (ringSegs + 1) + j
      positions[idx * 3] = x
      positions[idx * 3 + 1] = y
      positions[idx * 3 + 2] = z
      uvs[idx * 2] = x * 0.42 + 0.5
      uvs[idx * 2 + 1] = z * 0.42 + 0.5

      const rimOcclusion = THREE.MathUtils.smoothstep(frac, 0.84, 1)
      const trunkOcclusion = 1 - THREE.MathUtils.smoothstep(r, 0.2, 0.62)
      vertTint
        .copy(crestTint)
        .lerp(rimShade, rimOcclusion * 0.78)
        .lerp(trunkShade, trunkOcclusion * 0.42)
      colors[idx * 3] = vertTint.r
      colors[idx * 3 + 1] = vertTint.g
      colors[idx * 3 + 2] = vertTint.b
    }
  }

  for (let i = 0; i < radialSegs; i++) {
    for (let j = 0; j < ringSegs; j++) {
      const a = i * (ringSegs + 1) + j
      const b = (i + 1) * (ringSegs + 1) + j
      const c = a + 1
      const d = b + 1
      indices.push(a, b, c, b, d, c)
    }
  }

  const geom = new THREE.BufferGeometry()
  geom.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  geom.setAttribute('color', new THREE.BufferAttribute(colors, 3))
  geom.setAttribute('uv', new THREE.BufferAttribute(uvs, 2))
  geom.setIndex(indices)
  geom.computeVertexNormals()
  return geom
}

function createSnowSparkles(count = 520): THREE.Points {
  const positions = new Float32Array(count * 3)
  const dirs = new Float32Array(count * 3)
  const phases = new Float32Array(count)
  const sizes = new Float32Array(count)

  let seed = 9001
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0
    return seed / 0xffffffff
  }

  for (let i = 0; i < count; i++) {
    const r = Math.sqrt(rand()) * (PLATTER_SNOW_RADIUS - 0.14)
    const theta = rand() * Math.PI * 2
    const x = Math.cos(theta) * r
    const z = Math.sin(theta) * r
    positions[i * 3] = x
    positions[i * 3 + 1] = sampleSnowHeight(x, z) + 0.008
    positions[i * 3 + 2] = z

    // Random tilted ice-crystal micro-facet normal biased upward.
    const nx = (rand() - 0.5) * 0.9
    const ny = 0.65 + rand() * 0.55
    const nz = (rand() - 0.5) * 0.9
    const inv = 1 / Math.hypot(nx, ny, nz)
    dirs[i * 3] = nx * inv
    dirs[i * 3 + 1] = ny * inv
    dirs[i * 3 + 2] = nz * inv

    phases[i] = rand() * Math.PI * 2
    sizes[i] = 1.15 + rand() * 1.45
  }

  const geom = new THREE.BufferGeometry()
  geom.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  geom.setAttribute('aFacet', new THREE.BufferAttribute(dirs, 3))
  geom.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1))
  geom.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1))

  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
      uLightDir: { value: new THREE.Vector3(-0.42, 0.78, 0.46).normalize() },
    },
    vertexShader: /* glsl */ `
      attribute vec3 aFacet;
      attribute float aPhase;
      attribute float aSize;
      uniform float uTime;
      uniform float uPixelRatio;
      uniform vec3 uLightDir;
      varying float vGlint;

      void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vec3 viewDir = normalize(cameraPosition - worldPos.xyz);
        vec3 facet = normalize(mat3(modelMatrix) * aFacet);
        vec3 halfVec = normalize(viewDir + uLightDir);
        float spec = pow(max(dot(facet, halfVec), 0.0), 18.0);
        float shimmer = 0.58 + 0.42 * sin(uTime * 1.9 + aPhase + viewDir.x * 9.0);
        vGlint = clamp(spec * 2.1 * shimmer, 0.0, 1.0);

        vec4 mv = viewMatrix * worldPos;
        gl_Position = projectionMatrix * mv;
        gl_PointSize = aSize * uPixelRatio * (13.0 / max(1.0, -mv.z)) * (0.4 + vGlint * 1.15);
      }
    `,
    fragmentShader: /* glsl */ `
      varying float vGlint;
      void main() {
        if (vGlint < 0.06) discard;
        vec2 p = abs(gl_PointCoord - 0.5) * 2.0;
        float core = 1.0 - length(p);
        float star = max(0.0, 1.0 - (p.x * 2.4 + p.y * 0.55)) + max(0.0, 1.0 - (p.y * 2.4 + p.x * 0.55));
        float shape = clamp(max(core * 1.1, star * 0.55), 0.0, 1.0);
        float alpha = pow(shape, 1.8) * vGlint * 0.85;
        vec3 tint = mix(vec3(0.84, 0.92, 1.0), vec3(1.0, 0.96, 0.86), vGlint * 0.45);
        gl_FragColor = vec4(tint * alpha, alpha);
      }
    `,
  })

  return new THREE.Points(geom, mat)
}

interface BurstFlake {
  age: number
  life: number
  pos: THREE.Vector3
  vel: THREE.Vector3
}

const BURST_COUNT = 64

export interface BuiltSnow {
  moundGroup: THREE.Group
  airGroup: THREE.Group
  triggerCanopyShake: () => void
  setPixelRatio: (dpr: number) => void
  update: (
    dt: number,
    elapsed: number,
    paused: boolean,
    reducedMotion: boolean
  ) => boolean
  dispose: () => void
}

export function buildSnow(options: {
  snowBump: THREE.Texture
  airFlakeCount?: number
}): BuiltSnow {
  const disposables: Array<{ dispose: () => void }> = []
  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item)
    return item
  }

  const moundGroup = new THREE.Group()
  const airGroup = new THREE.Group()

  const moundGeom = track(createSnowMoundGeometry())
  const moundMat = track(
    new THREE.MeshStandardMaterial({
      color: '#dce6ef',
      vertexColors: true,
      bumpMap: options.snowBump,
      bumpScale: 0.022,
      roughness: 0.87,
      metalness: 0.01,
    })
  )
  const moundMesh = new THREE.Mesh(moundGeom, moundMat)
  moundMesh.receiveShadow = true
  moundGroup.add(moundMesh)

  const sparkles = createSnowSparkles(520)
  track(sparkles.geometry)
  track(sparkles.material as THREE.Material)
  moundGroup.add(sparkles)

  // Three-dimensional drifting ambient snowfall animated strictly in the vertex shader.
  const flakeCount = options.airFlakeCount ?? 260
  const flakeOrigins = new Float32Array(flakeCount * 3)
  const flakeParams = new Float32Array(flakeCount * 3) // speed, phase, size
  const flakeAlpha = new Float32Array(flakeCount)

  let seed = 2026
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0
    return seed / 0xffffffff
  }

  const wrapWidth = 15
  const wrapMinY = -1.2
  const wrapMaxY = 7.6
  const wrapHeight = wrapMaxY - wrapMinY

  for (let i = 0; i < flakeCount; i++) {
    const angle = rand() * Math.PI * 2
    const radial = 2.6 + Math.sqrt(rand()) * 6.4
    const depth = (rand() - 0.5) * 2
    const sizeBias = THREE.MathUtils.clamp((radial - 2.6) / 6.4, 0, 1)
    flakeOrigins[i * 3] = Math.cos(angle) * radial
    flakeOrigins[i * 3 + 1] = wrapMinY + rand() * wrapHeight
    flakeOrigins[i * 3 + 2] = Math.sin(angle) * radial

    flakeParams[i * 3] = 0.24 + (1 - sizeBias) * 0.28 + rand() * 0.16
    flakeParams[i * 3 + 1] = rand() * Math.PI * 2 + depth
    flakeParams[i * 3 + 2] = 1.5 + (1 - sizeBias) * 2.8 + rand() * 1.15
    flakeAlpha[i] = 0.18 + (1 - sizeBias) * 0.34
  }

  const airGeom = track(new THREE.BufferGeometry())
  airGeom.setAttribute('position', new THREE.BufferAttribute(flakeOrigins, 3))
  airGeom.setAttribute('aParams', new THREE.BufferAttribute(flakeParams, 3))
  airGeom.setAttribute('aAlpha', new THREE.BufferAttribute(flakeAlpha, 1))

  const airMat = track(
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: 1 },
        uWrapBounds: {
          value: new THREE.Vector3(wrapMinY, wrapHeight, wrapWidth),
        },
      },
      vertexShader: /* glsl */ `
        attribute vec3 aParams;
        attribute float aAlpha;
        uniform float uTime;
        uniform float uPixelRatio;
        uniform vec3 uWrapBounds;
        varying float vAlpha;
        varying float vSoft;

        void main() {
          float speed = aParams.x;
          float phase = aParams.y;
          float size = aParams.z;
          float minY = uWrapBounds.x;
          float height = uWrapBounds.y;

          float rawY = position.y - minY - uTime * speed;
          float cycle = floor(rawY / height);
          float y = minY + mod(rawY, height);
          float swayX = sin(uTime * 0.58 + phase) * 0.28 + cos(cycle * 1.7 + phase) * 0.45;
          float swayZ = cos(uTime * 0.47 + phase * 1.3) * 0.24 + sin(cycle * 2.1 - phase) * 0.45;

          vec3 pos = vec3(position.x + swayX, y, position.z + swayZ);
          vec4 mv = modelViewMatrix * vec4(pos, 1.0);
          float dist = max(1.8, -mv.z);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = size * uPixelRatio * (11.5 / dist);
          float topFade = smoothstep(minY + height, minY + height - 0.9, y);
          float bottomFade = smoothstep(minY, minY + 0.85, y);
          vAlpha = aAlpha * topFade * bottomFade * smoothstep(2.0, 4.0, dist) * smoothstep(22.0, 10.5, dist);
          vSoft = clamp((7.5 - dist) / 4.4, 0.0, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        varying float vAlpha;
        varying float vSoft;

        void main() {
          float d = length(gl_PointCoord - 0.5) * 2.0;
          if (d > 1.0) discard;
          float inner = mix(0.26, 0.0, vSoft);
          float alpha = smoothstep(1.0, inner, d) * vAlpha;
          gl_FragColor = vec4(0.92, 0.95, 0.99, alpha);
        }
      `,
    })
  )
  const airPoints = new THREE.Points(airGeom, airMat)
  airPoints.frustumCulled = false
  airGroup.add(airPoints)

  // Powder burst released from tree tiers whenever the wooden trunk is tapped.
  const burstPos = new Float32Array(BURST_COUNT * 3)
  const burstSize = new Float32Array(BURST_COUNT)
  const burstGeom = track(new THREE.BufferGeometry())
  burstGeom.setAttribute('position', new THREE.BufferAttribute(burstPos, 3))
  burstGeom.setAttribute('aSize', new THREE.BufferAttribute(burstSize, 1))
  const burstMat = track(
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
      },
      vertexShader: /* glsl */ `
        attribute float aSize;
        uniform float uPixelRatio;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = aSize * uPixelRatio * (14.0 / max(1.2, -mv.z));
        }
      `,
      fragmentShader: /* glsl */ `
        void main() {
          float d = length(gl_PointCoord - 0.5) * 2.0;
          if (d > 1.0) discard;
          float a = smoothstep(1.0, 0.15, d) * 0.78;
          gl_FragColor = vec4(0.94, 0.97, 1.0, a);
        }
      `,
    })
  )
  const burstPoints = new THREE.Points(burstGeom, burstMat)
  burstPoints.frustumCulled = false
  moundGroup.add(burstPoints)

  const burstFlakes: BurstFlake[] = Array.from({ length: BURST_COUNT }, () => ({
    age: 10,
    life: 1,
    pos: new THREE.Vector3(),
    vel: new THREE.Vector3(),
  }))
  let burstCursor = 0
  let burstDirty = true
  let snowClock = 0

  return {
    moundGroup,
    airGroup,
    triggerCanopyShake() {
      burstDirty = true
      for (let i = 0; i < 24; i++) {
        const flake = burstFlakes[burstCursor]!
        burstCursor = (burstCursor + 1) % BURST_COUNT
        const contour =
          TIER_CONTOURS[
            1 + Math.floor(Math.random() * (TIER_CONTOURS.length - 1))
          ]!
        const angle = (Math.random() - 0.5) * Math.PI * 1.4
        const radius = contour.outerRadius * (0.72 + Math.random() * 0.28)
        flake.age = 0
        flake.life = 1.15 + Math.random() * 0.75
        flake.pos.set(
          Math.sin(angle) * radius,
          THREE.MathUtils.clamp(
            contour.centerY + contour.halfH * 0.72,
            CANOPY_BOTTOM_Y,
            CANOPY_TOP_Y
          ),
          Math.cos(angle) * radius
        )
        flake.vel.set(
          Math.sin(angle) * (0.18 + Math.random() * 0.24),
          0.12 - Math.random() * 0.18,
          Math.cos(angle) * (0.12 + Math.random() * 0.18)
        )
      }
    },
    setPixelRatio(dpr) {
      const sparkleUniforms = (sparkles.material as THREE.ShaderMaterial)
        .uniforms
      sparkleUniforms.uPixelRatio!.value = dpr
      airMat.uniforms.uPixelRatio!.value = dpr
      burstMat.uniforms.uPixelRatio!.value = dpr
    },
    update(dt, elapsed, paused, reducedMotion) {
      const sparkleUniforms = (sparkles.material as THREE.ShaderMaterial)
        .uniforms
      sparkleUniforms.uTime!.value = reducedMotion ? 0 : elapsed

      const snowActive = !paused && !reducedMotion
      if (snowActive) {
        snowClock += dt
        airMat.uniforms.uTime!.value = snowClock
      }

      let anyBurst = false
      for (let i = 0; i < BURST_COUNT; i++) {
        const flake = burstFlakes[i]!
        if (flake.age >= flake.life || reducedMotion) {
          if (burstSize[i] !== 0) {
            burstSize[i] = 0
            burstDirty = true
          }
          continue
        }
        anyBurst = true
        flake.age += dt
        flake.vel.y -= 1.05 * dt
        flake.vel.x *= Math.exp(-dt * 1.8)
        flake.vel.z *= Math.exp(-dt * 1.8)
        flake.pos.addScaledVector(flake.vel, dt)
        const floorY = sampleSnowHeight(flake.pos.x, flake.pos.z) + 0.015
        if (flake.pos.y < floorY) {
          flake.pos.y = floorY
          flake.vel.set(0, 0, 0)
        }
        const fade = 1 - Math.pow(flake.age / flake.life, 2)
        burstPos[i * 3] = flake.pos.x
        burstPos[i * 3 + 1] = flake.pos.y
        burstPos[i * 3 + 2] = flake.pos.z
        burstSize[i] = (1.6 + (i % 3) * 0.45) * fade
      }
      if (anyBurst || burstDirty) {
        burstDirty = anyBurst
        burstGeom.attributes.position!.needsUpdate = true
        burstGeom.attributes.aSize!.needsUpdate = true
      }
      return snowActive || anyBurst
    },
    dispose() {
      for (const item of disposables) {
        item.dispose()
      }
    },
  }
}
