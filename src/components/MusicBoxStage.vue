<script setup lang="ts">
import { onMounted, onUnmounted, ref, watch } from 'vue'
import { BOUGHS, BULBS, CANOPY_HEIGHT, CANOPY_WIDTH } from '@/data/tree.ts'
import type { StarState } from '@/scene/buildTree.ts'
import {
  createMusicBoxScene,
  type MusicBoxSceneHandle,
  type ProjectedAnchors,
  type ProjectedPoint,
} from '@/scene/createMusicBoxScene.ts'

const props = defineProps<{
  starState: StarState
  starLabel: string
  snowPaused: boolean
  snowmanVisible: boolean
  plowStarted: boolean
  labelsMode: 'visible' | 'quiet' | 'hidden'
  idleHint: boolean
  giftFocus: boolean
  giftWaiting: boolean
}>()

const emit = defineEmits<{
  'play-bulb': [index: number, pan: number, velocity: number]
  'press-star': []
  'tap-trunk': []
  'greet-snowman': []
}>()

const stageRef = ref<HTMLElement | null>(null)
const canvasRef = ref<HTMLCanvasElement | null>(null)
const starBtnRef = ref<HTMLButtonElement | null>(null)
const trunkBtnRef = ref<HTMLButtonElement | null>(null)
const snowmanBtnRef = ref<HTMLButtonElement | null>(null)
const bulbBtnRefs = BULBS.map((): HTMLButtonElement | null => null)

const webglUnavailable = ref(false)
const contextLost = ref(false)
const isDragging = ref(false)
const hoveredBulb = ref(-1)
const focusedBulb = ref(-1)
const recentBulbs = ref<boolean[]>(BULBS.map(() => false))
const recentTimers: Array<number | undefined> = BULBS.map(() => undefined)

let sceneHandle: MusicBoxSceneHandle | null = null
let stageResizeObserver: ResizeObserver | null = null
let stageRect = { left: 0, top: 0, width: 1, height: 1 }
let reducedMotionQuery: MediaQueryList | null = null
let reducedMotion = false

const projectedCache = new WeakMap<
  HTMLButtonElement,
  { x: number; y: number; visible: boolean }
>()

let activePointerId: number | null = null
let pressStartX = 0
let pressStartY = 0
let dragMoved = false
let pendingTap: 'star' | 'trunk' | 'snowman' | null = null
const DRAG_THRESHOLD_PX = 7

function setBulbRef(index: number, el: unknown) {
  bulbBtnRefs[index] = el instanceof HTMLButtonElement ? el : null
}

function positionButton(el: HTMLButtonElement | null, pt: ProjectedPoint) {
  if (!el) return
  const prev = projectedCache.get(el)
  if (!pt.visible) {
    if (!prev || prev.visible) {
      el.style.visibility = 'hidden'
      el.style.pointerEvents = 'none'
      projectedCache.set(el, { x: NaN, y: NaN, visible: false })
    }
    return
  }
  const rx = Math.round(pt.x * 4) * 0.25
  const ry = Math.round(pt.y * 4) * 0.25
  if (prev && prev.visible && prev.x === rx && prev.y === ry) {
    return
  }
  if (!prev || !prev.visible) {
    el.style.visibility = 'visible'
    el.style.pointerEvents = 'auto'
  }
  el.style.transform = `translate3d(${rx}px, ${ry}px, 0) translate(-50%, -50%)`
  projectedCache.set(el, { x: rx, y: ry, visible: true })
}

function handleProject(anchors: ProjectedAnchors) {
  for (let i = 0; i < BULBS.length; i++) {
    positionButton(bulbBtnRefs[i] ?? null, anchors.bulbs[i]!)
  }
  positionButton(starBtnRef.value, anchors.star)
  positionButton(trunkBtnRef.value, anchors.trunk)
  positionButton(snowmanBtnRef.value, anchors.snowman)
}

function buildSnapshot() {
  return {
    starState: props.starState,
    snowPaused: props.snowPaused,
    snowmanVisible: props.snowmanVisible,
    plowStarted: props.plowStarted,
    idleHint: props.idleHint,
    giftFocus: props.giftFocus,
    giftWaiting: props.giftWaiting,
    reducedMotion,
  }
}

