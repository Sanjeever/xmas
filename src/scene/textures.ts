import * as THREE from 'three'

export interface PbrTextureSet {
  map: THREE.CanvasTexture
  normalMap: THREE.DataTexture
  roughnessMap: THREE.CanvasTexture
  dispose: () => void
}

export interface SurfaceDetailTextures {
  normalMap: THREE.DataTexture
  roughnessMap: THREE.CanvasTexture
  dispose: () => void
}

export interface SpruceBranchTextures {
  map: THREE.CanvasTexture
  alphaMap: THREE.CanvasTexture
  normalMap: THREE.DataTexture
  snowMap: THREE.CanvasTexture
  dispose: () => void
}

function createRng(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0
    return state / 0x100000000
  }
}

function hash2D(ix: number, iy: number, seed: number): number {
  let h = (ix * 374761393 + iy * 668265263 + seed * 1442695041) | 0
  h = ((h ^ (h >>> 13)) * 1274126177) | 0
  return ((h ^ (h >>> 16)) >>> 0) / 0x100000000
}

function wrapInt(value: number, period: number): number {
  const m = value % period
  return m < 0 ? m + period : m
}

function tileNoise(
  x: number,
  y: number,
  periodX: number,
  periodY: number,
  seed: number
): number {
  const xi = Math.floor(x)
  const yi = Math.floor(y)
  const fx = x - xi
  const fy = y - yi
  const ux = fx * fx * fx * (fx * (fx * 6 - 15) + 10)
  const uy = fy * fy * fy * (fy * (fy * 6 - 15) + 10)

  const x0 = wrapInt(xi, periodX)
  const x1 = wrapInt(xi + 1, periodX)
  const y0 = wrapInt(yi, periodY)
  const y1 = wrapInt(yi + 1, periodY)

  const a = hash2D(x0, y0, seed)
  const b = hash2D(x1, y0, seed)
  const c = hash2D(x0, y1, seed)
  const d = hash2D(x1, y1, seed)
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy
}

function tileFbm(
  u: number,
  v: number,
  baseX: number,
  baseY: number,
  octaves: number,
  seed: number
): number {
  let sum = 0
  let amp = 0.5
  let norm = 0
  let px = baseX
  let py = baseY
  for (let i = 0; i < octaves; i++) {
    sum += tileNoise(u * px, v * py, px, py, seed + i * 97) * amp
    norm += amp
    amp *= 0.5
    px *= 2
    py *= 2
  }
  return sum / norm
}

function parseHexRgb(hex: string): [number, number, number] {
  const raw = hex.startsWith('#') ? hex.slice(1) : hex
  const num = Number.parseInt(raw, 16)
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255]
}

function mixByte(a: number, b: number, t: number): number {
  const c = t < 0 ? 0 : t > 1 ? 1 : t
  return Math.round(a + (b - a) * c)
}

function clamp01(value: number): number {
  return value < 0 ? 0 : value > 1 ? 1 : value
}

function configureTexture<T extends THREE.Texture>(
  tex: T,
  repeatX: number,
  repeatY: number,
  isColor: boolean,
  anisotropy: number,
  clampEdge = false
): T {
  tex.wrapS = clampEdge ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping
  tex.wrapT = clampEdge ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping
  tex.repeat.set(repeatX, repeatY)
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace
  tex.anisotropy = Math.max(1, anisotropy)
  tex.generateMipmaps = true
  tex.minFilter = THREE.LinearMipmapLinearFilter
  tex.magFilter = THREE.LinearFilter
  tex.needsUpdate = true
  return tex
}

function heightToNormalMap(
  height: Float32Array,
  width: number,
  heightPx: number,
  strength: number,
  repeatX: number,
  repeatY: number,
  anisotropy: number,
  clampEdge = false
): THREE.DataTexture {
  const data = new Uint8Array(width * heightPx * 4)
  const sample = (x: number, y: number): number => {
    const sx = clampEdge
      ? Math.min(width - 1, Math.max(0, x))
      : wrapInt(x, width)
    const sy = clampEdge
      ? Math.min(heightPx - 1, Math.max(0, y))
      : wrapInt(y, heightPx)
    return height[sy * width + sx]!
  }

  for (let y = 0; y < heightPx; y++) {
    for (let x = 0; x < width; x++) {
      const tl = sample(x - 1, y - 1)
      const tc = sample(x, y - 1)
      const tr = sample(x + 1, y - 1)
      const ml = sample(x - 1, y)
      const mr = sample(x + 1, y)
      const bl = sample(x - 1, y + 1)
      const bc = sample(x, y + 1)
      const br = sample(x + 1, y + 1)

      const dx = (tr + 2 * mr + br - (tl + 2 * ml + bl)) * strength
      const dy = (bl + 2 * bc + br - (tl + 2 * tc + tr)) * strength
      const nx = -dx
      // Flip canvas top-down Y into OpenGL tangent-space +Y when flipY is true.
      const ny = dy
      const nz = 1
      const inv = 1 / Math.hypot(nx, ny, nz)

      const idx = (y * width + x) * 4
      data[idx] = Math.round((nx * inv * 0.5 + 0.5) * 255)
      data[idx + 1] = Math.round((ny * inv * 0.5 + 0.5) * 255)
      data[idx + 2] = Math.round((nz * inv * 0.5 + 0.5) * 255)
      data[idx + 3] = 255
    }
  }

  const tex = new THREE.DataTexture(data, width, heightPx, THREE.RGBAFormat)
  tex.flipY = true
  return configureTexture(tex, repeatX, repeatY, false, anisotropy, clampEdge)
}

