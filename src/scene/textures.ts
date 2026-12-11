import * as THREE from 'three'

export interface WoodTextureSet {
  map: THREE.CanvasTexture
  roughnessMap: THREE.CanvasTexture
  bumpMap: THREE.CanvasTexture
  dispose: () => void
}

function seededNoise(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0
    return state / 0xffffffff
  }
}

function configureRepeat(
  texture: THREE.CanvasTexture,
  repeatX: number,
  repeatY: number,
  isColor: boolean
) {
  texture.wrapS = THREE.RepeatWrapping
  texture.wrapT = THREE.RepeatWrapping
  texture.repeat.set(repeatX, repeatY)
  texture.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace
  texture.needsUpdate = true
}

/**
 * Generates lathe-turned grain textures wrapped horizontally around cylindrical/lathe profiles.
 */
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
}): WoodTextureSet {
  const width = 256
  const height = 256
  const rand = seededNoise(options.seed)

  const colorCanvas = document.createElement('canvas')
  const roughCanvas = document.createElement('canvas')
  const bumpCanvas = document.createElement('canvas')
  colorCanvas.width = roughCanvas.width = bumpCanvas.width = width
  colorCanvas.height = roughCanvas.height = bumpCanvas.height = height

  const cCtx = colorCanvas.getContext('2d')!
  const rCtx = roughCanvas.getContext('2d')!
  const bCtx = bumpCanvas.getContext('2d')!

  const cImg = cCtx.createImageData(width, height)
  const rImg = rCtx.createImageData(width, height)
  const bImg = bCtx.createImageData(width, height)

  const base = new THREE.Color(options.baseHex)
  const grain = new THREE.Color(options.grainHex)
  const hi = new THREE.Color(options.highlightHex)
  const tmp = new THREE.Color()
  const srgb = { r: 0, g: 0, b: 0 }

  const phaseA = rand() * Math.PI * 2
  const phaseB = rand() * Math.PI * 2
  const rowOffsets = new Float32Array(height)
  for (let i = 0; i < height; i++) {
    rowOffsets[i] = (rand() - 0.5) * 0.16
  }

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const u = (options.vertical ? y : x) / width
      const v = (options.vertical ? x : y) / height

      const wobble =
        Math.sin(u * Math.PI * 2 + phaseA) * 0.032 +
        Math.sin(u * Math.PI * 4 - phaseB) * 0.014
      const ringCoord = (v + wobble) * options.ringDensity * Math.PI * 2
      const ring = 0.5 + 0.5 * Math.sin(ringCoord)
      const fine =
        0.5 + 0.5 * Math.sin(ringCoord * 3.7 + Math.cos(u * Math.PI * 6) * 0.9)
      const micro =
        rowOffsets[(options.vertical ? x : y) % height]! * 0.6 +
        (rand() - 0.5) * 0.045

      const wave = THREE.MathUtils.clamp(
        ring * 0.68 + fine * 0.24 + micro + 0.04,
        0,
        1
      )

      if (wave < 0.5) {
        tmp.copy(grain).lerp(base, wave * 2)
      } else {
        tmp.copy(base).lerp(hi, (wave - 0.5) * 1.45)
      }

      tmp.getRGB(srgb, THREE.SRGBColorSpace)
      const idx = (y * width + x) * 4
      cImg.data[idx] = Math.round(THREE.MathUtils.clamp(srgb.r, 0, 1) * 255)
      cImg.data[idx + 1] = Math.round(THREE.MathUtils.clamp(srgb.g, 0, 1) * 255)
      cImg.data[idx + 2] = Math.round(THREE.MathUtils.clamp(srgb.b, 0, 1) * 255)
      cImg.data[idx + 3] = 255

      const rough = THREE.MathUtils.clamp(
        options.baseRoughness + (0.5 - wave) * options.roughnessSpread,
        0.12,
        0.96
      )
      const rByte = Math.round(rough * 255)
      rImg.data[idx] = rImg.data[idx + 1] = rImg.data[idx + 2] = rByte
      rImg.data[idx + 3] = 255

      const bByte = Math.round(THREE.MathUtils.clamp(wave, 0, 1) * 255)
      bImg.data[idx] = bImg.data[idx + 1] = bImg.data[idx + 2] = bByte
      bImg.data[idx + 3] = 255
    }
  }

  cCtx.putImageData(cImg, 0, 0)
  rCtx.putImageData(rImg, 0, 0)
  bCtx.putImageData(bImg, 0, 0)

  const rx = options.repeatX ?? 2
  const ry = options.repeatY ?? 1
  const map = new THREE.CanvasTexture(colorCanvas)
  const roughnessMap = new THREE.CanvasTexture(roughCanvas)
  const bumpMap = new THREE.CanvasTexture(bumpCanvas)

  configureRepeat(map, rx, ry, true)
  configureRepeat(roughnessMap, rx, ry, false)
  configureRepeat(bumpMap, rx, ry, false)

  return {
    map,
    roughnessMap,
    bumpMap,
    dispose() {
      map.dispose()
      roughnessMap.dispose()
      bumpMap.dispose()
    },
  }
}

