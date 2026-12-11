<script setup lang="ts">
import { computed, useId } from 'vue'
import { BULBS } from '@/data/tree.ts'
import { getNoteOffsets, MAX_NOTES, type MelodyNote } from '@/melody/codec.ts'

const STAFF_ROWS = [0, 1, 2, 3, 4, 5, 6, 7]

const props = withDefaults(
  defineProps<{
    notes: readonly MelodyNote[]
    elapsedMs: number
    playing: boolean
    activeIndex: number
    waiting?: boolean
    showSummary?: boolean
    interactive?: boolean
    recording?: boolean
    variant?: 'dark' | 'paper'
  }>(),
  {
    waiting: false,
    showSummary: true,
    interactive: true,
    variant: 'dark',
  }
)

const emit = defineEmits<{
  seek: [positionMs: number]
}>()

const sliderId = useId()
const timeline = computed(() => getNoteOffsets(props.notes))
const totalMs = computed(() => timeline.value.totalMs)
const canScrub = computed(
  () => props.interactive && totalMs.value > 0 && !props.waiting
)
const dense = computed(() => props.notes.length > 36)

const clampedElapsed = computed(() => {
  if (!props.playing || totalMs.value <= 0) return 0
  return Math.min(Math.max(props.elapsedMs, 0), totalMs.value)
})

const progress = computed(() => {
  if (!props.playing) return 0
  if (totalMs.value <= 0) return props.activeIndex >= 0 ? 1 : 0
  return clampedElapsed.value / totalMs.value
})

const pins = computed(() => {
  const { offsetsMs, totalMs: span } = timeline.value
  const count = props.notes.length
  return props.notes.map((entry, index) => {
    const bulb = BULBS[entry.note]
    const ratio = count === 1 || span === 0 ? 0.5 : offsetsMs[index]! / span
    const rowTopPct = 14 + ((7 - entry.note) / 7) * 72
    const reached = props.playing && index <= props.activeIndex
    return {
      index,
      color: bulb?.color ?? 'gold',
      leftPct: ratio * 100,
      topPct: rowTopPct,
      active: props.playing && index === props.activeIndex,
      reached,
    }
  })
})

const summaryText = computed(() => {
  const count = props.notes.length
  if (count === 0) return ''
  const totalSec = (totalMs.value / 1000).toFixed(1)
  if (props.playing && totalMs.value >= 100) {
    return `${(clampedElapsed.value / 1000).toFixed(1)} / ${totalSec} 秒`
  }
  if (props.recording && count >= MAX_NOTES) {
    return `已录满 ${MAX_NOTES} 声 · ${totalSec} 秒`
  }
  if (totalMs.value < 100) {
    return `${count} 声铃`
  }
  return `${count} 声铃 · ${totalSec} 秒`
})

const scrubValueText = computed(() => {
  const current = (clampedElapsed.value / 1000).toFixed(1)
  const total = (totalMs.value / 1000).toFixed(1)
  return `${current} 秒，共 ${total} 秒`
})

const sliderVars = computed(() => ({
  '--attr-min': '0',
  '--attr-max': String(Math.max(1, totalMs.value)),
  '--control-value': String(Math.round(clampedElapsed.value)),
}))

function handleSeekInput(event: Event) {
  const input = event.target as HTMLInputElement
  emit('seek', Number(input.value))
}
</script>