function createWoodPbr(options: {
  size: number
  darkHex: string
  midHex: string
  lightHex: string
  poreHex: string
  seed: number
  ringDensity: number
  baseRoughness: number
  roughSpread: number
  normalStrength: number
  repeatX: number
  repeatY: number
  anisotropy: number
}): PbrTextureSet {
  const { size } = options
  const colorCanvas = document.createElement('canvas')
  const roughCanvas = document.createElement('canvas')
  colorCanvas.width = roughCanvas.width = size
  colorCanvas.height = roughCanvas.height = size
  const cCtx = colorCanvas.getContext('2d')!
  const rCtx = roughCanvas.getContext('2d')!
  const cImg = cCtx.createImageData(size, size)
  const rImg = rCtx.createImageData(size, size)
  const height = new Float32Array(size * size)

  const dark = parseHexRgb(options.darkHex)
  const mid = parseHexRgb(options.midHex)
  const light = parseHexRgb(options.lightHex)
  const pore = parseHexRgb(options.poreHex)

  for (let y = 0; y < size; y++) {
    const v = y / size
    for (let x = 0; x < size; x++) {
      const u = x / size
      const warpA = tileFbm(u, v, 3, 6, 4, options.seed) - 0.5
      const warpB = tileFbm(u + 0.37, v + 0.19, 6, 12, 3, options.seed + 311)
      const cathedral = Math.sin((u * 2 + warpA * 0.65) * Math.PI * 2) * 0.14
      const ringPhase =
        (v * options.ringDensity + warpA * 1.35 + cathedral) * Math.PI * 2
      const ringRaw = 0.5 + 0.5 * Math.sin(ringPhase)
      const ring = Math.pow(ringRaw, 0.72)
      const fineFiber = tileFbm(u, v, 8, 48, 3, options.seed + 709)
      const poreSample = tileNoise(
        u * 22,
        v * 116 + warpA * 6,
        22,
        116,
        options.seed + 991
      )
      const poreMask = clamp01((0.18 - poreSample) / 0.18)
      const broadTone = 0.86 + warpB * 0.28

      const grainT = clamp01((ring * 0.68 + fineFiber * 0.32) * broadTone)
      let r: number
      let g: number
      let b: number
      if (grainT < 0.5) {
        const k = grainT * 2
        r = mixByte(dark[0], mid[0], k)
        g = mixByte(dark[1], mid[1], k)
        b = mixByte(dark[2], mid[2], k)
      } else {
        const k = (grainT - 0.5) * 2
        r = mixByte(mid[0], light[0], k)
        g = mixByte(mid[1], light[1], k)
        b = mixByte(mid[2], light[2], k)
      }

      if (poreMask > 0) {
        const pm = poreMask * 0.62
        r = mixByte(r, pore[0], pm)
        g = mixByte(g, pore[1], pm)
        b = mixByte(b, pore[2], pm)
      }

      const idx = (y * size + x) * 4
      cImg.data[idx] = r
      cImg.data[idx + 1] = g
      cImg.data[idx + 2] = b
      cImg.data[idx + 3] = 255

      const rough = clamp01(
        options.baseRoughness +
          (0.52 - grainT) * options.roughSpread +
          poreMask * 0.24
      )
      const rByte = Math.round(rough * 255)
      rImg.data[idx] = rImg.data[idx + 1] = rImg.data[idx + 2] = rByte
      rImg.data[idx + 3] = 255

      height[y * size + x] = clamp01(
        ring * 0.35 + fineFiber * 0.45 - poreMask * 0.42
      )
    }
  }

  cCtx.putImageData(cImg, 0, 0)
  rCtx.putImageData(rImg, 0, 0)

  const map = configureTexture(
    new THREE.CanvasTexture(colorCanvas),
    options.repeatX,
    options.repeatY,
    true,
    options.anisotropy
  )
  const roughnessMap = configureTexture(
    new THREE.CanvasTexture(roughCanvas),
    options.repeatX,
    options.repeatY,
    false,
    options.anisotropy
  )
  const normalMap = heightToNormalMap(
    height,
    size,
    size,
    options.normalStrength,
    options.repeatX,
    options.repeatY,
    options.anisotropy
  )

  return {
    map,
    normalMap,
    roughnessMap,
    dispose() {
      map.dispose()
      normalMap.dispose()
      roughnessMap.dispose()
    },
  }
}

/**
 * Generates oiled turned black-walnut textures for the music box plinth.
 */
export function createWalnutWoodTextures(anisotropy = 4): PbrTextureSet {
  return createWoodPbr({
    size: 512,
    darkHex: '#27150a',
    midHex: '#4e2f1a',
    lightHex: '#734a2c',
    poreHex: '#180c05',
    seed: 17,
    ringDensity: 5.5,
    baseRoughness: 0.38,
    roughSpread: 0.2,
    normalStrength: 1.55,
    repeatX: 3,
    repeatY: 1.5,
    anisotropy,
  })
}

/**
 * Generates dark smoked-walnut tabletop textures that subtly ground the plinth.
 */
export function createTabletopTextures(anisotropy = 4): PbrTextureSet {
  return createWoodPbr({
    size: 512,
    darkHex: '#0d1117',
    midHex: '#151b23',
    lightHex: '#1e2630',
    poreHex: '#080b10',
    seed: 63,
    ringDensity: 7,
    baseRoughness: 0.76,
    roughSpread: 0.18,
    normalStrength: 0.9,
    repeatX: 4,
    repeatY: 4,
    anisotropy,
  })
}

/**
 * Generates furrowed vertical conifer bark PBR textures for the lower trunk.
 */