function markBulbRecent(index: number) {
  const prev = recentTimers[index]
  if (prev !== undefined) window.clearTimeout(prev)
  recentBulbs.value = recentBulbs.value.with(index, true)
  const durationMs = Math.round((BULBS[index]?.decayTauSec ?? 0.9) * 950)
  recentTimers[index] = window.setTimeout(() => {
    recentBulbs.value = recentBulbs.value.with(index, false)
    recentTimers[index] = undefined
  }, durationMs)
}

function emitBulbHit(index: number, velocity = 0.9) {
  const bulb = BULBS[index]
  if (!bulb) return
  const pan = sceneHandle ? sceneHandle.getBulbPan(index, bulb.pan) : bulb.pan
  emit('play-bulb', index, pan, velocity)
}

function onBulbPointerDown(event: PointerEvent, index: number) {
  if (event.pointerType === 'mouse' && event.button !== 0) return
  event.stopPropagation()
  const btn = bulbBtnRefs[index]
  let velocity = 0.92
  if (btn) {
    const rect = btn.getBoundingClientRect()
    const dx =
      (event.clientX - (rect.left + rect.width * 0.5)) / (rect.width * 0.5)
    const dy =
      (event.clientY - (rect.top + rect.height * 0.5)) / (rect.height * 0.5)
    const dist = Math.min(1, Math.hypot(dx, dy))
    velocity = Number((1.0 - dist * 0.2).toFixed(2))
  }
  emitBulbHit(index, velocity)
}

function onBulbKeyDown(event: KeyboardEvent, index: number) {
  if (event.key !== 'Enter' && event.key !== ' ') return
  event.preventDefault()
  if (event.repeat) return
  emitBulbHit(index, 0.9)
}

function onBulbClick(event: MouseEvent, index: number) {
  if (event.detail === 0) {
    emitBulbHit(index, 0.9)
  }
}

function onTargetPointerDown(
  event: PointerEvent,
  kind: 'star' | 'trunk' | 'snowman'
) {
  if (event.pointerType === 'mouse' && event.button !== 0) return
  pendingTap = kind
}

function onTargetClick(event: MouseEvent, kind: 'star' | 'trunk' | 'snowman') {
  // Pointer activation completes inside onStagePointerUp so orbit drags never misfire clicks.
  if (event.detail !== 0 && !webglUnavailable.value && !contextLost.value)
    return
  fireTap(kind)
}

function fireTap(kind: 'star' | 'trunk' | 'snowman') {
  if (kind === 'star') emit('press-star')
  else if (kind === 'trunk') emit('tap-trunk')
  else emit('greet-snowman')
}

function syncStageRect() {
  const stage = stageRef.value
  if (!stage) return
  const rect = stage.getBoundingClientRect()
  stageRect = {
    left: rect.left,
    top: rect.top,
    width: Math.max(1, rect.width),
    height: Math.max(1, rect.height),
  }
}

function onStagePointerDown(event: PointerEvent) {
  if (webglUnavailable.value || contextLost.value) return
  if (event.pointerType === 'mouse' && event.button !== 0) return
  activePointerId = event.pointerId
  pressStartX = event.clientX
  pressStartY = event.clientY
  dragMoved = false
  if (event.isTrusted) {
    stageRef.value?.setPointerCapture(event.pointerId)
  }
}

function onStagePointerMove(event: PointerEvent) {
  if (!sceneHandle) return

  if (event.pointerType === 'mouse' && activePointerId === null) {
    const nx = ((event.clientX - stageRect.left) / stageRect.width) * 2 - 1
    const ny = ((event.clientY - stageRect.top) / stageRect.height) * 2 - 1
    sceneHandle.setPointerNorm(nx, ny)
  }

  if (activePointerId !== event.pointerId) return
  const dist = Math.hypot(
    event.clientX - pressStartX,
    event.clientY - pressStartY
  )
  if (!dragMoved && dist >= DRAG_THRESHOLD_PX) {
    dragMoved = true
    pendingTap = null
    sceneHandle.beginDrag(event.clientX, event.clientY)
  }
  if (dragMoved) {
    sceneHandle.moveDrag(event.clientX, event.clientY)
  }
}