/**
 * Generates a tileable soft powdery bump texture for packed snow drifts and ceramic flocking.
 */
export function createSnowBumpTexture(seed = 42): THREE.CanvasTexture {
  const size = 256
  const rand = seededNoise(seed)
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d')!
  const img = ctx.createImageData(size, size)

  const grid = 16
  const lattice = new Float32Array(grid * grid)
  for (let i = 0; i < lattice.length; i++) {
    lattice[i] = rand()
  }

  const sample = (gx: number, gy: number) => {
    const x0 = Math.floor(gx) % grid
    const y0 = Math.floor(gy) % grid
    const x1 = (x0 + 1) % grid
    const y1 = (y0 + 1) % grid
    const fx = gx - Math.floor(gx)
    const fy = gy - Math.floor(gy)
    const sx = fx * fx * (3 - 2 * fx)
    const sy = fy * fy * (3 - 2 * fy)
    const a = lattice[y0 * grid + x0]!
    const b = lattice[y0 * grid + x1]!
    const c = lattice[y1 * grid + x0]!
    const d = lattice[y1 * grid + x1]!
    return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy
  }

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size
      const v = y / size
      const broad = sample(u * grid, v * grid) * 0.55
      const med = sample((u * grid * 2) % grid, (v * grid * 2) % grid) * 0.28
      const grain = rand() * 0.17
      const byte = Math.round(
        THREE.MathUtils.clamp(broad + med + grain, 0, 1) * 255
      )
      const idx = (y * size + x) * 4
      img.data[idx] = img.data[idx + 1] = img.data[idx + 2] = byte
      img.data[idx + 3] = 255
    }
  }

  ctx.putImageData(img, 0, 0)
  const texture = new THREE.CanvasTexture(canvas)
  configureRepeat(texture, 4, 4, false)
  return texture
}

/**
 * Generates an inverse-square style radial halo texture so additive glow never shows hard rings.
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
      const dist = Math.sqrt(dx * dx + dy * dy)
      const falloff = dist >= 1 ? 0 : Math.pow(1 - dist, 2.75)
      const core = dist >= 1 ? 0 : Math.exp(-dist * dist * 11) * 0.72
      const alpha = THREE.MathUtils.clamp(falloff * 0.78 + core, 0, 1)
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
 * Generates a delicate ring sprite for bell chime pulses and unopened gift star invitations.
 */
export function createChimeRingTexture(): THREE.CanvasTexture {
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
      const dist = Math.sqrt(dx * dx + dy * dy)
      const delta = Math.abs(dist - 0.76)
      const alpha = Math.exp(-(delta * delta) / 0.0022)
      const idx = (y * size + x) * 4
      img.data[idx] = 255
      img.data[idx + 1] = 255
      img.data[idx + 2] = 255
      img.data[idx + 3] = Math.round(THREE.MathUtils.clamp(alpha, 0, 1) * 255)
    }
  }

  ctx.putImageData(img, 0, 0)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.needsUpdate = true
  return texture
}