export function createBarkTextures(anisotropy = 4): PbrTextureSet {
  const size = 512
  const colorCanvas = document.createElement('canvas')
  const roughCanvas = document.createElement('canvas')
  colorCanvas.width = roughCanvas.width = size
  colorCanvas.height = roughCanvas.height = size
  const cCtx = colorCanvas.getContext('2d')!
  const rCtx = roughCanvas.getContext('2d')!
  const cImg = cCtx.createImageData(size, size)
  const rImg = rCtx.createImageData(size, size)
  const height = new Float32Array(size * size)

  const crevice = parseHexRgb('#1d120b')
  const plate = parseHexRgb('#4a3020')
  const ridge = parseHexRgb('#6e4e38')
  const lichen = parseHexRgb('#525b4e')

  for (let y = 0; y < size; y++) {
    const v = y / size
    for (let x = 0; x < size; x++) {
      const u = x / size
      const warp = (tileFbm(u, v, 8, 4, 3, 211) - 0.5) * 0.1
      const furrowA = 1 - Math.abs(tileFbm(u + warp, v, 18, 4, 4, 239) * 2 - 1)
      const furrowB =
        1 - Math.abs(tileFbm(u - warp * 0.6, v, 36, 8, 3, 277) * 2 - 1)
      const flakes = tileFbm(u, v, 24, 18, 3, 307)
      const h = clamp01(
        Math.pow(furrowA, 1.8) * 0.58 +
          Math.pow(furrowB, 1.6) * 0.24 +
          flakes * 0.18
      )

      let r: number
      let g: number
      let b: number
      if (h < 0.48) {
        const k = h / 0.48
        r = mixByte(crevice[0], plate[0], k)
        g = mixByte(crevice[1], plate[1], k)
        b = mixByte(crevice[2], plate[2], k)
      } else {
        const k = (h - 0.48) / 0.52
        r = mixByte(plate[0], ridge[0], k)
        g = mixByte(plate[1], ridge[1], k)
        b = mixByte(plate[2], ridge[2], k)
      }

      const moss = clamp01((tileFbm(u, v, 6, 6, 3, 359) - 0.64) * 3.2) * h
      if (moss > 0) {
        r = mixByte(r, lichen[0], moss * 0.42)
        g = mixByte(g, lichen[1], moss * 0.42)
        b = mixByte(b, lichen[2], moss * 0.42)
      }

      const idx = (y * size + x) * 4
      cImg.data[idx] = r
      cImg.data[idx + 1] = g
      cImg.data[idx + 2] = b
      cImg.data[idx + 3] = 255

      const roughByte = Math.round(clamp01(0.95 - h * 0.16) * 255)
      rImg.data[idx] = rImg.data[idx + 1] = rImg.data[idx + 2] = roughByte
      rImg.data[idx + 3] = 255
      height[y * size + x] = h
    }
  }

  cCtx.putImageData(cImg, 0, 0)
  rCtx.putImageData(rImg, 0, 0)

  const map = configureTexture(
    new THREE.CanvasTexture(colorCanvas),
    2,
    1.5,
    true,
    anisotropy
  )
  const roughnessMap = configureTexture(
    new THREE.CanvasTexture(roughCanvas),
    2,
    1.5,
    false,
    anisotropy
  )
  const normalMap = heightToNormalMap(
    height,
    size,
    size,
    3.8,
    2,
    1.5,
    anisotropy
  )

  return {
    map,
    normalMap,
    roughnessMap,
    dispose() {
      map.dispose()
      normalMap.dispose()
      roughnessMap.dispose()
    },
  }
}

/**
 * Generates fine lathe-brushed roughness and tangent-space normals for aged brass hardware.
 */
export function createBrushedBrassTextures(
  anisotropy = 4
): SurfaceDetailTextures {
  const size = 256
  const roughCanvas = document.createElement('canvas')
  roughCanvas.width = roughCanvas.height = size
  const rCtx = roughCanvas.getContext('2d')!
  const rImg = rCtx.createImageData(size, size)
  const height = new Float32Array(size * size)
  const rand = createRng(505)

  const streaks = new Float32Array(size)
  for (let y = 0; y < size; y++) {
    streaks[y] = rand()
  }

  for (let y = 0; y < size; y++) {
    const v = y / size
    const row = streaks[y]!
    for (let x = 0; x < size; x++) {
      const u = x / size
      const fine = tileNoise(u * 4, v * 96, 4, 96, 521)
      const patina = tileFbm(u, v, 5, 5, 3, 563)
      const h = clamp01(row * 0.45 + fine * 0.4 + patina * 0.15)
      const rough = clamp01(0.2 + (1 - h) * 0.15 + (patina - 0.5) * 0.09)
      const byte = Math.round(rough * 255)
      const idx = (y * size + x) * 4
      rImg.data[idx] = rImg.data[idx + 1] = rImg.data[idx + 2] = byte
      rImg.data[idx + 3] = 255
      height[y * size + x] = h
    }
  }

  rCtx.putImageData(rImg, 0, 0)
  const roughnessMap = configureTexture(
    new THREE.CanvasTexture(roughCanvas),
    3,
    1,
    false,
    anisotropy
  )
  const normalMap = heightToNormalMap(
    height,
    size,
    size,
    0.55,
    3,
    1,
    anisotropy
  )

  return {
    normalMap,
    roughnessMap,
    dispose() {
      normalMap.dispose()
      roughnessMap.dispose()
    },
  }
}

/**
 * Generates multi-scale packed-snow wind ripples and powdery micro-grain normals.
 */
export function createSnowDetailTextures(
  anisotropy = 4
): SurfaceDetailTextures {
  const size = 512
  const roughCanvas = document.createElement('canvas')
  roughCanvas.width = roughCanvas.height = size
  const rCtx = roughCanvas.getContext('2d')!
  const rImg = rCtx.createImageData(size, size)
  const height = new Float32Array(size * size)
  const rand = createRng(809)

  for (let y = 0; y < size; y++) {
    const v = y / size
    for (let x = 0; x < size; x++) {
      const u = x / size
      const drift = tileFbm(u, v, 6, 6, 4, 811)
      const clump = tileFbm(u + 0.21, v + 0.43, 20, 20, 3, 829)
      const grain = tileNoise(u * 84, v * 84, 84, 84, 857)
      const micro = rand() * 0.08
      const h = clamp01(drift * 0.54 + clump * 0.26 + grain * 0.14 + micro)
      height[y * size + x] = h

      const rough = clamp01(0.76 + clump * 0.14 + (1 - grain) * 0.07)
      const byte = Math.round(rough * 255)
      const idx = (y * size + x) * 4
      rImg.data[idx] = rImg.data[idx + 1] = rImg.data[idx + 2] = byte
      rImg.data[idx + 3] = 255
    }
  }

  rCtx.putImageData(rImg, 0, 0)
  const roughnessMap = configureTexture(
    new THREE.CanvasTexture(roughCanvas),
    3.5,
    3.5,
    false,
    anisotropy
  )
  const normalMap = heightToNormalMap(
    height,
    size,
    size,
    2.1,
    3.5,
    3.5,
    anisotropy
  )

  return {
    normalMap,
    roughnessMap,
    dispose() {
      normalMap.dispose()
      roughnessMap.dispose()
    },
  }
}