function finishPointer(event: PointerEvent, canceled: boolean) {
  if (activePointerId !== event.pointerId) return
  if (stageRef.value?.hasPointerCapture(event.pointerId)) {
    stageRef.value.releasePointerCapture(event.pointerId)
  }
  activePointerId = null
  if (dragMoved) {
    sceneHandle?.endDrag()
  } else if (!canceled && pendingTap) {
    fireTap(pendingTap)
  }
  dragMoved = false
  pendingTap = null
}

function onStagePointerLeave() {
  sceneHandle?.clearPointerNorm()
}

function onStageDoubleClick(event: MouseEvent) {
  if (event.target !== canvasRef.value && event.target !== stageRef.value) {
    return
  }
  sceneHandle?.resetView()
}

function setHovered(index: number) {
  hoveredBulb.value = index
  sceneHandle?.setHoveredBulb(index)
}

function showDetailTag(index: number): boolean {
  if (props.labelsMode === 'hidden') {
    return hoveredBulb.value === index || focusedBulb.value === index
  }
  return (
    hoveredBulb.value === index ||
    focusedBulb.value === index ||
    Boolean(recentBulbs.value[index])
  )
}

const FALLBACK_BOUGH_FILL: Record<string, string> = {
  'bough-1': '#215048',
  'bough-2': '#286258',
  'bough-3': '#246d42',
  'bough-4': '#367850',
}

defineExpose({
  triggerBulb(index: number, velocity = 0.9) {
    markBulbRecent(index)
    sceneHandle?.triggerBulb(index, velocity)
  },
  triggerStarSpark() {
    sceneHandle?.triggerStarSpark()
  },
  triggerTrunkNudge() {
    sceneHandle?.triggerTrunkNudge()
  },
  triggerSnowmanHop() {
    sceneHandle?.triggerSnowmanHop()
  },
})

watch(
  () => [
    props.starState,
    props.snowPaused,
    props.snowmanVisible,
    props.plowStarted,
    props.idleHint,
    props.giftFocus,
    props.giftWaiting,
  ],
  () => {
    sceneHandle?.syncState(buildSnapshot())
  }
)

const onReducedMotionChange = (event: MediaQueryListEvent) => {
  reducedMotion = event.matches
  sceneHandle?.syncState(buildSnapshot())
}

onMounted(() => {
  reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)')
  reducedMotion = reducedMotionQuery.matches
  reducedMotionQuery.addEventListener('change', onReducedMotionChange)

  const stage = stageRef.value
  if (stage) {
    syncStageRect()
    stageResizeObserver = new ResizeObserver(syncStageRect)
    stageResizeObserver.observe(stage)
  }

  const canvas = canvasRef.value
  if (!canvas) {
    webglUnavailable.value = true
    return
  }
  try {
    sceneHandle = createMusicBoxScene(canvas, buildSnapshot(), {
      onProject: handleProject,
      onHoverBulb(index) {
        hoveredBulb.value = index
      },
      onDragStateChange(dragging) {
        isDragging.value = dragging
      },
      onContextLost() {
        contextLost.value = true
      },
      onContextRestored() {
        contextLost.value = false
      },
    })
  } catch {
    webglUnavailable.value = true
  }
})

onUnmounted(() => {
  reducedMotionQuery?.removeEventListener('change', onReducedMotionChange)
  stageResizeObserver?.disconnect()
  stageResizeObserver = null
  for (const timer of recentTimers) {
    if (timer !== undefined) window.clearTimeout(timer)
  }
  sceneHandle?.dispose()
  sceneHandle = null
})
</script>

