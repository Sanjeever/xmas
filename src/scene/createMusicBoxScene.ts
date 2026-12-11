import * as THREE from 'three'
import { createBloomPipeline } from './bloom.ts'
import { buildBulbs } from './buildBulbs.ts'
import { buildSnow, sampleSnowHeight } from './buildSnow.ts'
import { buildSnowman } from './buildSnowman.ts'
import { buildSnowplow } from './buildSnowplow.ts'
import {
  buildMusicTree,
  PLATTER_BOTTOM_Y,
  STAR_CENTER_Y,
  TRUNK_PIVOT_Y,
  type StarState,
} from './buildTree.ts'
import {
  createFrameBudgetMonitor,
  detectInitialQuality,
  type QualityProfile,
} from './quality.ts'
import {
  createGlowSpriteTexture,
  createNocturnalEnvironment,
  createTabletopTextures,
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
  resetView: () => void
  setPointerNorm: (nx: number, ny: number) => void
  clearPointerNorm: () => void
  dispose: () => void
}

const MIN_ORBIT_PITCH = 0.06
const MAX_ORBIT_PITCH = 0.64
const BASE_PITCH = 0.205
const MAX_YAW_VELOCITY = 5.5
const CAMERA_FOV_DEG = 34
const TARGET_X = 0.08
const TARGET_Y = 1.72
const BACK_FACING_DOT = 0.05
const TWO_PI = Math.PI * 2

function createRoomBackdrop(): {
  mesh: THREE.Mesh
  uniforms: {
    uResolution: { value: THREE.Vector2 }
    uWarmth: { value: number }
    uDitherAmp: { value: number }
  }
  dispose: () => void
} {
  const uniforms = {
    uResolution: { value: new THREE.Vector2(1, 1) },
    uWarmth: { value: 1 },
    uDitherAmp: { value: 0 },
  }
  const geometry = new THREE.SphereGeometry(34, 28, 18)
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    toneMapped: true,
    fog: false,
    uniforms,
    vertexShader: /* glsl */ `
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec2 uResolution;
      uniform float uWarmth;
      uniform float uDitherAmp;

      float interleavedNoise(vec2 p) {
        return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
      }

      void main() {
        vec2 uv = gl_FragCoord.xy / max(uResolution, vec2(1.0));
        float yDown = 1.0 - uv.y;

        // Authored in linear radiance so OutputPass (bloom tiers) and direct canvas output match.
        vec3 zenith = vec3(0.0058, 0.0102, 0.0176);
        vec3 mid = vec3(0.0124, 0.0218, 0.0362);
        vec3 horizon = vec3(0.0215, 0.0332, 0.0495);
        vec3 edge = vec3(0.0032, 0.0058, 0.0102);

        vec3 col = yDown < 0.56
          ? mix(zenith, mid, smoothstep(0.0, 0.56, yDown))
          : mix(mid, horizon, smoothstep(0.56, 1.0, yDown));

        vec2 warmDelta = (uv - vec2(0.5, 0.53)) / vec2(0.48, 0.4);
        float warmGlow = exp(-dot(warmDelta, warmDelta) * 1.95) * 0.036 * uWarmth;
        col += vec3(0.95, 0.64, 0.26) * warmGlow;

        vec2 vigDelta = (uv - vec2(0.5, 0.48)) / vec2(0.88, 0.8);
        float vig = smoothstep(0.38, 1.15, length(vigDelta));
        col = mix(col, edge, vig * 0.86);

        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        gl_FragColor.rgb += (interleavedNoise(gl_FragCoord.xy) - 0.5) * uDitherAmp;
      }
    `,
  })
  const mesh = new THREE.Mesh(geometry, material)
  mesh.frustumCulled = false
  mesh.renderOrder = -10
  return {
    mesh,
    uniforms,
    dispose() {
      geometry.dispose()
      material.dispose()
    },
  }
}