/**
 * Renders a dense layered Norway-spruce sprig card with pre-bled green background,
 * crisp alpha silhouette, per-needle relief normal map, and patchy frost weight map.
 */
export function createSpruceBranchTextures(
  anisotropy = 4
): SpruceBranchTextures {
  const size = 512
  const colorCanvas = document.createElement('canvas')
  const alphaCanvas = document.createElement('canvas')
  const heightCanvas = document.createElement('canvas')
  const snowCanvas = document.createElement('canvas')
  colorCanvas.width =
    alphaCanvas.width =
    heightCanvas.width =
    snowCanvas.width =
      size
  colorCanvas.height =
    alphaCanvas.height =
    heightCanvas.height =
    snowCanvas.height =
      size

  const cCtx = colorCanvas.getContext('2d')!
  const aCtx = alphaCanvas.getContext('2d')!
  const hCtx = heightCanvas.getContext('2d')!
  const sCtx = snowCanvas.getContext('2d')!

  // Pre-fill RGB with deep spruce pigment so mip filtering never pulls black halos across cutouts.
  cCtx.fillStyle = '#18372b'
  cCtx.fillRect(0, 0, size, size)
  aCtx.fillStyle = '#000000'
  aCtx.fillRect(0, 0, size, size)
  hCtx.fillStyle = '#202020'
  hCtx.fillRect(0, 0, size, size)
  sCtx.fillStyle = '#000000'
  sCtx.fillRect(0, 0, size, size)

  const rand = createRng(202612)

  interface TwigSegment {
    x0: number
    y0: number
    cx: number
    cy: number
    x1: number
    y1: number
    width0: number
    width1: number
    needleLen: number
    density: number
    snowBias: number
  }

  const evalQuad = (t: number, p0: number, p1: number, p2: number) => {
    const it = 1 - t
    return it * it * p0 + 2 * it * t * p1 + t * t * p2
  }
  const evalQuadTangent = (t: number, p0: number, p1: number, p2: number) =>
    2 * (1 - t) * (p1 - p0) + 2 * t * (p2 - p1)

  const twigs: TwigSegment[] = [
    // Main central shoot growing upward (top of canvas is tip v = 1).
    {
      x0: 256,
      y0: 494,
      cx: 252,
      cy: 290,
      x1: 256,
      y1: 48,
      width0: 15,
      width1: 3.5,
      needleLen: 60,
      density: 82,
      snowBias: 0.95,
    },
  ]

  const sideSpecs: Array<[number, number, number, number, number]> = [
    // [tOnMain, side, angleOffsetRad, lengthPx, needleLenPx]
    [0.14, -1, 0.96, 178, 50],
    [0.16, 1, 0.94, 174, 50],
    [0.3, -1, 0.84, 198, 52],
    [0.32, 1, 0.86, 194, 52],
    [0.47, -1, 0.74, 174, 49],
    [0.49, 1, 0.75, 172, 49],
    [0.64, -1, 0.65, 134, 45],
    [0.66, 1, 0.66, 130, 45],
    [0.79, -1, 0.56, 90, 40],
    [0.8, 1, 0.56, 88, 40],
  ]

  for (const [t, side, angleOff, len, needleLen] of sideSpecs) {
    const x0 = evalQuad(t, 256, 252, 256)
    const y0 = evalQuad(t, 494, 290, 48)
    const baseAngle = -Math.PI / 2 + side * angleOff
    const curveAngle = baseAngle - side * 0.24
    const cx = x0 + Math.cos(baseAngle) * len * 0.55
    const cy = y0 + Math.sin(baseAngle) * len * 0.55
    const x1 = cx + Math.cos(curveAngle) * len * 0.48
    const y1 = cy + Math.sin(curveAngle) * len * 0.48
    twigs.push({
      x0,
      y0,
      cx,
      cy,
      x1,
      y1,
      width0: 7.5 * (1 - t * 0.48),
      width1: 2.3,
      needleLen,
      density: Math.round(len * 0.3),
      snowBias: 0.58 + t * 0.42,
    })

    // Secondary sub-twiglet on the lower broader forks to build feathered fullness.
    if (len >= 165) {
      for (const subT of [0.38, 0.64]) {
        const sx0 = evalQuad(subT, x0, cx, x1)
        const sy0 = evalQuad(subT, y0, cy, y1)
        const sAngle = curveAngle + side * (subT < 0.5 ? 0.52 : -0.46)
        const sLen = len * (subT < 0.5 ? 0.42 : 0.34)
        twigs.push({
          x0: sx0,
          y0: sy0,
          cx: sx0 + Math.cos(sAngle) * sLen * 0.55,
          cy: sy0 + Math.sin(sAngle) * sLen * 0.55,
          x1: sx0 + Math.cos(sAngle - side * 0.14) * sLen,
          y1: sy0 + Math.sin(sAngle - side * 0.14) * sLen,
          width0: 3.4,
          width1: 1.5,
          needleLen: 36,
          density: 24,
          snowBias: 0.72 + t * 0.28,
        })
      }
    }
  }

  const drawNeedle = (
    x: number,
    y: number,
    angle: number,
    length: number,
    thickness: number,
    layer: 0 | 1 | 2,
    snowWeight: number
  ) => {
    const bend = (rand() - 0.5) * 0.2
    const mx = x + Math.cos(angle + bend * 0.4) * length * 0.54
    const my = y + Math.sin(angle + bend * 0.4) * length * 0.54
    const ex = x + Math.cos(angle + bend) * length
    const ey = y + Math.sin(angle + bend) * length
    const px = -Math.sin(angle) * thickness * 0.5
    const py = Math.cos(angle) * thickness * 0.5

    const trace = (ctx: CanvasRenderingContext2D, expand = 0) => {
      const epx = px * (1 + expand)
      const epy = py * (1 + expand)
      ctx.beginPath()
      ctx.moveTo(x - epx, y - epy)
      ctx.quadraticCurveTo(mx - epx * 0.85, my - epy * 0.85, ex, ey)
      ctx.quadraticCurveTo(mx + epx * 0.85, my + epy * 0.85, x + epx, y + epy)
      ctx.closePath()
    }

    const hueShift = (rand() - 0.5) * 10
    const baseR = layer === 0 ? 11 : layer === 1 ? 20 : 30
    const baseG = layer === 0 ? 29 : layer === 1 ? 51 : 72
    const baseB = layer === 0 ? 23 : layer === 1 ? 39 : 55
    const tipR = Math.round(clamp01((baseR + 18 + hueShift) / 255) * 255)
    const tipG = Math.round(clamp01((baseG + 36 + hueShift) / 255) * 255)
    const tipB = Math.round(clamp01((baseB + 26 + hueShift * 0.6) / 255) * 255)

    const grad = cCtx.createLinearGradient(x, y, ex, ey)
    grad.addColorStop(0, `rgb(${baseR},${baseG},${baseB})`)
    grad.addColorStop(0.68, `rgb(${tipR},${tipG},${tipB})`)
    grad.addColorStop(
      1,
      `rgb(${Math.min(255, tipR + 14)},${Math.min(255, tipG + 18)},${Math.min(255, tipB + 12)})`
    )
    trace(cCtx, 0.16)
    cCtx.fillStyle = grad
    cCtx.fill()

    trace(aCtx, 0.08)
    aCtx.fillStyle = '#ffffff'
    aCtx.fill()

    const hBase = layer === 0 ? 74 : layer === 1 ? 142 : 196
    const hTip = Math.min(255, hBase + 52)
    const hGrad = hCtx.createLinearGradient(x, y, ex, ey)
    hGrad.addColorStop(0, `rgb(${hBase},${hBase},${hBase})`)
    hGrad.addColorStop(0.55, `rgb(${hTip},${hTip},${hTip})`)
    hGrad.addColorStop(1, `rgb(${hBase + 22},${hBase + 22},${hBase + 22})`)
    trace(hCtx, 0)
    hCtx.fillStyle = hGrad
    hCtx.fill()

    if (snowWeight > 0.05) {
      const sw = Math.round(clamp01(snowWeight) * 255)
      const sGrad = sCtx.createLinearGradient(x, y, ex, ey)
      sGrad.addColorStop(0, `rgba(${sw},${sw},${sw},0.18)`)
      sGrad.addColorStop(0.55, `rgba(${sw},${sw},${sw},0.88)`)
      sGrad.addColorStop(1, `rgba(${sw},${sw},${sw},1)`)
      trace(sCtx, 0.18)
      sCtx.fillStyle = sGrad
      sCtx.fill()
    }
  }

  const drawLayer = (layer: 0 | 1 | 2) => {
    for (const twig of twigs) {
      const steps = layer === 1 ? twig.density : Math.round(twig.density * 0.78)
      for (let i = 0; i <= steps; i++) {
        const t = i / steps
        const x = evalQuad(t, twig.x0, twig.cx, twig.x1)
        const y = evalQuad(t, twig.y0, twig.cy, twig.y1)
        const tx = evalQuadTangent(t, twig.x0, twig.cx, twig.x1)
        const ty = evalQuadTangent(t, twig.y0, twig.cy, twig.y1)
        const dir = Math.atan2(ty, tx)
        const taper =
          0.56 + 0.44 * Math.sin(Math.min(1, t * 0.92 + 0.12) * Math.PI)
        const baseLen = twig.needleLen * taper * (0.78 + rand() * 0.44)
        const spread =
          layer === 0
            ? 0.72 + rand() * 0.48
            : layer === 1
              ? 0.48 + rand() * 0.46
              : 0.24 + rand() * 0.42
        const tipBonus = clamp01((t - 0.18) * 1.15)
        const snowWeight =
          layer === 0
            ? 0
            : (layer === 2 ? 0.92 : 0.48) *
              twig.snowBias *
              (0.32 + tipBonus * 0.68) *
              (0.65 + rand() * 0.45)

        for (const side of [-1, 1]) {
          const jitter = (rand() - 0.5) * 0.22
          const thickness =
            (layer === 0 ? 5.6 : layer === 1 ? 4.8 : 4.1) *
            (0.84 + rand() * 0.34)
          drawNeedle(
            x + (rand() - 0.5) * 4,
            y + (rand() - 0.5) * 4,
            dir + side * spread + jitter,
            baseLen * (layer === 2 ? 0.86 : 1),
            thickness,
            layer,
            snowWeight
          )
        }
      }
    }
  }

  // Paint underside dark needles first, then woody twigs, mid foliage, and sunlit crown needles.
  drawLayer(0)

  for (const twig of twigs) {
    const steps = 16
    for (let i = 0; i < steps; i++) {
      const t0 = i / steps
      const t1 = (i + 1) / steps
      const x0 = evalQuad(t0, twig.x0, twig.cx, twig.x1)
      const y0 = evalQuad(t0, twig.y0, twig.cy, twig.y1)
      const x1 = evalQuad(t1, twig.x0, twig.cx, twig.x1)
      const y1 = evalQuad(t1, twig.y0, twig.cy, twig.y1)
      const w = THREE.MathUtils.lerp(twig.width0, twig.width1, t0)
      for (const [ctx, style] of [
        [cCtx, '#4d3320'],
        [aCtx, '#ffffff'],
        [hCtx, '#989898'],
      ] as const) {
        ctx.strokeStyle = style
        ctx.lineWidth = w
        ctx.lineCap = 'round'
        ctx.beginPath()
        ctx.moveTo(x0, y0)
        ctx.lineTo(x1, y1)
        ctx.stroke()
      }
    }
  }

  drawLayer(1)
  drawLayer(2)

  // Soft snow-clump puff stamps biasing tips so frost settles like natural flocked powder.
  for (const twig of twigs) {
    const puffs = Math.max(4, Math.round(twig.density * 0.18))
    for (let i = 0; i < puffs; i++) {
      const t = 0.28 + rand() * 0.72
      const x = evalQuad(t, twig.x0, twig.cx, twig.x1) + (rand() - 0.5) * 44
      const y = evalQuad(t, twig.y0, twig.cy, twig.y1) + (rand() - 0.5) * 32
      const radius = 16 + rand() * 28
      const g = sCtx.createRadialGradient(x, y, 2, x, y, radius)
      const peak = clamp01(0.45 + twig.snowBias * 0.45)
      g.addColorStop(0, `rgba(255,255,255,${peak.toFixed(2)})`)
      g.addColorStop(1, 'rgba(255,255,255,0)')
      sCtx.fillStyle = g
      sCtx.beginPath()
      sCtx.arc(x, y, radius, 0, Math.PI * 2)
      sCtx.fill()
    }
  }

  const hPixels = hCtx.getImageData(0, 0, size, size).data
  const height = new Float32Array(size * size)
  for (let i = 0; i < height.length; i++) {
    height[i] = hPixels[i * 4]! / 255
  }

  const map = configureTexture(
    new THREE.CanvasTexture(colorCanvas),
    1,
    1,
    true,
    anisotropy,
    true
  )
  const alphaMap = configureTexture(
    new THREE.CanvasTexture(alphaCanvas),
    1,
    1,
    false,
    anisotropy,
    true
  )
  const snowMap = configureTexture(
    new THREE.CanvasTexture(snowCanvas),
    1,
    1,
    false,
    anisotropy,
    true
  )
  const normalMap = heightToNormalMap(
    height,
    size,
    size,
    2.6,
    1,
    1,
    anisotropy,
    true
  )

  return {
    map,
    alphaMap,
    normalMap,
    snowMap,
    dispose() {
      map.dispose()
      alphaMap.dispose()
      normalMap.dispose()
      snowMap.dispose()
    },
  }
}

