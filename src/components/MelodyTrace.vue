<script setup lang="ts">
import { computed } from 'vue'
import { BULBS } from '@/data/tree.ts'
import { getNoteOffsets, MAX_NOTES, type MelodyNote } from '@/melody/codec.ts'

const props = withDefaults(
  defineProps<{
    notes: readonly MelodyNote[]
    elapsedMs: number
    playing: boolean
    activeIndex: number
    waiting?: boolean
    showSummary?: boolean
  }>(),
  {
    waiting: false,
    showSummary: true,
  },
)

const timeline = computed(() => getNoteOffsets(props.notes))

const pins = computed(() => {
  const { offsetsMs, totalMs } = timeline.value
  const count = props.notes.length
  return props.notes.map((entry, index) => {
    const bulb = BULBS[entry.note]
    const ratio = count === 1 || totalMs === 0 ? 0.5 : offsetsMs[index]! / totalMs
    const reached = props.playing && index <= props.activeIndex
    return {
      index,
      color: bulb?.color ?? 'gold',
      leftPct: ratio * 100,
      pitchOffsetPx: (3.5 - entry.note) * 2.1,
      active: props.playing && index === props.activeIndex,
      reached,
    }
  })
})

const progress = computed(() => {
  if (!props.playing) {
    return 0
  }
  const { totalMs } = timeline.value
  if (totalMs <= 0) {
    return props.activeIndex >= 0 ? 1 : 0
  }
  return Math.min(Math.max(props.elapsedMs / totalMs, 0), 1)
})

const summaryText = computed(() => {
  const count = props.notes.length
  if (count === 0) {
    return ''
  }
  const seconds = (timeline.value.totalMs / 1000).toFixed(1)
  if (count >= MAX_NOTES) {
    return `已录满 ${MAX_NOTES} 声，${seconds} 秒`
  }
  if (timeline.value.totalMs < 100) {
    return `${count} 声铃`
  }
  return `${count} 声铃，${seconds} 秒`
})
</script>

<template>
  <div class="trace" :class="{ 'is-waiting': waiting, 'is-playing': playing }">
    <div class="track" aria-hidden="true">
      <span class="rail" />
      <span class="rail-fill" :style="{ transform: `scaleX(${progress})` }" />
      <span
        v-if="playing && notes.length > 1"
        class="head-carrier"
        :style="{ transform: `translateX(${progress * 100}%)` }"
      >
        <span class="head-dot" />
      </span>
      <span
        v-for="pin in pins"
        :key="pin.index"
        class="pin"
        :class="[`tone-${pin.color}`, { 'is-active': pin.active, 'is-reached': pin.reached }]"
        :style="{
          left: `${pin.leftPct}%`,
          transform: `translate(-50%, calc(-50% + ${pin.pitchOffsetPx}px))${pin.active ? ' scale(1.65)' : ''}`,
        }"
      />
    </div>
    <p v-if="showSummary && summaryText" class="summary">{{ summaryText }}</p>
  </div>
</template>

<style scoped>
.trace {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.45rem;
  inline-size: min(100%, 340px);
}

.track {
  position: relative;
  inline-size: 100%;
  block-size: 28px;
}

.rail,
.rail-fill {
  position: absolute;
  inset-inline: 0;
  inset-block-start: 50%;
  block-size: 1px;
  transform-origin: left center;
}

.rail {
  background: var(--trace-rail);
}

.rail-fill {
  background: var(--trace-fill);
  opacity: 0;
  transition: opacity 0.25s ease;
}

.trace.is-playing .rail-fill {
  opacity: 1;
}

.head-carrier {
  position: absolute;
  inset-inline: 0;
  inset-block-start: 50%;
  block-size: 1px;
  will-change: transform;
}

.head-dot {
  position: absolute;
  inset-inline-start: 0;
  inset-block-start: 50%;
  inline-size: 2px;
  block-size: 18px;
  border-radius: var(--radius-pill);
  background: var(--trace-head);
  transform: translate(-50%, -50%);
  box-shadow: 0 0 10px var(--bulb-gold-glow);
}

.pin {
  --pin-color: var(--bulb-gold);
  --pin-glow: var(--bulb-gold-glow);

  position: absolute;
  inset-block-start: 50%;
  inline-size: 5.5px;
  block-size: 5.5px;
  border-radius: 50%;
  background: var(--pin-color);
  opacity: 0.82;
  transition:
    transform 0.24s cubic-bezier(0.22, 1, 0.36, 1),
    opacity 0.25s ease,
    box-shadow 0.25s ease;
}

.trace.is-waiting .pin {
  opacity: 0.38;
}

.trace.is-playing .pin:not(.is-reached) {
  opacity: 0.34;
}

.pin.is-reached {
  opacity: 0.94;
}

.pin.is-active {
  opacity: 1;
  box-shadow: 0 0 10px var(--pin-glow);
}

.tone-gold {
  --pin-color: var(--bulb-gold);
  --pin-glow: var(--bulb-gold-glow);
}

.tone-blue {
  --pin-color: var(--bulb-blue);
  --pin-glow: var(--bulb-blue-glow);
}

.tone-red {
  --pin-color: var(--bulb-red);
  --pin-glow: var(--bulb-red-glow);
}

.tone-pink {
  --pin-color: var(--bulb-pink);
  --pin-glow: var(--bulb-pink-glow);
}

.summary {
  font-size: 0.8125rem;
  font-variant-numeric: tabular-nums;
  color: var(--ink-subtle);
}
</style>