<template>
  <div
    ref="stageRef"
    class="box-stage"
    :class="{ 'is-dragging': isDragging }"
    @pointerdown="onStagePointerDown"
    @pointermove="onStagePointerMove"
    @pointerup="finishPointer($event, false)"
    @pointercancel="finishPointer($event, true)"
    @pointerleave="onStagePointerLeave"
    @dblclick="onStageDoubleClick">
    <canvas
      v-show="!webglUnavailable && !contextLost"
      ref="canvasRef"
      class="scene-canvas"
      aria-hidden="true" />

    <!-- Projected semantic interactive overlay preserving instant keyboard, touch, and AT access. -->
    <div v-if="!webglUnavailable && !contextLost" class="hit-overlay">
      <button
        ref="starBtnRef"
        type="button"
        class="hit-target hit-star"
        :aria-label="starLabel"
        @pointerdown="onTargetPointerDown($event, 'star')"
        @click="onTargetClick($event, 'star')" />

      <div role="group" aria-label="树上的八盏音灯">
        <button
          v-for="bulb in BULBS"
          :key="bulb.index"
          :ref="el => setBulbRef(bulb.index, el)"
          type="button"
          class="hit-target hit-bulb"
          :aria-label="bulb.ariaLabel"
          @pointerenter="setHovered(bulb.index)"
          @pointerleave="setHovered(-1)"
          @focus="focusedBulb = bulb.index"
          @blur="focusedBulb = -1"
          @pointerdown="onBulbPointerDown($event, bulb.index)"
          @keydown="onBulbKeyDown($event, bulb.index)"
          @click="onBulbClick($event, bulb.index)">
          <span
            class="bulb-tag"
            :class="{
              'is-visible': labelsMode === 'visible',
              'is-quiet': labelsMode === 'quiet',
              'is-active': showDetailTag(bulb.index),
            }"
            aria-hidden="true">
            <template v-if="showDetailTag(bulb.index)">
              {{ bulb.digitKey }} · {{ bulb.noteName }}
            </template>
            <template v-else>{{ bulb.digitKey }}</template>
          </span>
        </button>
      </div>

      <button
        ref="trunkBtnRef"
        type="button"
        class="hit-target hit-trunk"
        aria-label="木头树干"
        @pointerdown="onTargetPointerDown($event, 'trunk')"
        @click="onTargetClick($event, 'trunk')" />

      <button
        v-if="snowmanVisible"
        ref="snowmanBtnRef"
        type="button"
        class="hit-target hit-snowman"
        aria-label="2022 年会挥手的雪人，点一点打招呼"
        @pointerdown="onTargetPointerDown($event, 'snowman')"
        @click="onTargetClick($event, 'snowman')" />
    </div>

    <!-- Compact static SVG fallback shown only when WebGL cannot initialize or loses its context. -->
    <div
      v-else
      class="fallback-scene"
      role="region"
      aria-label="八音树静态视图">
      <div class="fallback-tree">
        <button
          type="button"
          class="fallback-star"
          :aria-label="starLabel"
          @click="emit('press-star')">
          <svg viewBox="0 0 64 64" aria-hidden="true">
            <path
              d="M32 7 38.6 22 54.4 23.8 42.6 34.4 45.9 50 32 42 18.1 50 21.4 34.4 9.6 23.8 25.4 22Z"
              fill="#dfb24a" />
          </svg>
        </button>
        <div class="fallback-canopy">
          <svg
            :viewBox="`0 0 ${CANOPY_WIDTH} ${CANOPY_HEIGHT + 84}`"
            aria-hidden="true">
            <rect
              v-for="(bough, idx) in BOUGHS"
              :key="bough.tier"
              :x="(CANOPY_WIDTH - bough.width) / 2"
              :y="idx * 50 + 1"
              :width="bough.width"
              height="48"
              rx="24"
              :fill="FALLBACK_BOUGH_FILL[bough.tone]" />
            <rect
              x="155"
              :y="CANOPY_HEIGHT - 2"
              width="50"
              height="58"
              rx="10"
              fill="#945b2b" />
            <rect
              x="64"
              :y="CANOPY_HEIGHT + 52"
              width="232"
              height="24"
              rx="12"
              fill="#4f3320" />
          </svg>
          <button
            v-for="bulb in BULBS"
            :key="bulb.index"
            type="button"
            class="fallback-bulb"
            :class="[
              `tone-${bulb.color}`,
              { 'is-lit': recentBulbs[bulb.index] },
            ]"
            :style="{
              left: `${bulb.leftPct}%`,
              top: `${(bulb.centerY / (CANOPY_HEIGHT + 84)) * 100}%`,
            }"
            :aria-label="bulb.ariaLabel"
            @pointerdown="emitBulbHit(bulb.index, 0.9)"
            @click="onBulbClick($event, bulb.index)">
            <span aria-hidden="true">{{ bulb.digitKey }}</span>
          </button>
          <button
            type="button"
            class="fallback-trunk"
            aria-label="木头树干"
            @click="emit('tap-trunk')" />
        </div>
      </div>
      <p class="fallback-note" role="status">
        当前环境无法创建 3D 画布，已切换静态视图
      </p>
    </div>
  </div>