/**
 * Generates herringbone wool-knit PBR textures with cream accent stripes for the snowman attire.
 */
export function createKnitFabricTextures(
  baseHex: string,
  stripeHex: string,
  anisotropy = 4
): PbrTextureSet {
  const size = 256
  const colorCanvas = document.createElement('canvas')
  const roughCanvas = document.createElement('canvas')
  colorCanvas.width = roughCanvas.width = size
  colorCanvas.height = roughCanvas.height = size
  const cCtx = colorCanvas.getContext('2d')!
  const rCtx = roughCanvas.getContext('2d')!
  const cImg = cCtx.createImageData(size, size)
  const rImg = rCtx.createImageData(size, size)
  const height = new Float32Array(size * size)

  const base = parseHexRgb(baseHex)
  const stripe = parseHexRgb(stripeHex)
  const cols = 18
  const rows = 26

  for (let y = 0; y < size; y++) {
    const v = y / size
    const stripeBand =
      Math.abs(v - 0.22) < 0.055 ||
      Math.abs(v - 0.78) < 0.055 ||
      Math.abs(v - 0.295) < 0.014 ||
      Math.abs(v - 0.705) < 0.014
    const rgb = stripeBand ? stripe : base

    for (let x = 0; x < size; x++) {
      const u = x / size
      const cellU = (u * cols) % 1
      const cellV = (v * rows) % 1
      const vShift = Math.abs(cellU - 0.5) * 1.1
      const loopV = (cellV + vShift) % 1
      const ridgeX = Math.sin(cellU * Math.PI)
      const ridgeY = Math.sin(loopV * Math.PI)
      const stitch = Math.pow(clamp01(ridgeX * 0.72 + ridgeY * 0.42), 1.3)
      const fuzz = tileNoise(u * 96, v * 96, 96, 96, 733) * 0.16
      const h = clamp01(stitch * 0.84 + fuzz)
      const shade = 0.62 + h * 0.48

      const idx = (y * size + x) * 4
      cImg.data[idx] = Math.min(255, Math.round(rgb[0] * shade))
      cImg.data[idx + 1] = Math.min(255, Math.round(rgb[1] * shade))
      cImg.data[idx + 2] = Math.min(255, Math.round(rgb[2] * shade))
      cImg.data[idx + 3] = 255

      const roughByte = Math.round(clamp01(0.95 - h * 0.1) * 255)
      rImg.data[idx] = rImg.data[idx + 1] = rImg.data[idx + 2] = roughByte
      rImg.data[idx + 3] = 255
      height[y * size + x] = h
    }
  }

  cCtx.putImageData(cImg, 0, 0)
  rCtx.putImageData(rImg, 0, 0)

  const map = configureTexture(
    new THREE.CanvasTexture(colorCanvas),
    2,
    1,
    true,
    anisotropy
  )
  const roughnessMap = configureTexture(
    new THREE.CanvasTexture(roughCanvas),
    2,
    1,
    false,
    anisotropy
  )
  const normalMap = heightToNormalMap(height, size, size, 2.5, 2, 1, anisotropy)

  return {
    map,
    normalMap,
    roughnessMap,
    dispose() {
      map.dispose()
      normalMap.dispose()
      roughnessMap.dispose()
    },
  }
}

