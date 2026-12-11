export type QualityTier = 'high' | 'balanced' | 'low'

export interface QualityProfile {
  tier: QualityTier
  maxDpr: number
  shadowMapSize: number
  antialias: boolean
  bloomEnabled: boolean
  bloomScale: number
  bloomSamples: number
  branchInstances: number
  airFlakeCount: number
  fairyLightCount: number
  anisotropyCap: number
}

const QUALITY_PROFILES: Record<QualityTier, QualityProfile> = {
  high: {
    tier: 'high',
    maxDpr: 1.75,
    shadowMapSize: 1024,
    antialias: true,
    bloomEnabled: true,
    bloomScale: 0.5,
    bloomSamples: 4,
    branchInstances: 1680,
    airFlakeCount: 300,
    fairyLightCount: 88,
    anisotropyCap: 8,
  },
  balanced: {
    tier: 'balanced',
    maxDpr: 1.25,
    shadowMapSize: 1024,
    antialias: true,
    bloomEnabled: true,
    bloomScale: 0.35,
    bloomSamples: 2,
    branchInstances: 1260,
    airFlakeCount: 220,
    fairyLightCount: 72,
    anisotropyCap: 4,
  },
  low: {
    tier: 'low',
    maxDpr: 1,
    shadowMapSize: 512,
    antialias: false,
    bloomEnabled: false,
    bloomScale: 0,
    bloomSamples: 0,
    branchInstances: 820,
    airFlakeCount: 140,
    fairyLightCount: 48,
    anisotropyCap: 1,
  },
}

const SOFTWARE_RENDERER_RE =
  /swiftshader|llvmpipe|softpipe|software|microsoft basic render|warp/i
const DISCRETE_RENDERER_RE =
  /nvidia|geforce|rtx|gtx|quadro|radeon rx|radeon pro|arc\s+[ab]\d|apple m\d/i

export function getQualityProfile(tier: QualityTier): QualityProfile {
  return QUALITY_PROFILES[tier]
}

/**
 * Classifies the active WebGL adapter so integrated GPUs and software rasterizers
 * start within a responsive fill-rate budget before adaptive monitoring runs.
 */
export function detectInitialQuality(): QualityProfile {
  const probeCanvas = document.createElement('canvas')
  const probe =
    probeCanvas.getContext('webgl2', {
      alpha: false,
      powerPreference: 'high-performance',
    }) ??
    probeCanvas.getContext('webgl', {
      alpha: false,
      powerPreference: 'high-performance',
    })
  if (!probe) {
    return QUALITY_PROFILES.balanced
  }

  const debugInfo = probe.getExtension('WEBGL_debug_renderer_info')
  const rawRenderer = debugInfo
    ? String(probe.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL) ?? '')
    : String(probe.getParameter(probe.RENDERER) ?? '')
  probe.getExtension('WEBGL_lose_context')?.loseContext()

  if (SOFTWARE_RENDERER_RE.test(rawRenderer)) {
    return QUALITY_PROFILES.low
  }
  if (DISCRETE_RENDERER_RE.test(rawRenderer)) {
    return QUALITY_PROFILES.high
  }
  return QUALITY_PROFILES.balanced
}

export interface FrameBudgetMonitor {
  record: (frameDeltaMs: number) => void
  reset: () => void
}

const SAMPLE_WINDOW = 48
const MAX_ACTIVE_FRAME_MS = 120

/**
 * Downgrades runtime visual scale when sustained active frames stay above budget,
 * ignoring long pauses caused by background or occluded browser tab throttling.
 */
export function createFrameBudgetMonitor(
  initialTier: QualityTier,
  onDowngrade: (next: QualityProfile) => void
): FrameBudgetMonitor {
  let tier: QualityTier = initialTier
  let slowWindows = 0
  const samples = new Float32Array(SAMPLE_WINDOW)
  let count = 0

  return {
    record(frameDeltaMs: number) {
      if (tier === 'low') return
      if (frameDeltaMs <= 0 || frameDeltaMs > MAX_ACTIVE_FRAME_MS) {
        count = 0
        return
      }
      samples[count] = frameDeltaMs
      count += 1
      if (count < SAMPLE_WINDOW) return

      const sorted = Array.from(samples).sort((a, b) => a - b)
      const median = sorted[SAMPLE_WINDOW >> 1]!
      count = 0

      const threshold = tier === 'high' ? 26 : 30
      if (median > threshold) {
        slowWindows += 1
        if (slowWindows >= 2) {
          slowWindows = 0
          tier = tier === 'high' ? 'balanced' : 'low'
          onDowngrade(QUALITY_PROFILES[tier])
        }
      } else {
        slowWindows = 0
      }
    },
    reset() {
      count = 0
      slowWindows = 0
    },
  }
}