</template>

<style scoped>
.box-stage {
  position: absolute;
  inset: 0;
  touch-action: none;
  user-select: none;
  cursor: grab;
  overflow: clip;
  z-index: 1;
}

.box-stage.is-dragging {
  cursor: grabbing;
}

.scene-canvas {
  display: block;
  inline-size: 100%;
  block-size: 100%;
}

.hit-overlay {
  position: absolute;
  inset: 0;
  pointer-events: none;
}

.hit-target {
  position: absolute;
  inset-block-start: 0;
  inset-inline-start: 0;
  border-radius: 50%;
  pointer-events: auto;
  visibility: hidden;
  will-change: transform;
}

.hit-star {
  inline-size: 62px;
  block-size: 62px;
}

.hit-bulb {
  inline-size: 48px;
  block-size: 48px;
}

.hit-trunk {
  inline-size: 48px;
  block-size: 68px;
  border-radius: var(--radius-md);
}

.hit-snowman {
  inline-size: 60px;
  block-size: 70px;
  border-radius: var(--radius-lg);
}

.bulb-tag {
  position: absolute;
  inset-block-start: calc(50% + 20px);
  inset-inline-start: 50%;
  transform: translateX(-50%);
  padding: 0.08rem 0.38rem;
  border-radius: 999px;
  background: rgba(6, 11, 18, 0.42);
  font-family: var(--font-display);
  font-size: 0.72rem;
  font-variant-numeric: tabular-nums;
  line-height: 1.25;
  letter-spacing: 0.04em;
  white-space: nowrap;
  color: var(--brass-hi);
  text-shadow: 0 1px 3px rgba(4, 8, 14, 0.98);
  opacity: 0;
  pointer-events: none;
  transition: opacity 0.24s ease;
}

.bulb-tag.is-visible {
  opacity: 0.88;
}

.bulb-tag.is-quiet {
  opacity: 0;
}

.bulb-tag.is-active {
  opacity: 0.98;
  color: var(--ink-primary);
}

.fallback-scene {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 0.75rem;
  inline-size: 100%;
  block-size: 100%;
  padding: 4.5rem 1.5rem 8.5rem;
  cursor: default;
}

.fallback-tree {
  display: flex;
  flex-direction: column;
  align-items: center;
  inline-size: min(290px, 76vw);
}

.fallback-star {
  inline-size: 48px;
  block-size: 48px;
  margin-block-end: -6px;
}

.fallback-canopy {
  position: relative;
  inline-size: 100%;
}

.fallback-canopy svg {
  display: block;
  inline-size: 100%;
  block-size: auto;
}

.fallback-bulb {
  position: absolute;
  display: grid;
  place-items: center;
  inline-size: 30px;
  block-size: 30px;
  transform: translate(-50%, -50%);
  border-radius: 50%;
  font-size: 0.72rem;
  font-variant-numeric: tabular-nums;
  color: var(--ink-primary);
  box-shadow: 0 3px 10px rgba(0, 0, 0, 0.45);
  transition:
    transform 0.16s ease,
    box-shadow 0.24s ease;
}

.fallback-bulb.tone-red {
  background: var(--bulb-red);
}

.fallback-bulb.tone-gold {
  background: var(--bulb-gold);
  color: var(--ink-on-brass);
}

.fallback-bulb.tone-blue {
  background: var(--bulb-blue);
}

.fallback-bulb.tone-pink {
  background: var(--bulb-pink);
}

.fallback-bulb.is-lit {
  transform: translate(-50%, -50%) scale(1.18);
  box-shadow: 0 0 18px var(--brass-hi);
}

.fallback-trunk {
  position: absolute;
  inset-inline-start: 50%;
  inset-block-end: 6%;
  inline-size: 44px;
  block-size: 48px;
  transform: translateX(-50%);
}

.fallback-note {
  font-size: 0.8125rem;
  color: var(--ink-subtle);
}
</style>