/**
 * Generates a soft translucent tire-rut alpha/tint texture with subtle lug impressions.
 */
export function createPlowTrackTexture(): THREE.CanvasTexture {
  const width = 64
  const height = 128
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')!
  const img = ctx.createImageData(width, height)

  for (let y = 0; y < height; y++) {
    const v = y / height
    const lug =
      0.72 + 0.28 * Math.pow(0.5 + 0.5 * Math.sin(v * Math.PI * 16), 2)
    for (let x = 0; x < width; x++) {
      const u = (x / (width - 1)) * 2 - 1
      const au = Math.abs(u)
      const groove = clamp01(1 - Math.pow(au / 0.78, 2.4))
      const alpha = groove * lug * 0.52
      const idx = (y * width + x) * 4
      img.data[idx] = 88
      img.data[idx + 1] = 114
      img.data[idx + 2] = 140
      img.data[idx + 3] = Math.round(alpha * 255)
    }
  }

  ctx.putImageData(img, 0, 0)
  const tex = new THREE.CanvasTexture(canvas)
  tex.wrapS = THREE.ClampToEdgeWrapping
  tex.wrapT = THREE.RepeatWrapping
  tex.repeat.set(1, 22)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.needsUpdate = true
  return tex
}

/**
 * Generates a high-contrast dark-etched bronze plaque so the miniature 2022 date stays crisp under lighting.
 */
