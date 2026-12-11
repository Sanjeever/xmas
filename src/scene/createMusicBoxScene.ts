import * as THREE from 'three'
import { buildBulbs } from './buildBulbs.ts'
import { buildSnow } from './buildSnow.ts'
import { buildSnowman } from './buildSnowman.ts'
import { buildSnowplow } from './buildSnowplow.ts'
import {
  buildMusicTree,
  STAR_CENTER_Y,
  TRUNK_PIVOT_Y,
  type StarState,
} from './buildTree.ts'
import {
  createChimeRingTexture,
  createGlowSpriteTexture,
  createNocturnalEnvironment,
  createSnowBumpTexture,
} from './textures.ts'

export interface SceneStateSnapshot {
  starState: StarState
  snowPaused: boolean
  snowmanVisible: boolean
  plowStarted: boolean
  idleHint: boolean
  giftFocus: boolean
  giftWaiting: boolean
  reducedMotion: boolean
}

export interface ProjectedPoint {
  x: number
  y: number
  visible: boolean
}

export interface ProjectedAnchors {
  bulbs: ProjectedPoint[]
  star: ProjectedPoint
  trunk: ProjectedPoint
  snowman: ProjectedPoint
}

export interface MusicBoxSceneCallbacks {
  onProject: (anchors: ProjectedAnchors) => void
  onHoverBulb: (index: number) => void
  onDragStateChange: (dragging: boolean) => void
  onContextLost: () => void
  onContextRestored: () => void
}

export interface MusicBoxSceneHandle {
  syncState: (next: SceneStateSnapshot) => void
  triggerBulb: (index: number, velocity?: number) => void
  triggerStarSpark: () => void
  triggerTrunkNudge: () => void
  triggerSnowmanHop: () => void
  setHoveredBulb: (index: number) => void
  getBulbPan: (index: number, fallbackPan: number) => number
  beginDrag: (clientX: number, clientY: number) => void
  moveDrag: (clientX: number, clientY: number) => void
  endDrag: () => void
  setPointerNorm: (nx: number, ny: number) => void
  clearPointerNorm: () => void
  dispose: () => void
}

const MAX_DRAG_YAW = 0.58
const MIN_DRAG_PITCH = -0.05
const MAX_DRAG_PITCH = 0.27
const BASE_PITCH = 0.178
const CAMERA_FOV_DEG = 34
const TARGET_X = 0.16
const TARGET_Y = 1.72