export function createMusicBoxScene(
  canvas: HTMLCanvasElement,
  initialState: SceneStateSnapshot,
  callbacks: MusicBoxSceneCallbacks
): MusicBoxSceneHandle {
  let quality: QualityProfile = detectInitialQuality()

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: quality.antialias,
    alpha: false,
    powerPreference: 'high-performance',
  })
  renderer.setClearColor('#0a1017', 1)
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.04
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFShadowMap
  renderer.shadowMap.autoUpdate = false

  const scene = new THREE.Scene()
  scene.fog = new THREE.FogExp2('#0b1118', 0.032)

  const backdrop = createRoomBackdrop()
  scene.add(backdrop.mesh)

  const environment = createNocturnalEnvironment(renderer)
  scene.environment = environment

  const camera = new THREE.PerspectiveCamera(CAMERA_FOV_DEG, 1, 0.1, 60)

  // Lean nocturnal rig: hemisphere + cool moon key + warm rear-side rim/fill.
  const hemiLight = new THREE.HemisphereLight('#8fb4d4', '#3f2e20', 0.58)
  scene.add(hemiLight)

  const keyLight = new THREE.DirectionalLight('#dfedfc', 1.32)
  keyLight.position.set(-4.2, 7.8, 5.0)
  keyLight.castShadow = true
  keyLight.shadow.mapSize.set(quality.shadowMapSize, quality.shadowMapSize)
  keyLight.shadow.radius = 2.6
  keyLight.shadow.camera.near = 2.0
  keyLight.shadow.camera.far = 16.5
  keyLight.shadow.camera.left = -3.0
  keyLight.shadow.camera.right = 3.0
  keyLight.shadow.camera.top = 5.4
  keyLight.shadow.camera.bottom = -1.2
  keyLight.shadow.bias = -0.0004
  keyLight.shadow.normalBias = 0.018
  scene.add(keyLight)

  const warmRimFill = new THREE.DirectionalLight('#ffd59e', 0.82)
  warmRimFill.position.set(5.2, 3.8, -2.6)
  scene.add(warmRimFill)

  const anisotropy = Math.min(
    quality.anisotropyCap,
    renderer.capabilities.getMaxAnisotropy()
  )

  // Softly vignetted dark tabletop pool that grounds the brass feet without a hard horizon edge.
  const tabletopTex = createTabletopTextures(anisotropy)
  const tabletopGeom = new THREE.CircleGeometry(6.8, 56)
  const tabletopMat = new THREE.MeshStandardMaterial({
    color: '#8f9aa6',
    map: tabletopTex.map,
    normalMap: tabletopTex.normalMap,
    normalScale: new THREE.Vector2(0.14, 0.14),
    roughnessMap: tabletopTex.roughnessMap,
    roughness: 1,
    metalness: 0.02,
    envMapIntensity: 0.32,
    transparent: true,
    depthWrite: false,
  })
  tabletopMat.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        varying vec2 vTableXZ;
        `
      )
      .replace(
        '#include <worldpos_vertex>',
        /* glsl */ `
        #include <worldpos_vertex>
        vTableXZ = (modelMatrix * vec4(transformed, 1.0)).xz;
        `
      )
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        varying vec2 vTableXZ;
        `
      )
      .replace(
        '#include <dithering_fragment>',
        /* glsl */ `
        float tRad = length(vTableXZ);
        float tFade = 1.0 - smoothstep(2.6, 6.6, tRad);
        gl_FragColor.a *= tFade * tFade;
        #include <dithering_fragment>
        `
      )
  }
  const tabletop = new THREE.Mesh(tabletopGeom, tabletopMat)
  tabletop.rotation.x = -Math.PI / 2
  tabletop.position.y = PLATTER_BOTTOM_Y - 0.002
  tabletop.receiveShadow = true
  tabletop.renderOrder = -2
  scene.add(tabletop)

  const glowTexture = createGlowSpriteTexture()

  const stageGroup = new THREE.Group()
  scene.add(stageGroup)

  const tree = buildMusicTree({
    glowTexture,
    sampleSnowHeight,
    branchInstances: quality.branchInstances,
    anisotropy,
    alphaToCoverage: quality.tier === 'high' && renderer.capabilities.isWebGL2,
  })
  stageGroup.add(tree.root)

  const bloom = createBloomPipeline(renderer, scene, camera)

  const bulbs = buildBulbs({
    treeRig: tree.treeRig,
    brassMaterial: tree.brassMaterial,
    glowTexture,
    fairyLightCount: quality.fairyLightCount,
    bloomActive: quality.bloomEnabled,
  })

  const snow = buildSnow({
    airFlakeCount: quality.airFlakeCount,
    anisotropy,
  })
  stageGroup.add(snow.moundGroup)
  scene.add(snow.airGroup)

  const snowman = buildSnowman({
    snowDetail: snow.detail,
    brassMaterial: tree.brassMaterial,
    anisotropy,
  })
  stageGroup.add(snowman.root)

  const snowplow = buildSnowplow({
    snowDetail: snow.detail,
    glowTexture,
    onHeadlampUpdate: snow.setHeadlampSpot,
  })
  stageGroup.add(snowplow.root)

  const trunkAnchor = new THREE.Object3D()
  trunkAnchor.position.set(0, 0.38, 0)
  tree.treeRig.add(trunkAnchor)

  const starAnchor = new THREE.Object3D()
  starAnchor.position.set(0, STAR_CENTER_Y - TRUNK_PIVOT_Y, 0)
  tree.treeRig.add(starAnchor)

  let state: SceneStateSnapshot = { ...initialState }
  let viewportW = 1
  let viewportH = 1
  let activeDpr = 1
  let baseDistance = 12.8
  let zoomFactor = 1
  let ambientScale = state.giftWaiting ? 0.72 : 1

  let dragging = false
  let dragLastX = 0
  let dragLastY = 0
  let dragLastMs = 0
  let orbitYaw = 0
  let orbitPitch = BASE_PITCH
  let targetYaw = 0
  let targetPitch = BASE_PITCH
  let yawVelocity = 0
  let pointerNormX = 0
  let pointerNormY = 0
  let parallaxYaw = 0
  let parallaxPitch = 0
  let contextLost = false
  let disposed = false
  let shadowDirty = true

  const bulbNdcX = new Float32Array(bulbs.orbAnchors.length)
  const projected: ProjectedAnchors = {
    bulbs: bulbs.orbAnchors.map(() => ({ x: 0, y: 0, visible: false })),
    star: { x: 0, y: 0, visible: false },
    trunk: { x: 0, y: 0, visible: false },
    snowman: { x: 0, y: 0, visible: false },
  }
  const projVec = new THREE.Vector3()
  const camDirXZ = new THREE.Vector2()
  const objDirXZ = new THREE.Vector2()

  function applyRendererResolution() {
    activeDpr = Math.min(window.devicePixelRatio || 1, quality.maxDpr)
    renderer.setPixelRatio(activeDpr)
    renderer.setSize(viewportW, viewportH, false)
    backdrop.uniforms.uResolution.value.set(
      viewportW * activeDpr,
      viewportH * activeDpr
    )
    bloom.configure(viewportW, viewportH, activeDpr, quality)
    backdrop.uniforms.uDitherAmp.value = bloom.isEnabled() ? 0 : 1.4 / 255
    bulbs.setBloomActive(bloom.isEnabled())
    bulbs.setPixelRatio(activeDpr)
    snow.setPixelRatio(activeDpr)
  }

  const budgetMonitor = createFrameBudgetMonitor(quality.tier, next => {
    quality = next
    applyRendererResolution()
    shadowDirty = true
    wake()
  })

  function resize() {
    const parent = canvas.parentElement
    if (!parent) return
    const rect = parent.getBoundingClientRect()
    viewportW = Math.max(1, rect.width)
    viewportH = Math.max(1, rect.height)
    applyRendererResolution()

    const aspect = viewportW / viewportH
    camera.aspect = aspect
    camera.updateProjectionMatrix()

    const tanHalfV = Math.tan(THREE.MathUtils.degToRad(CAMERA_FOV_DEG * 0.5))
    const visibleSpanV = 2 * tanHalfV
    const distForHeight = 8.95 / visibleSpanV
    const distForWidth = (aspect < 0.85 ? 6.85 : 6.45) / (visibleSpanV * aspect)
    baseDistance = Math.max(distForHeight, distForWidth)
    wake()
  }

  function projectObject(
    obj: THREE.Object3D,
    out: ProjectedPoint,
    visible = true,
    cullBackSide = false
  ): number {
    if (!visible) {
      out.visible = false
      return 0
    }
    obj.getWorldPosition(projVec)
    if (cullBackSide) {
      const radialLen = Math.hypot(projVec.x, projVec.z)
      if (radialLen > 0.14) {
        objDirXZ.set(projVec.x / radialLen, projVec.z / radialLen)
        if (objDirXZ.dot(camDirXZ) < BACK_FACING_DOT) {
          out.visible = false
          return 0
        }
      }
    }
    projVec.project(camera)
    out.x = (projVec.x * 0.5 + 0.5) * viewportW
    out.y = (-projVec.y * 0.5 + 0.5) * viewportH
    out.visible = projVec.z >= -1 && projVec.z <= 1
    return projVec.x
  }

  let rafId: number | null = null
  let lastFrameMs = performance.now()
  let elapsed = 0

  function wake() {
    if (disposed || contextLost || document.hidden || rafId !== null) return
    lastFrameMs = performance.now()
    budgetMonitor.reset()
    rafId = window.requestAnimationFrame(renderFrame)
  }

  function renderFrame(nowMs: number) {
    rafId = null
    if (disposed || contextLost || document.hidden) return

    const rawDeltaMs = nowMs - lastFrameMs
    lastFrameMs = nowMs
    budgetMonitor.record(rawDeltaMs)

    const dt = Math.min(Math.max(rawDeltaMs / 1000, 0.001), 0.05)
    elapsed += dt

    if (!dragging && !state.reducedMotion && Math.abs(yawVelocity) > 0.0005) {
      targetYaw += yawVelocity * dt
      yawVelocity *= Math.exp(-dt * 4.4)
    } else if (state.reducedMotion) {
      yawVelocity = 0
    }

    const orbitEase = 1 - Math.exp(-dt * (dragging ? 18 : 8.5))
    orbitYaw = THREE.MathUtils.lerp(orbitYaw, targetYaw, orbitEase)
    orbitPitch = THREE.MathUtils.lerp(orbitPitch, targetPitch, orbitEase)

    const parallaxEase = 1 - Math.exp(-dt * 4.2)
    const pScale = state.reducedMotion ? 0 : 1
    const desiredParallaxYaw = -pointerNormX * 0.042 * pScale
    const desiredParallaxPitch = pointerNormY * 0.022 * pScale
    parallaxYaw = THREE.MathUtils.lerp(
      parallaxYaw,
      desiredParallaxYaw,
      parallaxEase
    )
    parallaxPitch = THREE.MathUtils.lerp(
      parallaxPitch,
      desiredParallaxPitch,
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
    hemiLight.intensity = 0.58 * ambientScale
    keyLight.intensity = 1.32 * (0.76 + ambientScale * 0.24)
    warmRimFill.intensity = 0.82 * ambientScale
    backdrop.uniforms.uWarmth.value = ambientScale

    const yaw = state.reducedMotion ? orbitYaw : orbitYaw + parallaxYaw
    const pitch = THREE.MathUtils.clamp(
      orbitPitch + parallaxPitch,
      MIN_ORBIT_PITCH,
      MAX_ORBIT_PITCH
    )
    const dist = baseDistance * zoomFactor
    const isPortrait = viewportW / viewportH < 0.85
    const targetShiftX = isPortrait ? 0.14 : TARGET_X
    const targetShiftY = isPortrait ? TARGET_Y + 0.08 : TARGET_Y
    const horiz = Math.cos(pitch) * dist
    const sinYaw = Math.sin(yaw)
    const cosYaw = Math.cos(yaw)

    camera.position.set(
      targetShiftX + sinYaw * horiz,
      targetShiftY + Math.sin(pitch) * dist,
      cosYaw * horiz
    )
    camera.lookAt(targetShiftX, targetShiftY, 0)
    camDirXZ.set(sinYaw, cosYaw)
    backdrop.mesh.position.copy(camera.position)

    const treeStep = tree.update(
      dt,
      elapsed,
      state.starState,
      state.reducedMotion
    )
    const allowAmbient = !state.snowPaused && !state.reducedMotion
    const bulbsStep = bulbs.update(
      dt,
      elapsed,
      state.idleHint,
      allowAmbient,
      state.reducedMotion
    )
    tree.setInnerWarmth(bulbsStep.totalGlow)
    snow.setTreeGlow(bulbsStep.totalGlow)
    const snowActive = snow.update(
      dt,
      elapsed,
      state.snowPaused,
      state.reducedMotion
    )
    const snowmanStep = snowman.update(
      dt,
      elapsed,
      state.snowmanVisible,
      allowAmbient,
      state.reducedMotion
    )
    const plowStep = snowplow.update(
      dt,
      state.plowStarted,
      state.snowPaused,
      state.reducedMotion
    )

    if (
      shadowDirty ||
      treeStep.shadowDirty ||
      bulbsStep.shadowDirty ||
      snowmanStep.shadowDirty ||
      plowStep.shadowDirty
    ) {
      renderer.shadowMap.needsUpdate = true
      shadowDirty = false
    }

    bloom.render()

    for (let i = 0; i < bulbs.orbAnchors.length; i++) {
      bulbNdcX[i] = projectObject(
        bulbs.orbAnchors[i]!,
        projected.bulbs[i]!,
        true,
        true
      )
    }
    projectObject(starAnchor, projected.star)
    projectObject(trunkAnchor, projected.trunk)
    projectObject(snowman.anchor, projected.snowman, state.snowmanVisible, true)
    callbacks.onProject(projected)

    const cameraMoving =
      dragging ||
      Math.abs(yawVelocity) > 0.0008 ||
      Math.abs(orbitYaw - targetYaw) > 0.0005 ||
      Math.abs(orbitPitch - targetPitch) > 0.0005 ||
      Math.abs(parallaxYaw - desiredParallaxYaw) > 0.0004 ||
      Math.abs(parallaxPitch - desiredParallaxPitch) > 0.0004 ||
      Math.abs(zoomFactor - targetZoom) > 0.0005 ||
      Math.abs(ambientScale - targetAmbient) > 0.001

    if (
      cameraMoving ||
      treeStep.active ||
      bulbsStep.active ||
      snowActive ||
      snowmanStep.active ||
      plowStep.active
    ) {
      rafId = window.requestAnimationFrame(renderFrame)
    }
  }

  const resizeObserver = new ResizeObserver(resize)
  if (canvas.parentElement) {
    resizeObserver.observe(canvas.parentElement)
  }

  const handleContextLost = (event: Event) => {
    event.preventDefault()
    contextLost = true
    if (rafId !== null) {
      window.cancelAnimationFrame(rafId)
      rafId = null
    }
    callbacks.onContextLost()
  }
  const handleContextRestored = () => {
    contextLost = false
    shadowDirty = true
    resize()
    callbacks.onContextRestored()
  }
  canvas.addEventListener('webglcontextlost', handleContextLost)
  canvas.addEventListener('webglcontextrestored', handleContextRestored)

  const handleVisibility = () => {
    if (!document.hidden) {
      wake()
    } else if (rafId !== null) {
      window.cancelAnimationFrame(rafId)
      rafId = null
    }
  }
  document.addEventListener('visibilitychange', handleVisibility)
  resize()

  return {
    syncState(next) {
      state = { ...next }
      wake()
    },
    triggerBulb(index, velocity = 0.9) {
      bulbs.triggerBulb(index, velocity)
      if (state.starState === 'playing') {
        tree.triggerNoteStarBoost()
      }
      wake()
    },
    triggerStarSpark() {
      tree.triggerStarSpark()
      wake()
    },
    triggerTrunkNudge() {
      tree.triggerTrunkNudge()
      snow.triggerCanopyShake()
      shadowDirty = true
      wake()
    },
    triggerSnowmanHop() {
      snowman.triggerHop()
      shadowDirty = true
      wake()
    },
    setHoveredBulb(index) {
      bulbs.setHovered(index)
      callbacks.onHoverBulb(index)
      wake()
    },
    getBulbPan(index, fallbackPan) {
      const ndc = bulbNdcX[index]
      if (
        ndc === undefined ||
        !Number.isFinite(ndc) ||
        (Math.abs(Math.sin(orbitYaw)) < 0.02 && Math.cos(orbitYaw) > 0)
      ) {
        return fallbackPan
      }
      return Number(THREE.MathUtils.clamp(ndc * 0.56, -0.58, 0.58).toFixed(3))
    },
    beginDrag(clientX, clientY) {
      dragging = true
      dragLastX = clientX
      dragLastY = clientY
      dragLastMs = performance.now()
      yawVelocity = 0
      callbacks.onDragStateChange(true)
      wake()
    },
    moveDrag(clientX, clientY) {
      if (!dragging) return
      const now = performance.now()
      const dx = clientX - dragLastX
      const dy = clientY - dragLastY
      const segDt = Math.max((now - dragLastMs) / 1000, 0.008)
      dragLastX = clientX
      dragLastY = clientY
      dragLastMs = now

      const deltaYaw = -dx * 0.0062
      targetYaw += deltaYaw
      targetPitch = THREE.MathUtils.clamp(
        targetPitch + dy * 0.0042,
        MIN_ORBIT_PITCH,
        MAX_ORBIT_PITCH
      )
      const instantVel = THREE.MathUtils.clamp(
        deltaYaw / segDt,
        -MAX_YAW_VELOCITY,
        MAX_YAW_VELOCITY
      )
      yawVelocity = THREE.MathUtils.lerp(yawVelocity, instantVel, 0.45)
      wake()
    },
    endDrag() {
      if (!dragging) return
      dragging = false
      if (performance.now() - dragLastMs > 90) {
        yawVelocity = 0
      }
      callbacks.onDragStateChange(false)
      wake()
    },
    resetView() {
      targetYaw = Math.round(orbitYaw / TWO_PI) * TWO_PI
      targetPitch = BASE_PITCH
      yawVelocity = 0
      wake()
    },
    setPointerNorm(nx, ny) {
      pointerNormX = THREE.MathUtils.clamp(nx, -1, 1)
      pointerNormY = THREE.MathUtils.clamp(ny, -1, 1)
      wake()
    },
    clearPointerNorm() {
      pointerNormX = 0
      pointerNormY = 0
      wake()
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
      bloom.dispose()
      bulbs.dispose()
      snow.dispose()
      snowman.dispose()
      snowplow.dispose()
      tree.dispose()
      backdrop.dispose()
      tabletopTex.dispose()
      tabletopGeom.dispose()
      tabletopMat.dispose()
      glowTexture.dispose()
      environment.dispose()
      renderer.dispose()
    },
  }
}