export function createBrassPlaqueTexture(
  label: string,
  anisotropy = 4
): THREE.CanvasTexture {
  const width = 512
  const height = 192
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')!

  const bg = ctx.createLinearGradient(0, 0, width, height)
  bg.addColorStop(0, '#2a1e11')
  bg.addColorStop(0.5, '#1d140b')
  bg.addColorStop(1, '#261a0e')
  ctx.fillStyle = bg
  ctx.fillRect(0, 0, width, height)

  // Subtle horizontal brushed sheen across the recessed bronze face.
  ctx.fillStyle = 'rgba(225, 190, 112, 0.04)'
  for (let y = 0; y < height; y += 3) {
    ctx.fillRect(0, y, width, 1)
  }

  ctx.strokeStyle = '#c8a358'
  ctx.lineWidth = 8
  ctx.strokeRect(12, 12, width - 24, height - 24)
  ctx.strokeStyle = 'rgba(224, 191, 120, 0.45)'
  ctx.lineWidth = 2
  ctx.strokeRect(26, 26, width - 52, height - 52)

  ctx.font = '600 102px Georgia, serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = 'rgba(0, 0, 0, 0.65)'
  ctx.fillText(label, width / 2 + 2, height / 2 + 6)
  ctx.fillStyle = '#e4c57a'
  ctx.fillText(label, width / 2, height / 2 + 3)

  return configureTexture(
    new THREE.CanvasTexture(canvas),
    1,
    1,
    true,
    anisotropy,
    true
  )
}

/**
 * Generates a smooth multi-gaussian radial halo without hard band edges.
 */
export function createGlowSpriteTexture(): THREE.CanvasTexture {
  const size = 128
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d')!
  const img = ctx.createImageData(size, size)
  const half = size / 2

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (x + 0.5 - half) / half
      const dy = (y + 0.5 - half) / half
      const r2 = dx * dx + dy * dy
      const edge = r2 >= 1 ? 0 : Math.pow(1 - Math.sqrt(r2), 2.2)
      const inner = Math.exp(-r2 * 10.5) * 0.72
      const outer = Math.exp(-r2 * 3.1) * 0.34
      const alpha = clamp01(
        (inner + outer) * (r2 >= 1 ? 0 : Math.min(1, edge * 3))
      )
      const idx = (y * size + x) * 4
      img.data[idx] = 255
      img.data[idx + 1] = 255
      img.data[idx + 2] = 255
      img.data[idx + 3] = Math.round(alpha * 255)
    }
  }

  ctx.putImageData(img, 0, 0)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.needsUpdate = true
  return texture
}

/**
 * Generates a soft translucent disc shadow for grounding the music box plinth and tabletop props.
 */
export function createContactShadowTexture(
  innerAlpha = 0.66,
  power = 1.95
): THREE.CanvasTexture {
  const size = 128
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d')!
  const img = ctx.createImageData(size, size)
  const half = size / 2

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (x + 0.5 - half) / half
      const dy = (y + 0.5 - half) / half
      const dist = Math.hypot(dx, dy)
      const alpha = dist >= 1 ? 0 : Math.pow(1 - dist, power) * innerAlpha
      const idx = (y * size + x) * 4
      img.data[idx] = 3
      img.data[idx + 1] = 6
      img.data[idx + 2] = 11
      img.data[idx + 3] = Math.round(alpha * 255)
    }
  }

  ctx.putImageData(img, 0, 0)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.needsUpdate = true
  return texture
}

/**
 * Synthesizes an offline half-float equirectangular HDR nocturnal parlor panorama featuring
 * a mullioned moonlit window, warm hearth bounce, soft bokeh specular accents, and timber ground reflection.
 */