<template>
  <div
    class="strip-wrap"
    :class="[
      `is-${variant}`,
      {
        'is-waiting': waiting,
        'is-playing': playing,
        'is-dense': dense,
        'is-scrubbable': canScrub,
      },
    ]">
    <div class="strip">
      <div class="staff" aria-hidden="true">
        <span
          v-for="row in STAFF_ROWS"
          :key="row"
          class="staff-line"
          :style="{ top: `${14 + (row / 7) * 72}%` }" />
        <span class="edge-tick is-start" />
        <span class="edge-tick is-end" />
        <span
          class="swept-veil"
          :style="{ transform: `scaleX(${progress})` }" />
        <span
          v-if="playing && !canScrub && notes.length > 1"
          class="passive-carrier"
          :style="{ transform: `translateX(${progress * 100}%)` }">
          <span class="passive-needle" />
        </span>
        <span
          v-for="pin in pins"
          :key="pin.index"
          class="punch"
          :class="[
            `tone-${pin.color}`,
            { 'is-active': pin.active, 'is-reached': pin.reached },
          ]"
          :style="{
            left: `${pin.leftPct}%`,
            top: `${pin.topPct}%`,
          }" />
      </div>

      <label v-if="canScrub" :for="sliderId" class="sr-only">
        旋律播放进度
      </label>
      <input
        v-if="canScrub"
        :id="sliderId"
        type="range"
        class="scrub-input"
        min="0"
        :max="totalMs"
        step="10"
        :value="Math.round(clampedElapsed)"
        :aria-valuetext="scrubValueText"
        :style="sliderVars"
        @input="handleSeekInput" />
    </div>

    <p v-if="showSummary && summaryText" class="summary">{{ summaryText }}</p>
  </div>
</template>

<style scoped>
.strip-wrap {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.32rem;
  inline-size: 100%;
}

.strip {
  position: relative;
  inline-size: 100%;
  block-size: 40px;
}

.is-paper .strip {
  block-size: 44px;
}

.staff {
  position: absolute;
  inset: 0;
  pointer-events: none;
}

.staff-line {
  position: absolute;
  inset-inline: 0;
  block-size: 1px;
  background: var(--strip-line);
}

.is-paper .staff-line {
  background: rgba(30, 36, 41, 0.11);
}

.edge-tick {
  position: absolute;
  inset-block: 10%;
  inline-size: 1px;
  background: var(--hairline-strong);
}

.is-paper .edge-tick {
  background: rgba(30, 36, 41, 0.24);
}

.edge-tick.is-start {
  inset-inline-start: 0;
}

.edge-tick.is-end {
  inset-inline-end: 0;
}

.swept-veil {
  position: absolute;
  inset: 10% 0;
  background: linear-gradient(
    90deg,
    rgba(226, 190, 112, 0.03),
    rgba(226, 190, 112, 0.15)
  );
  transform-origin: left center;
  opacity: 0;
  transition: opacity 0.24s ease;
}

.is-paper .swept-veil {
  background: linear-gradient(
    90deg,
    rgba(141, 109, 48, 0.04),
    rgba(141, 109, 48, 0.16)
  );
}

.is-playing .swept-veil {
  opacity: 1;
}

.passive-carrier {
  position: absolute;
  inset: 6% 0;
  will-change: transform;
}

.passive-needle {
  position: absolute;
  inset-block: 0;
  inset-inline-start: 0;
  inline-size: 1.5px;
  background: var(--strip-needle);
  transform: translateX(-50%);
}

.is-paper .passive-needle {
  background: #8a6423;
}

.punch {
  --pin-color: var(--bulb-gold);
  --pin-glow: var(--bulb-gold-glow);

  position: absolute;
  inline-size: 5px;
  block-size: 5px;
  border-radius: 50%;
  background: var(--pin-color);
  transform: translate(-50%, -50%);
  opacity: 0.84;
  transition:
    transform 0.22s cubic-bezier(0.22, 1, 0.36, 1),
    opacity 0.22s ease,
    box-shadow 0.22s ease;
}

.is-dense .punch {
  inline-size: 4px;
  block-size: 4px;
  opacity: 0.72;
}

.is-waiting .punch {
  opacity: 0.36;
}

.is-playing .punch:not(.is-reached) {
  opacity: 0.3;
}

.punch.is-reached {
  opacity: 0.96;
}

.punch.is-active {
  opacity: 1;
  transform: translate(-50%, -50%) scale(1.75);
  box-shadow: 0 0 10px var(--pin-glow);
}

.is-paper .punch.is-active {
  box-shadow: 0 0 0 3px rgba(141, 109, 48, 0.22);
}

