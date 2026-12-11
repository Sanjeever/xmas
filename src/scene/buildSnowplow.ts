import * as THREE from 'three'
import { PLOW_ORBIT_RADIUS, sampleSnowHeight } from './buildSnow.ts'
import { createContactShadowTexture } from './textures.ts'

const START_ANGLE = Math.PI * 0.96
const DROP_ANGLE = Math.PI * 0.16
const END_ANGLE = Math.PI * -0.02
const PASS_DURATION = 7.6
const TRACK_SEGMENTS = 72
const WHEEL_HALF_SPAN = 0.095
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
    positions[base * 3 + 1] = sampleSnowHeight(xIn, zIn) + 0.006
    positions[base * 3 + 2] = zIn
    positions[(base + 1) * 3] = xOut
    positions[(base + 1) * 3 + 1] = sampleSnowHeight(xOut, zOut) + 0.006
    positions[(base + 1) * 3 + 2] = zOut
  }

  for (let i = 0; i < TRACK_SEGMENTS; i++) {
    const a = i * 2
    const b = a + 1
    const c = a + 2
    const d = a + 3
    // Outward +Y winding as angle decreases from START_ANGLE toward END_ANGLE.
    indices.push(a, b, c, b, d, c)
  }

  const geom = new THREE.BufferGeometry()
  geom.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  geom.setIndex(indices)
  geom.setDrawRange(0, 0)
  geom.computeVertexNormals()
  return geom
}

function createCurvedBladeGeometry(): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape()
  shape.moveTo(0, 0)
  shape.quadraticCurveTo(0.055, 0.045, 0.025, 0.115)
  shape.lineTo(0.045, 0.12)
  shape.quadraticCurveTo(0.078, 0.042, 0.018, -0.01)
  shape.closePath()

  const geom = new THREE.ExtrudeGeometry(shape, {
    depth: 0.27,
    bevelEnabled: true,
    bevelThickness: 0.006,
    bevelSize: 0.005,
    bevelSegments: 2,
  })
  geom.translate(0, 0, -0.135)
  geom.computeVertexNormals()
  return geom
}

function createSnowMoundCluster(
  material: THREE.Material,
  disposables: Array<{ dispose: () => void }>
): THREE.Group {
  const cluster = new THREE.Group()
  const puffs: Array<[number, number, number, number, number, number]> = [
    [0, 0.036, 0, 0.075, 0.052, 0.11],
    [0.032, 0.026, -0.055, 0.056, 0.038, 0.068],
    [0.028, 0.028, 0.058, 0.054, 0.04, 0.066],
    [-0.018, 0.048, 0.014, 0.048, 0.04, 0.064],
  ]
  for (const [x, y, z, sx, sy, sz] of puffs) {
    const geom = new THREE.SphereGeometry(1, 14, 10)
    disposables.push(geom)
    const mesh = new THREE.Mesh(geom, material)
    mesh.position.set(x, y, z)
    mesh.scale.set(sx, sy, sz)
    mesh.castShadow = true
    mesh.receiveShadow = true
    cluster.add(mesh)
  }
  return cluster
}

/**
 * Vintage painted-tinplate miniature red snowplow that circles the front rim of the
 * snow platter once playback finishes, sweeping warm headlamp light and leaving twin ruts.
 */