export function createNocturnalEnvironment(
  renderer: THREE.WebGLRenderer
): THREE.Texture {
  const width = 256
  const height = 128
  const data = new Uint16Array(width * height * 4)
  const toHalf = THREE.DataUtils.toHalfFloat

  const bokehSpots: Array<{
    dx: number
    dy: number
    dz: number
    radius: number
    r: number
    g: number
    b: number
  }> = [
    { dx: 0.72, dy: 0.14, dz: 0.68, radius: 0.14, r: 4.8, g: 3.1, b: 1.45 },
    { dx: 0.88, dy: 0.28, dz: 0.38, radius: 0.1, r: 3.6, g: 2.35, b: 1.15 },
    { dx: 0.58, dy: 0.06, dz: -0.81, radius: 0.16, r: 4.2, g: 2.65, b: 1.2 },
    { dx: 0.24, dy: 0.22, dz: -0.94, radius: 0.11, r: 2.2, g: 3.0, b: 3.9 },
    { dx: -0.86, dy: 0.18, dz: -0.47, radius: 0.13, r: 1.85, g: 2.6, b: 3.55 },
    { dx: -0.42, dy: 0.11, dz: 0.9, radius: 0.085, r: 5.4, g: 3.9, b: 2.0 },
    { dx: 0.18, dy: 0.44, dz: 0.88, radius: 0.095, r: 3.9, g: 3.05, b: 1.9 },
    { dx: -0.92, dy: 0.36, dz: 0.16, radius: 0.12, r: 2.6, g: 3.35, b: 4.4 },
    { dx: 0.48, dy: 0.52, dz: -0.71, radius: 0.12, r: 2.8, g: 3.45, b: 4.3 },
    { dx: -0.15, dy: 0.82, dz: 0.55, radius: 0.18, r: 1.5, g: 2.1, b: 2.9 },
  ]
  for (const spot of bokehSpots) {
    const inv = 1 / Math.hypot(spot.dx, spot.dy, spot.dz)
    spot.dx *= inv
    spot.dy *= inv
    spot.dz *= inv
  }

  for (let y = 0; y < height; y++) {
    const v = (y + 0.5) / height
    const phi = (1 - v) * Math.PI
    const sinPhi = Math.sin(phi)
    const dirY = Math.cos(phi)

    for (let x = 0; x < width; x++) {
      const u = (x + 0.5) / width
      const theta = u * Math.PI * 2 - Math.PI
      const dirX = Math.cos(theta) * sinPhi
      const dirZ = Math.sin(theta) * sinPhi

      // Base ambient parlor sphere gradient.
      let r: number
      let g: number
      let b: number
      if (dirY >= 0) {
        const up = Math.pow(dirY, 0.7)
        r = THREE.MathUtils.lerp(0.085, 0.045, up)
        g = THREE.MathUtils.lerp(0.115, 0.072, up)
        b = THREE.MathUtils.lerp(0.155, 0.115, up)
      } else {
        const down = Math.pow(-dirY, 0.65)
        r = THREE.MathUtils.lerp(0.085, 0.11, down)
        g = THREE.MathUtils.lerp(0.075, 0.072, down)
        b = THREE.MathUtils.lerp(0.08, 0.045, down)
      }

      // Cool moonlit mullioned tall window positioned upper front-left.
      const az = Math.atan2(dirZ, dirX)
      const winU = (az - 2.28) / 0.52
      const winV = (dirY - 0.5) / 0.34
      if (Math.abs(winU) < 1.35 && Math.abs(winV) < 1.35) {
        const maskU = 1 - THREE.MathUtils.smoothstep(Math.abs(winU), 0.78, 1.18)
        const maskV = 1 - THREE.MathUtils.smoothstep(Math.abs(winV), 0.78, 1.18)
        const mullionV = THREE.MathUtils.smoothstep(Math.abs(winU), 0.04, 0.11)
        const mullionH = THREE.MathUtils.smoothstep(Math.abs(winV), 0.05, 0.12)
        const windowEnergy = maskU * maskV * (0.28 + 0.72 * mullionV * mullionH)
        const skyGrad = THREE.MathUtils.clamp(winV * 0.5 + 0.5, 0, 1)
        r += windowEnergy * THREE.MathUtils.lerp(2.4, 3.4, skyGrad)
        g += windowEnergy * THREE.MathUtils.lerp(3.1, 4.2, skyGrad)
        b += windowEnergy * THREE.MathUtils.lerp(4.0, 5.4, skyGrad)
      }

      // Broad warm fireside bounce wash from the right parlor wall.
      const hearthDot = Math.max(0, dirX * 0.84 + dirY * 0.16 + dirZ * 0.52)
      const hearth = Math.pow(hearthDot, 4.2)
      r += hearth * 1.45
      g += hearth * 0.88
      b += hearth * 0.42

      // Cool rim arc behind the tree to trace conifer tips and brass edges.
      const rimDot = Math.max(0, dirX * 0.38 + dirY * 0.45 - dirZ * 0.81)
      const rim = Math.pow(rimDot, 6.0)
      r += rim * 1.1
      g += rim * 1.55
      b += rim * 2.15

      // Soft HDR circular bokeh accents for lively reflections inside blown-glass ornaments.
      for (const spot of bokehSpots) {
        const dot = dirX * spot.dx + dirY * spot.dy + dirZ * spot.dz
        const ang = Math.sqrt(Math.max(0, 2 - 2 * dot))
        if (ang < spot.radius * 1.8) {
          const disc =
            1 - THREE.MathUtils.smoothstep(ang, spot.radius * 0.52, spot.radius)
          const halo =
            Math.exp(-(ang * ang) / (spot.radius * spot.radius * 0.75)) * 0.38
          const gain = disc + halo
          r += spot.r * gain
          g += spot.g * gain
          b += spot.b * gain
        }
      }

      const idx = (y * width + x) * 4
      data[idx] = toHalf(r)
      data[idx + 1] = toHalf(g)
      data[idx + 2] = toHalf(b)
      data[idx + 3] = toHalf(1)
    }
  }

  const equirect = new THREE.DataTexture(
    data,
    width,
    height,
    THREE.RGBAFormat,
    THREE.HalfFloatType
  )
  equirect.mapping = THREE.EquirectangularReflectionMapping
  equirect.colorSpace = THREE.LinearSRGBColorSpace
  equirect.magFilter = THREE.LinearFilter
  equirect.minFilter = THREE.LinearFilter
  equirect.needsUpdate = true

  const pmrem = new THREE.PMREMGenerator(renderer)
  pmrem.compileEquirectangularShader()
  const target = pmrem.fromEquirectangular(equirect)
  equirect.dispose()
  pmrem.dispose()
  return target.texture
}

// Temporary compatibility helpers removed as the tree, snow, and bulb builders are rewritten.
export function createTurnedWoodTextures(options: {
  baseHex: string
  grainHex: string
  highlightHex: string
  seed: number
  baseRoughness: number
  roughnessSpread: number
  ringDensity: number
  repeatX?: number
  repeatY?: number
  vertical?: boolean
}): {
  map: THREE.CanvasTexture
  roughnessMap: THREE.CanvasTexture
  bumpMap: THREE.CanvasTexture
  dispose: () => void
} {
  const set = createWoodPbr({
    size: 256,
    darkHex: options.grainHex,
    midHex: options.baseHex,
    lightHex: options.highlightHex,
    poreHex: options.grainHex,
    seed: options.seed,
    ringDensity: options.ringDensity,
    baseRoughness: options.baseRoughness,
    roughSpread: options.roughnessSpread,
    normalStrength: 1.2,
    repeatX: options.repeatX ?? 2,
    repeatY: options.repeatY ?? 1,
    anisotropy: 2,
  })
  return {
    map: set.map,
    roughnessMap: set.roughnessMap,
    bumpMap: set.roughnessMap,
    dispose: set.dispose,
  }
}

export function createSnowBumpTexture(_seed = 42): THREE.CanvasTexture {
  const detail = createSnowDetailTextures(1)
  detail.normalMap.dispose()
  return detail.roughnessMap
}

export function createChimeRingTexture(): THREE.CanvasTexture {
  return createGlowSpriteTexture()
}