.tone-red {
  --pin-color: var(--bulb-red);
  --pin-glow: var(--bulb-red-glow);
}

.tone-gold {
  --pin-color: var(--bulb-gold);
  --pin-glow: var(--bulb-gold-glow);
}

.is-paper .tone-gold {
  --pin-color: #b78727;
}

.tone-blue {
  --pin-color: var(--bulb-blue);
  --pin-glow: var(--bulb-blue-glow);
}

.tone-pink {
  --pin-color: var(--bulb-pink);
  --pin-glow: var(--bulb-pink-glow);
}

.is-paper .tone-pink {
  --pin-color: #b5577a;
}

/* Native accessible range slider styled as a hairline music-box reading needle. */
.scrub-input {
  --slider-track-size: 2px;
  --slider-thumb-width: 2px;
  --slider-thumb-height: 32px;
  --slider-track-color: rgba(239, 232, 218, 0.24);
  --slider-fill-color: var(--strip-fill);
  --slider-thumb-color: var(--strip-needle);
  --slider-direction: to right;
  --attr-min: attr(min type(<number>), 0);
  --attr-max: attr(max type(<number>), 100);
  --control-value: attr(value type(<number>), 0);
  --slider-progress: calc(
    progress(var(--control-value), var(--attr-min), var(--attr-max)) * 100%
  );

  position: absolute;
  inset: 0;
  appearance: none;
  inline-size: 100%;
  block-size: 40px;
  margin: 0;
  padding: 0;
  border: 0;
  border-radius: 0;
  background: transparent;
  cursor: pointer;
}

.scrub-input:dir(rtl) {
  --slider-direction: to left;
}

@supports not (opacity: progress(1, 0, 100)) {
  .scrub-input {
    --slider-progress: calc(
      (var(--control-value) - var(--attr-min)) /
        max(1, (var(--attr-max) - var(--attr-min))) * 100%
    );
  }
}

.scrub-input::-webkit-slider-runnable-track {
  block-size: var(--slider-track-size);
  margin-block-start: 34px;
  border: 0;
  background: linear-gradient(
    var(--slider-direction),
    var(--slider-fill-color) var(--slider-progress),
    var(--slider-track-color) var(--slider-progress)
  );
}

.scrub-input::-webkit-slider-thumb {
  -webkit-appearance: none;
  appearance: none;
  inline-size: var(--slider-thumb-width);
  block-size: var(--slider-thumb-height);
  margin-block-start: calc(
    (var(--slider-track-size) - var(--slider-thumb-height)) / 2 - 15px
  );
  border: 0;
  border-radius: 1px;
  background: var(--slider-thumb-color);
  opacity: 0;
  transition: opacity 0.18s ease;
}

.is-playing .scrub-input::-webkit-slider-thumb,
.scrub-input:hover::-webkit-slider-thumb,
.scrub-input:focus-visible::-webkit-slider-thumb {
  opacity: 1;
}

.scrub-input::-moz-range-track {
  block-size: var(--slider-track-size);
  transform: translateY(15px);
  border: 0;
  background: var(--slider-track-color);
}

.scrub-input::-moz-range-progress {
  block-size: var(--slider-track-size);
  transform: translateY(15px);
  background: var(--slider-fill-color);
}

.scrub-input::-moz-range-thumb {
  inline-size: var(--slider-thumb-width);
  block-size: var(--slider-thumb-height);
  border: 0;
  border-radius: 1px;
  background: var(--slider-thumb-color);
  opacity: 0;
  transition: opacity 0.18s ease;
}

.is-playing .scrub-input::-moz-range-thumb,
.scrub-input:hover::-moz-range-thumb,
.scrub-input:focus-visible::-moz-range-thumb {
  opacity: 1;
}

.scrub-input:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 4px;
}

.summary {
  font-size: 0.75rem;
  letter-spacing: 0.04em;
  font-variant-numeric: tabular-nums;
  color: var(--ink-muted);
}
</style>
