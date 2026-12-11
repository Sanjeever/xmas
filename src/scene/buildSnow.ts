import * as THREE from 'three'
import {
  CANOPY_BANDS,
  CANOPY_BOTTOM_Y,
  CANOPY_TOP_Y,
  PLATTER_SNOW_RADIUS,
} from './buildTree.ts'
import {
  createSnowDetailTextures,
  type SurfaceDetailTextures,
} from './textures.ts'

export const PLOW_ORBIT_RADIUS = 1.77

/**
 * Shared heightfield for the sculpted snow drift seated inside the walnut rim.
 * Swells naturally around the flared spruce root and recesses gently along the plow lane.
 */
export function sampleSnowHeight(x: number, z: number): number {
  const r = Math.hypot(x, z)
  const normR = Math.min(r / PLATTER_SNOW_RADIUS, 1)
  const rootMound = 0.215 * Math.exp(-r * r * 1.65)
  const midBank = 0.068 * Math.exp(-Math.pow((r - 0.85) / 0.92, 2))
  const basePlate = 0.062 * (1 - Math.pow(normR, 5.2))
  // Soft pillow tuck right inside the brass bezel lip.
  const rimPillow = 0.022 * Math.exp(-Math.pow((normR - 0.91) / 0.065, 2))

  const laneDist = (r - PLOW_ORBIT_RADIUS) / 0.29
  const laneMask = 1 - 0.72 * Math.exp(-laneDist * laneDist)
  const laneCut = -0.024 * Math.exp(-laneDist * laneDist)
  const bermIn =
    0.011 * Math.exp(-Math.pow((r - (PLOW_ORBIT_RADIUS - 0.28)) / 0.13, 2))

  const edgeFade = Math.max(0, 1 - Math.pow(normR, 3.0))
  const windDrift =
    (0.044 * Math.sin(x * 1.4 + 0.6) * Math.cos(z * 1.25 - 0.45) +
      0.024 * Math.sin(x * 2.5 - z * 1.9 + 1.1) +
      0.032 * Math.max(0, -z / PLATTER_SNOW_RADIUS)) *
    edgeFade *
    laneMask

  return (
    0.014 +
    basePlate +
    rootMound +
    midBank +
    rimPillow +
    laneCut +
    bermIn +
    windDrift
  )
}