export function createMusicBoxScene(
  canvas: HTMLCanvasElement,
  initialState: SceneStateSnapshot,
  callbacks: MusicBoxSceneCallbacks
): MusicBoxSceneHandle {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: true,
    powerPreference: 'high-performance',
  })
  renderer.setClearColor(0x000000, 0)
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.04
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFShadowMap

  const scene = new THREE.Scene()
  const environment = createNocturnalEnvironment(renderer)
  scene.environment = environment

  const camera = new THREE.PerspectiveCamera(CAMERA_FOV_DEG, 1, 0.1, 50)

  // Three-point nocturnal lighting calibrated for satin lacquer wood, snow drifts, and brass.
  const hemiLight = new THREE.HemisphereLight('#8db2d0', '#3d2d22', 0.56)
  scene.add(hemiLight)

  const keyLight = new THREE.DirectionalLight('#deecfa', 1.18)
  keyLight.position.set(-4.2, 7.6, 5.2)
  keyLight.castShadow = true
  keyLight.shadow.mapSize.set(1024, 1024)
  keyLight.shadow.radius = 4
  keyLight.shadow.camera.near = 1
  keyLight.shadow.camera.far = 18
  keyLight.shadow.camera.left = -3.4
  keyLight.shadow.camera.right = 3.4
  keyLight.shadow.camera.top = 5.6
  keyLight.shadow.camera.bottom = -1.4
  keyLight.shadow.bias = -0.0006
  keyLight.shadow.normalBias = 0.035
  scene.add(keyLight)

  const warmFill = new THREE.DirectionalLight('#ffd9a8', 0.5)
  warmFill.position.set(4.8, 1.9, 5.1)
  scene.add(warmFill)

  const rimLight = new THREE.DirectionalLight('#86badd', 0.72)
  rimLight.position.set(4.6, 5.2, -4.8)
  scene.add(rimLight)

  const snowBump = createSnowBumpTexture(42)
  const glowTexture = createGlowSpriteTexture()
  const ringTexture = createChimeRingTexture()

  const turntable = new THREE.Group()
  scene.add(turntable)

  const tree = buildMusicTree({ snowBump, glowTexture, ringTexture })
  turntable.add(tree.root)

  const bulbs = buildBulbs({
    treeRig: tree.treeRig,
    brassMaterial: tree.brassMaterial,
    glowTexture,
    ringTexture,
  })

  const snow = buildSnow({ snowBump })
  turntable.add(snow.moundGroup)
  scene.add(snow.airGroup)

  const snowman = buildSnowman({ snowBump, brassMaterial: tree.brassMaterial })
  turntable.add(snowman.root)

  const snowplow = buildSnowplow({ snowBump, glowTexture })
  turntable.add(snowplow.root)

  const trunkAnchor = new THREE.Object3D()
  trunkAnchor.position.set(0, 0.38, 0.22)
  tree.treeRig.add(trunkAnchor)

  const starAnchor = new THREE.Object3D()
  starAnchor.position.set(0, STAR_CENTER_Y - TRUNK_PIVOT_Y, 0.1)
  tree.treeRig.add(starAnchor)

  let state: SceneStateSnapshot = { ...initialState }
  let viewportW = 1
  let viewportH = 1
  let baseDistance = 12.8
  let zoomFactor = 1
  let ambientScale = state.giftWaiting ? 0.72 : 1

  let dragging = false
  let dragLastX = 0
  let dragLastY = 0
  let dragYaw = 0
  let dragPitch = 0
  let targetDragYaw = 0
  let targetDragPitch = 0
  let pointerNormX = 0
  let pointerNormY = 0
  let parallaxYaw = 0
  let parallaxPitch = 0
  let contextLost = false
  let disposed = false

  const bulbNdcX = new Float32Array(bulbs.orbAnchors.length)
  const projected: ProjectedAnchors = {
    bulbs: bulbs.orbAnchors.map(() => ({ x: 0, y: 0, visible: false })),
    star: { x: 0, y: 0, visible: false },
    trunk: { x: 0, y: 0, visible: false },
    snowman: { x: 0, y: 0, visible: false },
  }
  const projVec = new THREE.Vector3()

  function resize() {
    const parent = canvas.parentElement
    if (!parent) return
    const rect = parent.getBoundingClientRect()
    viewportW = Math.max(1, rect.width)
    viewportH = Math.max(1, rect.height)
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    renderer.setPixelRatio(dpr)
    renderer.setSize(viewportW, viewportH, false)

    const aspect = viewportW / viewportH
    camera.aspect = aspect
    camera.updateProjectionMatrix()

    const tanHalfV = Math.tan(THREE.MathUtils.degToRad(CAMERA_FOV_DEG * 0.5))
    const visibleSpanV = 2 * tanHalfV
    // Reserve comfortable sky margin for dedications and clean space below the walnut rim for the strip console.
    const distForHeight = 8.95 / visibleSpanV
    const distForWidth = (aspect < 0.85 ? 6.85 : 6.45) / (visibleSpanV * aspect)
    baseDistance = Math.max(distForHeight, distForWidth)
  }

  function projectObject(
    obj: THREE.Object3D,
    out: ProjectedPoint,
    visible = true
  ): number {
    if (!visible) {
      out.visible = false
      return 0
    }
    obj.getWorldPosition(projVec)
    projVec.project(camera)
    out.x = (projVec.x * 0.5 + 0.5) * viewportW
    out.y = (-projVec.y * 0.5 + 0.5) * viewportH
    out.visible = projVec.z >= -1 && projVec.z <= 1
    return projVec.x
  }

  const resizeObserver = new ResizeObserver(resize)
  if (canvas.parentElement) {
    resizeObserver.observe(canvas.parentElement)
  }
  resize()

  const handleContextLost = (event: Event) => {
    event.preventDefault()
    contextLost = true
    callbacks.onContextLost()
  }
  const handleContextRestored = () => {
    contextLost = false
    resize()
    callbacks.onContextRestored()
  }
  canvas.addEventListener('webglcontextlost', handleContextLost)
  canvas.addEventListener('webglcontextrestored', handleContextRestored)

  let rafId: number | null = null
  let lastFrameMs = performance.now()
  let elapsed = 0

  function renderFrame(nowMs: number) {
    if (disposed) return
    rafId = window.requestAnimationFrame(renderFrame)
    if (contextLost || document.hidden) {
      lastFrameMs = nowMs
      return
    }

    const dt = Math.min(Math.max((nowMs - lastFrameMs) / 1000, 0.001), 0.05)
    lastFrameMs = nowMs
    elapsed += dt

    if (!dragging) {
      const returnRate = 1 - Math.exp(-dt * 2.1)
      targetDragYaw *= 1 - returnRate
      targetDragPitch *= 1 - returnRate
    }

    const dragEase = 1 - Math.exp(-dt * (dragging ? 16 : 6.5))
    dragYaw = THREE.MathUtils.lerp(dragYaw, targetDragYaw, dragEase)
    dragPitch = THREE.MathUtils.lerp(dragPitch, targetDragPitch, dragEase)

    const parallaxEase = 1 - Math.exp(-dt * 4.2)
    const pScale = state.reducedMotion ? 0 : 1
    parallaxYaw = THREE.MathUtils.lerp(
      parallaxYaw,
      pointerNormX * 0.055 * pScale,
      parallaxEase
    )
    parallaxPitch = THREE.MathUtils.lerp(
      parallaxPitch,
      pointerNormY * 0.028 * pScale,
      parallaxEase
    )

    const targetZoom = state.giftFocus && !state.reducedMotion ? 0.925 : 1
    zoomFactor = THREE.MathUtils.lerp(
      zoomFactor,
      targetZoom,
      1 - Math.exp(-dt * 2.4)
    )

    const targetAmbient = state.giftWaiting ? 0.7 : 1
    ambientScale = THREE.MathUtils.lerp(
      ambientScale,
      targetAmbient,
      1 - Math.exp(-dt * 3.0)
    )
    hemiLight.intensity = 0.56 * ambientScale
    keyLight.intensity = 1.18 * (0.76 + ambientScale * 0.24)
    warmFill.intensity = 0.5 * ambientScale

    const pitch = THREE.MathUtils.clamp(
      BASE_PITCH + dragPitch + parallaxPitch,
      0.08,
      0.52
    )
    const dist = baseDistance * zoomFactor
    const isPortrait = viewportW / viewportH < 0.85
    const targetShiftX = isPortrait ? 0.3 : TARGET_X
    const targetShiftY = isPortrait ? TARGET_Y + 0.08 : TARGET_Y
    camera.position.set(
      targetShiftX,
      targetShiftY + Math.sin(pitch) * dist,
      Math.cos(pitch) * dist
    )
    camera.lookAt(targetShiftX, targetShiftY, 0)

    turntable.rotation.y = state.reducedMotion ? dragYaw : dragYaw + parallaxYaw

    tree.update(dt, elapsed, state.starState, state.reducedMotion)
    bulbs.update(dt, elapsed, state.idleHint, state.reducedMotion)
    snow.update(dt, elapsed, state.snowPaused, state.reducedMotion)
    snowman.update(dt, elapsed, state.snowmanVisible, state.reducedMotion)
    snowplow.update(
      dt,
      state.plowStarted,
      state.snowPaused,
      state.reducedMotion
    )

    scene.updateMatrixWorld()
    camera.updateMatrixWorld()
    renderer.render(scene, camera)

    for (let i = 0; i < bulbs.orbAnchors.length; i++) {
      bulbNdcX[i] = projectObject(bulbs.orbAnchors[i]!, projected.bulbs[i]!)
    }
    projectObject(starAnchor, projected.star)
    projectObject(trunkAnchor, projected.trunk)
    projectObject(snowman.anchor, projected.snowman, state.snowmanVisible)
    callbacks.onProject(projected)
  }

  const handleVisibility = () => {
    if (!document.hidden) {
      lastFrameMs = performance.now()
    }
  }
  document.addEventListener('visibilitychange', handleVisibility)
  rafId = window.requestAnimationFrame(renderFrame)

  return {
    syncState(next) {
      state = { ...next }
    },
    triggerBulb(index, velocity = 0.9) {
      bulbs.triggerBulb(index, velocity)
      if (state.starState === 'playing') {
        tree.triggerNoteStarBoost()
      }
    },
    triggerStarSpark() {
      tree.triggerStarSpark()
    },
    triggerTrunkNudge() {
      tree.triggerTrunkNudge()
      snow.triggerCanopyShake()
    },
    triggerSnowmanHop() {
      snowman.triggerHop()
    },
    setHoveredBulb(index) {
      bulbs.setHovered(index)
      callbacks.onHoverBulb(index)
    },
    getBulbPan(index, fallbackPan) {
      const ndc = bulbNdcX[index]
      if (
        ndc === undefined ||
        !Number.isFinite(ndc) ||
        Math.abs(dragYaw) < 0.02
      ) {
        return fallbackPan
      }
      return Number(THREE.MathUtils.clamp(ndc * 0.56, -0.58, 0.58).toFixed(3))
    },
    beginDrag(clientX, clientY) {
      dragging = true
      dragLastX = clientX
      dragLastY = clientY
      callbacks.onDragStateChange(true)
    },
    moveDrag(clientX, clientY) {
      if (!dragging) return
      const dx = clientX - dragLastX
      const dy = clientY - dragLastY
      dragLastX = clientX
      dragLastY = clientY
      targetDragYaw = THREE.MathUtils.clamp(
        targetDragYaw + dx * 0.0052,
        -MAX_DRAG_YAW,
        MAX_DRAG_YAW
      )
      targetDragPitch = THREE.MathUtils.clamp(
        targetDragPitch + dy * 0.0032,
        MIN_DRAG_PITCH,
        MAX_DRAG_PITCH
      )
    },
    endDrag() {
      if (!dragging) return
      dragging = false
      callbacks.onDragStateChange(false)
    },
    setPointerNorm(nx, ny) {
      pointerNormX = THREE.MathUtils.clamp(nx, -1, 1)
      pointerNormY = THREE.MathUtils.clamp(ny, -1, 1)
    },
    clearPointerNorm() {
      pointerNormX = 0
      pointerNormY = 0
    },
    dispose() {
      disposed = true
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId)
        rafId = null
      }
      resizeObserver.disconnect()
      document.removeEventListener('visibilitychange', handleVisibility)
      canvas.removeEventListener('webglcontextlost', handleContextLost)
      canvas.removeEventListener('webglcontextrestored', handleContextRestored)
      bulbs.dispose()
      snow.dispose()
      snowman.dispose()
      snowplow.dispose()
      tree.dispose()
      snowBump.dispose()
      glowTexture.dispose()
      ringTexture.dispose()
      environment.dispose()
      renderer.dispose()
    },
  }
}