/**
 * Generates a soft translucent disc shadow for grounding the music box base and figurines.
 */
export function createContactShadowTexture(
  innerAlpha = 0.62,
  power = 1.9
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
      const dist = Math.sqrt(dx * dx + dy * dy)
      const alpha = dist >= 1 ? 0 : Math.pow(1 - dist, power) * innerAlpha
      const idx = (y * size + x) * 4
      img.data[idx] = 4
      img.data[idx + 1] = 8
      img.data[idx + 2] = 14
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
 * Generates an etched miniature brushed-brass year plaque texture (used for the 2022 snowman).
 */
export function createBrassPlaqueTexture(label: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = 256
  canvas.height = 96
  const ctx = canvas.getContext('2d')!

  const grad = ctx.createLinearGradient(0, 0, 256, 96)
  grad.addColorStop(0, '#c8a252')
  grad.addColorStop(0.5, '#e6c87e')
  grad.addColorStop(1, '#9d7934')
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, 256, 96)

  ctx.strokeStyle = 'rgba(42, 29, 9, 0.45)'
  ctx.lineWidth = 4
  ctx.strokeRect(8, 8, 240, 80)

  ctx.fillStyle = '#251908'
  ctx.font = '600 50px Georgia, serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(label, 128, 51)

  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.needsUpdate = true
  return texture
}

/**
 * Builds a compact nocturnal studio light-box rendered through PMREMGenerator
 * so blown glass and faceted brass pick up crisp cool/warm highlights with zero external HDR assets.
 */
export function createNocturnalEnvironment(
  renderer: THREE.WebGLRenderer
): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer)
  pmrem.compileEquirectangularShader()

  const envScene = new THREE.Scene()
  envScene.background = new THREE.Color('#091018')

  const panels: Array<{
    pos: [number, number, number]
    rot: [number, number, number]
    size: [number, number]
    color: string
    intensity: number
  }> = [
    // Cool moonlit overhead softbox (upper front-left)
    {
      pos: [-5.5, 6.2, 5.2],
      rot: [0.68, -0.72, 0],
      size: [6.4, 4.4],
      color: '#dcecff',
      intensity: 2.3,
    },
    // Crisp winter rim strip (upper rear-right)
    {
      pos: [6.5, 4.6, -4.5],
      rot: [0.42, 2.25, 0],
      size: [5.2, 3.0],
      color: '#9ccbe8',
      intensity: 1.9,
    },
    // Warm parlor candle bounce card (low front-right)
    {
      pos: [5.4, 1.4, 5.6],
      rot: [-0.15, 0.78, 0],
      size: [4.8, 2.8],
      color: '#ffdfb0',
      intensity: 1.45,
    },
    // Soft fill strip (mid left)
    {
      pos: [-7.0, 2.0, -1.8],
      rot: [0, Math.PI / 2, 0],
      size: [5.4, 2.4],
      color: '#6b94b4',
      intensity: 0.9,
    },
    // Warm lower timber bounce
    {
      pos: [0, -4.8, 0],
      rot: [-Math.PI / 2, 0, 0],
      size: [11, 11],
      color: '#3b2b1e',
      intensity: 0.55,
    },
  ]

  const disposables: Array<{ dispose: () => void }> = []
  for (const panel of panels) {
    const geom = new THREE.PlaneGeometry(panel.size[0], panel.size[1])
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(panel.color).multiplyScalar(panel.intensity),
      side: THREE.DoubleSide,
    })
    const mesh = new THREE.Mesh(geom, mat)
    mesh.position.set(...panel.pos)
    mesh.rotation.set(...panel.rot)
    envScene.add(mesh)
    disposables.push(geom, mat)
  }

  const target = pmrem.fromScene(envScene, 0.045)
  for (const item of disposables) {
    item.dispose()
  }
  pmrem.dispose()
  return target.texture
}