export function buildSnowplow(options: {
  snowBump: THREE.Texture
  glowTexture: THREE.Texture
}): BuiltSnowplow {
  const disposables: Array<{ dispose: () => void }> = []
  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item)
    return item
  }

  const root = new THREE.Group()

  // Twin recessed shadow tracks revealed gradually behind the truck tires.
  const trackMat = track(
    new THREE.MeshBasicMaterial({
      color: '#6e8499',
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    })
  )
  const innerTrackGeom = track(
    createTrackArcGeometry(PLOW_ORBIT_RADIUS - WHEEL_HALF_SPAN, 0.022)
  )
  const outerTrackGeom = track(
    createTrackArcGeometry(PLOW_ORBIT_RADIUS + WHEEL_HALF_SPAN, 0.022)
  )
  root.add(
    new THREE.Mesh(innerTrackGeom, trackMat),
    new THREE.Mesh(outerTrackGeom, trackMat)
  )

  const snowHeapMat = track(
    new THREE.MeshStandardMaterial({
      color: '#e5edf4',
      bumpMap: options.snowBump,
      bumpScale: 0.01,
      roughness: 0.88,
    })
  )

  // Persistent snowdrift left near the right rim after the plow drops its load.
  const droppedDrift = createSnowMoundCluster(snowHeapMat, disposables)
  const dropFrontAngle = DROP_ANGLE - 0.165
  const dropX = Math.cos(dropFrontAngle) * (PLOW_ORBIT_RADIUS + 0.03)
  const dropZ = Math.sin(dropFrontAngle) * (PLOW_ORBIT_RADIUS + 0.03)
  droppedDrift.position.set(
    dropX,
    sampleSnowHeight(dropX, dropZ) - 0.005,
    dropZ
  )
  droppedDrift.rotation.y = Math.PI / 2 - dropFrontAngle
  droppedDrift.scale.setScalar(0.001)
  droppedDrift.visible = false
  root.add(droppedDrift)

  // Miniature truck oriented along local +X.
  const truck = new THREE.Group()
  truck.visible = false
  root.add(truck)

  const shadowTex = track(createContactShadowTexture(0.56, 2.0))
  const truckShadow = new THREE.Mesh(
    track(new THREE.PlaneGeometry(0.62, 0.34)),
    track(
      new THREE.MeshBasicMaterial({
        map: shadowTex,
        transparent: true,
        depthWrite: false,
      })
    )
  )
  truckShadow.rotation.x = -Math.PI / 2
  truckShadow.position.set(0.02, 0.008, 0)
  truck.add(truckShadow)

  const chassisMat = track(
    new THREE.MeshStandardMaterial({ color: '#24303a', roughness: 0.72 })
  )
  const bedMat = track(
    new THREE.MeshPhysicalMaterial({
      color: '#9a3933',
      roughness: 0.36,
      clearcoat: 0.55,
    })
  )
  const cabMat = track(
    new THREE.MeshPhysicalMaterial({
      color: '#c44e42',
      roughness: 0.32,
      clearcoat: 0.65,
    })
  )
  const glassMat = track(
    new THREE.MeshPhysicalMaterial({
      color: '#b8d7dc',
      emissive: '#3e5c66',
      emissiveIntensity: 0.25,
      roughness: 0.16,
      clearcoat: 1,
    })
  )
  const steelMat = track(
    new THREE.MeshStandardMaterial({
      color: '#bac8cf',
      metalness: 0.72,
      roughness: 0.32,
    })
  )
  const tireMat = track(
    new THREE.MeshStandardMaterial({ color: '#1a242c', roughness: 0.88 })
  )
  const hubMat = track(
    new THREE.MeshStandardMaterial({
      color: '#a8b6bd',
      metalness: 0.65,
      roughness: 0.35,
    })
  )
  const lampMat = track(new THREE.MeshBasicMaterial({ color: '#ffebb0' }))
  const beaconMat = track(
    new THREE.MeshStandardMaterial({
      color: '#efb95e',
      emissive: '#f2b64e',
      emissiveIntensity: 0.9,
      roughness: 0.25,
    })
  )

  const chassis = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.42, 0.042, 0.18)),
    chassisMat
  )
  chassis.position.set(-0.02, 0.072, 0)
  chassis.castShadow = true
  truck.add(chassis)

  const bed = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.17, 0.088, 0.19)),
    bedMat
  )
  bed.position.set(-0.145, 0.128, 0)
  bed.castShadow = true
  truck.add(bed)

  const bedSnow = new THREE.Mesh(
    track(new THREE.SphereGeometry(0.082, 14, 10)),
    snowHeapMat
  )
  bedSnow.scale.set(0.95, 0.34, 0.96)
  bedSnow.position.set(-0.145, 0.175, 0)
  truck.add(bedSnow)

  const cabLower = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.24, 0.095, 0.195)),
    cabMat
  )
  cabLower.position.set(0.055, 0.132, 0)
  cabLower.castShadow = true
  truck.add(cabLower)

  const cabTop = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.165, 0.088, 0.185)),
    cabMat
  )
  cabTop.position.set(0.02, 0.215, 0)
  cabTop.castShadow = true
  truck.add(cabTop)

  const roofSnow = new THREE.Mesh(
    track(new THREE.SphereGeometry(0.09, 14, 10)),
    snowHeapMat
  )
  roofSnow.scale.set(0.96, 0.22, 1.02)
  roofSnow.position.set(0.02, 0.262, 0)
  truck.add(roofSnow)

  const beacon = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.018, 0.022, 0.026, 12)),
    beaconMat
  )
  beacon.position.set(-0.01, 0.285, 0)
  truck.add(beacon)

  const windshield = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.171, 0.06, 0.148)),
    glassMat
  )
  windshield.position.set(0.025, 0.215, 0)
  truck.add(windshield)

  const sideWindows = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.125, 0.058, 0.191)),
    glassMat
  )
  sideWindows.position.set(0.018, 0.215, 0)
  truck.add(sideWindows)

  // Curved steel plow blade supported by twin angled struts.
  const strutGeom = track(new THREE.CylinderGeometry(0.008, 0.008, 0.11, 8))
  for (const side of [-0.065, 0.065]) {
    const strut = new THREE.Mesh(strutGeom, steelMat)
    strut.position.set(0.2, 0.072, side)
    strut.rotation.z = Math.PI * 0.44
    truck.add(strut)
  }
  const blade = new THREE.Mesh(track(createCurvedBladeGeometry()), steelMat)
  blade.position.set(0.225, 0.024, 0)
  blade.rotation.y = -0.16
  blade.castShadow = true
  truck.add(blade)

  // Growing snow load tumbled ahead of the curved blade.
  const pushedLoad = createSnowMoundCluster(snowHeapMat, disposables)
  pushedLoad.position.set(0.305, 0.004, 0.015)
  pushedLoad.scale.setScalar(0.1)
  truck.add(pushedLoad)

  // Warm twin headlights with translucent beam cones and one dynamic ground pool light.
  const lampGeom = track(new THREE.SphereGeometry(0.018, 10, 8))
  const beamGeom = track(new THREE.ConeGeometry(0.11, 0.48, 14, 1, true))
  const beamMat = track(
    new THREE.MeshBasicMaterial({
      color: '#ffe5a3',
      transparent: true,
      opacity: 0.16,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
  )
  const lampGlowMat = track(
    new THREE.SpriteMaterial({
      map: options.glowTexture,
      color: '#ffe39a',
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  )
  for (const side of [-0.064, 0.064]) {
    const lamp = new THREE.Mesh(lampGeom, lampMat)
    lamp.position.set(0.176, 0.132, side)
    truck.add(lamp)

    const glow = new THREE.Sprite(lampGlowMat)
    glow.position.set(0.192, 0.132, side)
    glow.scale.setScalar(0.13)
    truck.add(glow)

    const beam = new THREE.Mesh(beamGeom, beamMat)
    beam.position.set(0.41, 0.092, side * 1.15)
    beam.rotation.z = Math.PI * 0.56
    truck.add(beam)
  }
  const headlampLight = new THREE.PointLight('#ffe29c', 0, 1.35, 2)
  headlampLight.position.set(0.34, 0.16, 0)
  truck.add(headlampLight)

  // Four wheels rotated accurately from arc displacement.
  const wheels: THREE.Group[] = []
  const tireGeom = track(
    new THREE.CylinderGeometry(WHEEL_RADIUS, WHEEL_RADIUS, 0.042, 18)
  )
  const hubGeom = track(
    new THREE.CylinderGeometry(
      WHEEL_RADIUS * 0.52,
      WHEEL_RADIUS * 0.52,
      0.046,
      12
    )
  )
  for (const x of [-0.12, 0.11]) {
    for (const z of [-WHEEL_HALF_SPAN, WHEEL_HALF_SPAN]) {
      const wheel = new THREE.Group()
      wheel.position.set(x, WHEEL_RADIUS, z)
      const tire = new THREE.Mesh(tireGeom, tireMat)
      tire.rotation.x = Math.PI / 2
      tire.castShadow = true
      const hub = new THREE.Mesh(hubGeom, hubMat)
      hub.rotation.x = Math.PI / 2
      wheel.add(tire, hub)
      truck.add(wheel)
      wheels.push(wheel)
    }
  }

  let progressTime = 0
  let prevAngle = START_ANGLE
  let finished = false
  let wasStarted = false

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
      // Brief pause while depositing the piled snowdrift.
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
        headlampLight.intensity = 0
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
        headlampLight.intensity = 0
        return { active: false, shadowDirty: false }
      }

      if (!paused) {
        progressTime += dt
      }

      const t = Math.min(progressTime / PASS_DURATION, 1)
      if (t >= 1) {
        finished = true
        truck.visible = false
        headlampLight.intensity = 0
        droppedDrift.visible = true
        droppedDrift.scale.setScalar(1.06)
        innerTrackGeom.setDrawRange(0, TRACK_SEGMENTS * 6)
        outerTrackGeom.setDrawRange(0, TRACK_SEGMENTS * 6)
        return { active: false, shadowDirty: true }
      }

      const angle = evalAngle(t)
      const x = Math.cos(angle) * PLOW_ORBIT_RADIUS
      const z = Math.sin(angle) * PLOW_ORBIT_RADIUS
      const y = sampleSnowHeight(x, z)

      truck.visible = true
      truck.position.set(x, y, z)
      truck.rotation.y = Math.PI / 2 - angle

      // Scale smoothly in and out as the plow rounds the left and right edges of the platter.
      const fadeIn = THREE.MathUtils.smoothstep(t, 0, 0.065)
      const fadeOut = 1 - THREE.MathUtils.smoothstep(t, 0.91, 1)
      const envelope = fadeIn * fadeOut
      truck.scale.setScalar(0.72 + envelope * 0.28)
      headlampLight.intensity = envelope * 1.15
      beaconMat.emissiveIntensity = 0.55 + 0.55 * Math.sin(progressTime * 11)

      const arcDelta = (prevAngle - angle) * PLOW_ORBIT_RADIUS
      prevAngle = angle
      for (const wheel of wheels) {
        wheel.rotation.z -= arcDelta / WHEEL_RADIUS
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
        const loadScale = THREE.MathUtils.lerp(0.14, 1.08, t / 0.76)
        pushedLoad.visible = true
        pushedLoad.scale.setScalar(loadScale)
      } else if (t < 0.84) {
        const k = (t - 0.76) / 0.08
        pushedLoad.scale.setScalar(
          Math.max(0.001, THREE.MathUtils.lerp(1.08, 0.001, k))
        )
        pushedLoad.visible = k < 0.95
        droppedDrift.visible = true
        droppedDrift.scale.setScalar(THREE.MathUtils.lerp(0.05, 1.06, k))
      } else {
        pushedLoad.visible = false
        droppedDrift.visible = true
        droppedDrift.scale.setScalar(1.06)
      }
      return { active: !paused, shadowDirty: !paused }
    },
    dispose() {
      for (const item of disposables) {
        item.dispose()
      }
    },
  }
}