function createSnowMoundGeometry(): THREE.BufferGeometry {
  const radialSegs = 96
  const ringSegs = 34
  const positions = new Float32Array((radialSegs + 1) * (ringSegs + 1) * 3)
  const colors = new Float32Array((radialSegs + 1) * (ringSegs + 1) * 3)
  const uvs = new Float32Array((radialSegs + 1) * (ringSegs + 1) * 2)
  const indices: number[] = []

  const crestTint = new THREE.Color('#eef4fa')
  const troughTint = new THREE.Color('#cad9e8')
  const rimShade = new THREE.Color('#92a8be')
  const trunkShade = new THREE.Color('#aebfd2')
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
      const h = sampleSnowHeight(x, z)
      const y = j === ringSegs ? -0.028 : h
      const idx = i * (ringSegs + 1) + j
      positions[idx * 3] = x
      positions[idx * 3 + 1] = y
      positions[idx * 3 + 2] = z
      uvs[idx * 2] = x * 0.4 + 0.5
      uvs[idx * 2 + 1] = z * 0.4 + 0.5

      const rimOcclusion = THREE.MathUtils.smoothstep(frac, 0.87, 1)
      const trunkOcclusion = 1 - THREE.MathUtils.smoothstep(r, 0.16, 0.66)
      const laneShade =
        Math.exp(-Math.pow((r - PLOW_ORBIT_RADIUS) / 0.28, 2)) * 0.28
      const slopeLift = THREE.MathUtils.clamp((h - 0.05) / 0.22, 0, 1)
      vertTint
        .copy(troughTint)
        .lerp(crestTint, 0.58 + slopeLift * 0.42)
        .lerp(rimShade, rimOcclusion * 0.72)
        .lerp(trunkShade, trunkOcclusion * 0.48)
        .lerp(troughTint, laneShade)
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

interface BurstFlake {
  age: number
  life: number
  pos: THREE.Vector3
  vel: THREE.Vector3
}

const BURST_COUNT = 72

export interface BuiltSnow {
  moundGroup: THREE.Group
  airGroup: THREE.Group
  detail: SurfaceDetailTextures
  triggerCanopyShake: () => void
  setPixelRatio: (dpr: number) => void
  setTreeGlow: (level: number) => void
  setHeadlampSpot: (
    x: number,
    z: number,
    dirX: number,
    dirZ: number,
    strength: number
  ) => void
  update: (
    dt: number,
    elapsed: number,
    paused: boolean,
    reducedMotion: boolean
  ) => boolean
  dispose: () => void
}

export function buildSnow(options: {
  airFlakeCount: number
  anisotropy: number
}): BuiltSnow {
  const disposables: Array<{ dispose: () => void }> = []
  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item)
    return item
  }

  const moundGroup = new THREE.Group()
  const airGroup = new THREE.Group()

  const detail = track(createSnowDetailTextures(options.anisotropy))
  const snowUniforms = {
    uKeyDir: { value: new THREE.Vector3(-4.2, 7.8, 5.0).normalize() },
    uRimDir: { value: new THREE.Vector3(5.2, 3.8, -2.6).normalize() },
    uTreeGlow: { value: 0.35 },
    uHeadlampPos: { value: new THREE.Vector2(0, 0) },
    uHeadlampDir: { value: new THREE.Vector2(1, 0) },
    uHeadlampStrength: { value: 0 },
  }

  const moundGeom = track(createSnowMoundGeometry())
  const moundMat = track(
    new THREE.MeshStandardMaterial({
      color: '#dce7f2',
      vertexColors: true,
      normalMap: detail.normalMap,
      normalScale: new THREE.Vector2(0.48, 0.48),
      roughnessMap: detail.roughnessMap,
      roughness: 1,
      metalness: 0.0,
      envMapIntensity: 0.78,
    })
  )

  moundMat.onBeforeCompile = shader => {
    shader.uniforms.uKeyDir = snowUniforms.uKeyDir
    shader.uniforms.uRimDir = snowUniforms.uRimDir
    shader.uniforms.uTreeGlow = snowUniforms.uTreeGlow
    shader.uniforms.uHeadlampPos = snowUniforms.uHeadlampPos
    shader.uniforms.uHeadlampDir = snowUniforms.uHeadlampDir
    shader.uniforms.uHeadlampStrength = snowUniforms.uHeadlampStrength

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        varying vec3 vSnowWorldPos;
        varying vec3 vSnowWorldNormal;
        `
      )
      .replace(
        '#include <worldpos_vertex>',
        /* glsl */ `
        #include <worldpos_vertex>
        vec4 swp = modelMatrix * vec4(transformed, 1.0);
        vSnowWorldPos = swp.xyz;
        vSnowWorldNormal = normalize(mat3(modelMatrix) * objectNormal);
        `
      )

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        uniform vec3 uKeyDir;
        uniform vec3 uRimDir;
        uniform float uTreeGlow;
        uniform vec2 uHeadlampPos;
        uniform vec2 uHeadlampDir;
        uniform float uHeadlampStrength;
        varying vec3 vSnowWorldPos;
        varying vec3 vSnowWorldNormal;

        vec3 snowHash33(vec3 p3) {
          p3 = fract(p3 * vec3(0.1031, 0.1030, 0.0973));
          p3 += dot(p3, p3.yxz + 33.33);
          return fract((p3.xxy + p3.yxx) * p3.zyx);
        }

        float crystalGlint(vec3 worldPos, vec3 viewDir, vec3 lightDir, float scale) {
          vec3 cell = floor(worldPos * scale + viewDir * 0.12);
          vec3 rnd = snowHash33(cell);
          vec3 facet = normalize(vec3((rnd.x - 0.5) * 1.15, 0.72 + rnd.y * 0.55, (rnd.z - 0.5) * 1.15));
          vec3 h = normalize(viewDir + lightDir);
          float spec = pow(max(dot(facet, h), 0.0), 42.0);
          return smoothstep(0.68, 0.99, spec * (0.65 + rnd.z * 0.75));
        }
        `
      )
      .replace(
        '#include <emissivemap_fragment>',
        /* glsl */ `
        #include <emissivemap_fragment>
        vec3 sViewDir = normalize(cameraPosition - vSnowWorldPos);
        vec3 sNorm = normalize(vSnowWorldNormal);

        // Cool subsurface scatter lift on slopes angled away from the key light.
        float keyNdotL = dot(sNorm, uKeyDir);
        float coolWrap = clamp(0.42 - keyNdotL * 0.55, 0.0, 1.0);
        float fresnel = pow(1.0 - max(dot(sNorm, sViewDir), 0.0), 3.2);
        totalEmissiveRadiance += vec3(0.036, 0.062, 0.098) * (coolWrap * 0.65 + fresnel * 0.45);

        // Subtle warm canopy spill resting gently across the inner drift.
        float rad = length(vSnowWorldPos.xz);
        float warmPool = exp(-rad * rad * 0.48) * smoothstep(0.08, 0.52, rad);
        totalEmissiveRadiance += vec3(0.24, 0.15, 0.06) * warmPool * uTreeGlow * 0.24;

        // Soft analytical headlamp pool cast along the plow lane without washing out highlights.
        if (uHeadlampStrength > 0.001) {
          vec2 toFrag = vSnowWorldPos.xz - uHeadlampPos;
          float fwd = dot(toFrag, uHeadlampDir);
          float lat = toFrag.x * (-uHeadlampDir.y) + toFrag.y * uHeadlampDir.x;
          float coneWidth = 0.14 + max(0.0, fwd) * 0.44;
          float fwdMask = smoothstep(-0.04, 0.14, fwd) * (1.0 - smoothstep(0.32, 1.08, fwd));
          float latMask = exp(-pow(lat / coneWidth, 2.0) * 1.9);
          totalEmissiveRadiance += vec3(0.56, 0.42, 0.20) * fwdMask * latMask * uHeadlampStrength * 0.72;
        }

        // View-dependent ice-crystal micro-sparkles across two spatial octaves.
        float glintA = crystalGlint(vSnowWorldPos, sViewDir, uKeyDir, 44.0);
        float glintB = crystalGlint(vSnowWorldPos + 1.7, sViewDir, uRimDir, 68.0);
        vec3 glintTint = mix(vec3(0.75, 0.88, 1.0), vec3(1.0, 0.93, 0.78), glintB);
        totalEmissiveRadiance += glintTint * (glintA * 0.72 + glintB * 0.58) * smoothstep(0.25, 0.95, keyNdotL + 0.55);
        `
      )
  }

  const moundMesh = new THREE.Mesh(moundGeom, moundMat)
  moundMesh.receiveShadow = true
  moundGroup.add(moundMesh)

  // Three-dimensional drifting ambient snowfall animated strictly in the vertex shader.
  const flakeCount = options.airFlakeCount
  const flakeOrigins = new Float32Array(flakeCount * 3)
  const flakeParams = new Float32Array(flakeCount * 3) // speed, phase, size
  const flakeAlpha = new Float32Array(flakeCount)

  let seed = 2026
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0
    return seed / 0x100000000
  }

  const wrapMinY = -0.9
  const wrapMaxY = 7.6
  const wrapHeight = wrapMaxY - wrapMinY

  for (let i = 0; i < flakeCount; i++) {
    const angle = rand() * Math.PI * 2
    const radial = 2.6 + Math.sqrt(rand()) * 6.8
    const sizeBias = THREE.MathUtils.clamp((radial - 2.6) / 6.8, 0, 1)
    flakeOrigins[i * 3] = Math.cos(angle) * radial
    flakeOrigins[i * 3 + 1] = wrapMinY + rand() * wrapHeight
    flakeOrigins[i * 3 + 2] = Math.sin(angle) * radial

    flakeParams[i * 3] = 0.22 + (1 - sizeBias) * 0.28 + rand() * 0.14
    flakeParams[i * 3 + 1] = rand() * Math.PI * 2
    flakeParams[i * 3 + 2] = 1.4 + (1 - sizeBias) * 2.9 + rand() * 1.15
    flakeAlpha[i] = 0.14 + (1 - sizeBias) * 0.34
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
        uWrapBounds: { value: new THREE.Vector2(wrapMinY, wrapHeight) },
      },
      vertexShader: /* glsl */ `
        attribute vec3 aParams;
        attribute float aAlpha;
        uniform float uTime;
        uniform float uPixelRatio;
        uniform vec2 uWrapBounds;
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
          float swayX = sin(uTime * 0.56 + phase) * 0.3 + cos(cycle * 1.7 + phase) * 0.45;
          float swayZ = cos(uTime * 0.45 + phase * 1.3) * 0.26 + sin(cycle * 2.1 - phase) * 0.45;

          vec3 pos = vec3(position.x + swayX, y, position.z + swayZ);
          vec4 mv = modelViewMatrix * vec4(pos, 1.0);
          float dist = max(1.8, -mv.z);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = size * uPixelRatio * (11.5 / dist);
          float topFade = smoothstep(minY + height, minY + height - 0.9, y);
          float bottomFade = smoothstep(minY, minY + 0.85, y);
          vAlpha = aAlpha * topFade * bottomFade * smoothstep(2.0, 4.1, dist) * smoothstep(22.0, 10.5, dist);
          vSoft = clamp((7.6 - dist) / 4.4, 0.0, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        varying float vAlpha;
        varying float vSoft;

        void main() {
          float d = length(gl_PointCoord - 0.5) * 2.0;
          if (d > 1.0) discard;
          float inner = mix(0.24, 0.0, vSoft);
          float alpha = smoothstep(1.0, inner, d) * vAlpha;
          gl_FragColor = vec4(0.92, 0.95, 0.99, alpha);
        }
      `,
    })
  )
  const airPoints = new THREE.Points(airGeom, airMat)
  airPoints.frustumCulled = false
  airGroup.add(airPoints)

  // Powder burst released from spruce boughs when tapping the trunk.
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
        uPixelRatio: { value: 1 },
      },
      vertexShader: /* glsl */ `
        attribute float aSize;
        uniform float uPixelRatio;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = aSize * uPixelRatio * (14.5 / max(1.2, -mv.z));
        }
      `,
      fragmentShader: /* glsl */ `
        void main() {
          float d = length(gl_PointCoord - 0.5) * 2.0;
          if (d > 1.0) discard;
          float a = smoothstep(1.0, 0.14, d) * 0.8;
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
    detail,
    triggerCanopyShake() {
      burstDirty = true
      for (let i = 0; i < 28; i++) {
        const flake = burstFlakes[burstCursor]!
        burstCursor = (burstCursor + 1) % BURST_COUNT
        const band =
          CANOPY_BANDS[
            1 + Math.floor(Math.random() * (CANOPY_BANDS.length - 1))
          ]!
        const angle = Math.random() * Math.PI * 2
        const radius = band.radius * (0.68 + Math.random() * 0.34)
        flake.age = 0
        flake.life = 1.2 + Math.random() * 0.85
        flake.pos.set(
          Math.sin(angle) * radius,
          THREE.MathUtils.clamp(
            band.y + (Math.random() - 0.3) * 0.24,
            CANOPY_BOTTOM_Y,
            CANOPY_TOP_Y
          ),
          Math.cos(angle) * radius
        )
        flake.vel.set(
          Math.sin(angle) * (0.16 + Math.random() * 0.26),
          0.14 - Math.random() * 0.18,
          Math.cos(angle) * (0.16 + Math.random() * 0.26)
        )
      }
    },
    setPixelRatio(dpr) {
      airMat.uniforms.uPixelRatio!.value = dpr
      burstMat.uniforms.uPixelRatio!.value = dpr
    },
    setTreeGlow(level) {
      snowUniforms.uTreeGlow.value =
        0.35 + THREE.MathUtils.clamp(level, 0, 1.5) * 0.55
    },
    setHeadlampSpot(x, z, dirX, dirZ, strength) {
      snowUniforms.uHeadlampPos.value.set(x, z)
      snowUniforms.uHeadlampDir.value.set(dirX, dirZ)
      snowUniforms.uHeadlampStrength.value = strength
    },
    update(dt, _elapsed, paused, reducedMotion) {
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
        flake.vel.y -= 1.02 * dt
        flake.vel.x *= Math.exp(-dt * 1.9)
        flake.vel.z *= Math.exp(-dt * 1.9)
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
        burstSize[i] = (1.7 + (i % 3) * 0.48) * fade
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
