<script setup lang="ts">
import { BOUGHS, BULBS, CANOPY_HEIGHT, CANOPY_WIDTH } from '@/data/tree.ts'

export type StarState = 'idle' | 'ready' | 'inviting' | 'playing'

const props = withDefaults(
  defineProps<{
    litBulbs: readonly boolean[]
    pulseCounts: readonly number[]
    starState: StarState
    starLabel: string
    starSpark: number
    dimLabels?: boolean
    trunkInteractive?: boolean
    trunkNudge?: number
  }>(),
  {
    dimLabels: false,
    trunkInteractive: false,
    trunkNudge: 0,
  },
)

const emit = defineEmits<{
  'play-bulb': [index: number]
  'press-star': []
  'tap-trunk': []
}>()

const hasGlow = (index: number) => Boolean(props.litBulbs[index])

function onBulbPointerDown(event: PointerEvent, index: number) {
  if (event.pointerType === 'mouse' && event.button !== 0) {
    return
  }
  emit('play-bulb', index)
}

function onBulbKeyDown(event: KeyboardEvent, index: number) {
  if (event.key !== 'Enter' && event.key !== ' ') {
    return
  }
  event.preventDefault()
  if (event.repeat) {
    return
  }
  emit('play-bulb', index)
}

function onBulbClick(event: MouseEvent, index: number) {
  // Keyboard Enter/Space are prevented above; detail === 0 keeps virtual AT activation working.
  if (event.detail === 0) {
    emit('play-bulb', index)
  }
}
</script>

<template>
  <div class="tree-scene">
    <div
      class="ambient-halo"
      :class="{
        'is-playing': starState === 'playing',
        'is-inviting': starState === 'inviting',
        'is-active': litBulbs.some(Boolean),
      }"
      aria-hidden="true"
    />

    <button
      type="button"
      class="star-button"
      :class="[`is-${starState}`]"
      :aria-label="starLabel"
      @click="emit('press-star')"
    >
      <span v-if="starState === 'inviting'" class="star-beacon" aria-hidden="true" />
      <span v-if="starSpark > 0" :key="starSpark" class="star-burst" aria-hidden="true" />
      <span class="star-glow" aria-hidden="true" />
      <svg class="star-svg" viewBox="0 0 64 64" aria-hidden="true">
        <defs>
          <linearGradient id="brass-star-face" x1="20%" y1="8%" x2="82%" y2="92%">
            <stop offset="0%" class="star-stop-hi" />
            <stop offset="52%" class="star-stop-mid" />
            <stop offset="100%" class="star-stop-lo" />
          </linearGradient>
        </defs>
        <rect x="28.5" y="48" width="7" height="10" rx="2" class="star-collar" />
        <path
          d="M32 7.5 38.6 22.1 54.4 23.8 42.6 34.4 45.9 50 32 42 18.1 50 21.4 34.4 9.6 23.8 25.4 22.1Z"
          fill="url(#brass-star-face)"
          stroke-linejoin="round"
          class="star-body"
        />
        <path
          d="M32 13.5 35.4 25.3 47.4 26.2 37.8 33.4 40.8 44.8 32 38.4 23.2 44.8 26.2 33.4 16.6 26.2 28.6 25.3Z"
          class="star-facet"
        />
      </svg>
    </button>

    <div class="canopy" :class="{ 'is-dim-labels': dimLabels }">
      <div class="boughs" aria-hidden="true">
        <div
          v-for="bough in BOUGHS"
          :key="bough.tier"
          class="bough"
          :class="bough.tone"
          :style="{
            inlineSize: `${bough.widthPct}%`,
            blockSize: `${bough.heightPct}%`,
            zIndex: 9 - bough.tier,
          }"
        />
      </div>

      <svg
        class="garland"
        :class="{ 'is-warm': starState === 'playing' || litBulbs.some(Boolean) }"
        :viewBox="`0 0 ${CANOPY_WIDTH} ${CANOPY_HEIGHT}`"
        aria-hidden="true"
      >
        <path
          d="M 180 18 Q 204 42 215 65 Q 182 95 151 97 Q 178 132 207 137 Q 168 178 135 185 Q 194 214 255 185 Q 222 222 175 225 Q 134 250 95 241 Q 196 292 295 265"
          fill="none"
          stroke-width="1.35"
          stroke-linecap="round"
        />
      </svg>

      <div class="bulbs" role="group" aria-label="树上的八盏音灯">
        <button
          v-for="bulb in BULBS"
          :key="bulb.index"
          type="button"
          class="bulb-hit"
          :class="[`tone-${bulb.color}`, { 'is-lit': hasGlow(bulb.index) }]"
          :style="{
            left: `${bulb.leftPct}%`,
            top: `${bulb.topPct}%`,
          }"
          :aria-label="bulb.ariaLabel"
          @pointerdown="onBulbPointerDown($event, bulb.index)"
          @keydown="onBulbKeyDown($event, bulb.index)"
          @click="onBulbClick($event, bulb.index)"
        >
          <span class="bulb-wash" aria-hidden="true" />
          <span
            v-if="pulseCounts[bulb.index]! > 0"
            :key="pulseCounts[bulb.index]"
            class="bulb-ring"
            aria-hidden="true"
          />
          <span class="bulb-cap" aria-hidden="true" />
          <span class="bulb-orb" aria-hidden="true">
            <span class="bulb-index">{{ bulb.digitKey }}</span>
          </span>
        </button>
      </div>
    </div>

    <div class="trunk-zone">
      <button
        v-if="trunkInteractive"
        type="button"
        class="trunk is-interactive"
        aria-label="木头树干"
        @click="emit('tap-trunk')"
      >
        <span :key="trunkNudge" class="trunk-body" :class="{ 'is-nudged': trunkNudge > 0 }" />
      </button>
      <div v-else class="trunk" aria-hidden="true">
        <span class="trunk-body" />
      </div>
      <span class="ground-mound" aria-hidden="true" />
      <span class="trunk-cast" aria-hidden="true" />
    </div>

    <slot name="beside-trunk" />
  </div>
</template>

<style scoped>
.tree-scene {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  inline-size: min(360px, 86cqi, calc((100dvh - 334px) * 0.675));
  min-inline-size: 230px;
  aspect-ratio: 360 / 530;
  user-select: none;
  z-index: 2;
}

.ambient-halo {
  position: absolute;
  inset: -42% -78% -26%;
  background: radial-gradient(closest-side circle at 50% 48%, var(--sky-halo) 0%, transparent 100%);
  opacity: 0.62;
  transform: scale(0.96);
  transition:
    opacity 0.65s ease-out,
    transform 0.85s ease-out;
  pointer-events: none;
  z-index: 0;
}

.ambient-halo.is-inviting {
  opacity: 0.82;
  transform: scale(1);
}

.ambient-halo.is-active {
  opacity: 0.92;
  transform: scale(1.03);
}

.ambient-halo.is-playing {
  background: radial-gradient(closest-side circle at 50% 45%, var(--sky-halo-lit) 0%, transparent 100%);
  opacity: 1;
  transform: scale(1.08);
}

/* Tree topper star */
.star-button {
  position: relative;
  display: grid;
  place-items: center;
  inline-size: 18.5%;
  min-inline-size: 48px;
  min-block-size: 48px;
  aspect-ratio: 1;
  margin-block-end: -2.4%;
  border-radius: 50%;
  z-index: 25;
  transition: transform 0.2s cubic-bezier(0.22, 1, 0.36, 1);
}

.star-button:hover {
  transform: scale(1.07);
}

.star-button:active {
  transform: scale(0.94);
}

.star-svg {
  position: relative;
  inline-size: 86%;
  block-size: 86%;
  z-index: 2;
  filter: drop-shadow(0 4px 10px var(--bulb-shade));
  transition: filter 0.35s ease;
}

.star-collar {
  fill: var(--brass-deep);
}

.star-stop-hi {
  stop-color: var(--brass);
}

.star-stop-mid {
  stop-color: var(--brass-idle);
}

.star-stop-lo {
  stop-color: var(--brass-deep);
}

.star-facet {
  fill: var(--brass-bright);
  opacity: 0.14;
  transition: opacity 0.35s ease;
}

.star-glow {
  position: absolute;
  inset: -14%;
  border-radius: 50%;
  background: radial-gradient(circle, var(--brass-halo) 0%, transparent 68%);
  opacity: 0.16;
  transform: scale(0.82);
  transition:
    opacity 0.45s ease,
    transform 0.55s ease;
  pointer-events: none;
}

.star-button.is-ready .star-stop-hi,
.star-button.is-inviting .star-stop-hi,
.star-button.is-playing .star-stop-hi {
  stop-color: var(--bulb-gold-core);
}

.star-button.is-ready .star-stop-mid,
.star-button.is-inviting .star-stop-mid,
.star-button.is-playing .star-stop-mid {
  stop-color: var(--brass-bright);
}

.star-button.is-ready .star-glow {
  opacity: 0.52;
  transform: scale(0.96);
}

.star-button.is-ready .star-facet {
  opacity: 0.28;
}

.star-button.is-inviting .star-glow {
  opacity: 0.78;
  transform: scale(1.1);

  @media (prefers-reduced-motion: no-preference) {
    animation: star-breathe 2.8s ease-in-out infinite;
  }
}

.star-button.is-inviting .star-facet {
  opacity: 0.42;
}

.star-button.is-playing .star-glow {
  opacity: 1;
  transform: scale(1.28);
}

.star-button.is-playing .star-facet {
  opacity: 0.56;
}

.star-button.is-playing .star-svg {
  filter: drop-shadow(0 0 14px var(--bulb-gold-glow));
}

.star-beacon {
  position: absolute;
  inset: 4%;
  border-radius: 50%;
  border: 1.5px solid var(--brass-ring);
  opacity: 0.65;
  pointer-events: none;

  @media (prefers-reduced-motion: no-preference) {
    animation: beacon-ripple 2.8s cubic-bezier(0.18, 0.72, 0.32, 1) infinite;
  }
}

.star-burst {
  position: absolute;
  inset: 8%;
  border-radius: 50%;
  border: 1.5px solid var(--bulb-gold-core);
  opacity: 0;
  pointer-events: none;

  @media (prefers-reduced-motion: no-preference) {
    animation: chime-ring 0.85s cubic-bezier(0.16, 0.84, 0.44, 1) forwards;
  }
}

/* 2023 eight-layer capsule canopy */
.canopy {
  position: relative;
  inline-size: 100%;
  aspect-ratio: 360 / 400;
  z-index: 5;
}

.boughs {
  filter: saturate(.86) brightness(.90);
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  inline-size: 100%;
  block-size: 100%;
}

.bough {
  position: relative;
  border-radius: var(--radius-pill);
  box-shadow:
    inset 0 1.5px 0 var(--bough-rim),
    0 10px 22px var(--bough-shadow);
}

.bough-1 {
  background: linear-gradient(180deg, var(--bough-1-hi) 0%, var(--bough-1) 52%, var(--bough-1-lo) 100%);
}

.bough-2 {
  background: linear-gradient(180deg, var(--bough-2-hi) 0%, var(--bough-2) 52%, var(--bough-2-lo) 100%);
}

.bough-3 {
  background: linear-gradient(180deg, var(--bough-3-hi) 0%, var(--bough-3) 52%, var(--bough-3-lo) 100%);
}

.bough-4 {
  background: linear-gradient(180deg, var(--bough-4-hi) 0%, var(--bough-4) 52%, var(--bough-4-lo) 100%);
}

.garland {
  position: absolute;
  inset: 0;
  inline-size: 100%;
  block-size: 100%;
  stroke: var(--garland-wire);
  opacity: 0.72;
  transition: opacity 0.45s ease;
  pointer-events: none;
  z-index: 12;
}

.garland.is-warm {
  opacity: 1;
}

/* Eight playable blown-glass bulbs at 2023 grid coordinates */
.bulbs {
  position: absolute;
  inset: 0;
  z-index: 20;
}

.bulb-hit {
  --c-main: var(--bulb-gold);
  --c-core: var(--bulb-gold-core);
  --c-deep: var(--bulb-gold-deep);
  --c-glow: var(--bulb-gold-glow);
  --c-wash: var(--bulb-gold-wash);
  --c-label: var(--ink-on-bulb);
  --c-label-shadow: 0 1px 2px var(--ink-on-bulb-shadow);

  position: absolute;
  display: grid;
  place-items: center;
  inline-size: 12.8%;
  min-inline-size: 44px;
  min-block-size: 44px;
  aspect-ratio: 1;
  transform: translate(-50%, -50%);
  border-radius: 50%;
}

.tone-gold {
  --c-main: var(--bulb-gold);
  --c-core: var(--bulb-gold-core);
  --c-deep: var(--bulb-gold-deep);
  --c-glow: var(--bulb-gold-glow);
  --c-wash: var(--bulb-gold-wash);
  --c-label: var(--ink-on-gold);
  --c-label-shadow: none;
}

.tone-blue {
  --c-main: var(--bulb-blue);
  --c-core: var(--bulb-blue-core);
  --c-deep: var(--bulb-blue-deep);
  --c-glow: var(--bulb-blue-glow);
  --c-wash: var(--bulb-blue-wash);
}

.tone-red {
  --c-main: var(--bulb-red);
  --c-core: var(--bulb-red-core);
  --c-deep: var(--bulb-red-deep);
  --c-glow: var(--bulb-red-glow);
  --c-wash: var(--bulb-red-wash);
}

.tone-pink {
  --c-main: var(--bulb-pink);
  --c-core: var(--bulb-pink-core);
  --c-deep: var(--bulb-pink-deep);
  --c-glow: var(--bulb-pink-glow);
  --c-wash: var(--bulb-pink-wash);
}

.bulb-wash {
  position: absolute;
  inset: -44%;
  border-radius: 50%;
  background: radial-gradient(circle, var(--c-wash) 0%, transparent 66%);
  opacity: 0.28;
  transform: scale(0.74);
  transition:
    opacity 0.65s ease-out,
    transform 0.65s ease-out;
  pointer-events: none;
}

.bulb-ring {
  position: absolute;
  inset: 14%;
  border-radius: 50%;
  border: 2px solid var(--c-core);
  box-shadow: 0 0 6px var(--c-glow);
  opacity: 0;
  pointer-events: none;

  @media (prefers-reduced-motion: no-preference) {
    animation: chime-ring 0.34s ease-out forwards;
  }
}

.bulb-cap {
  position: absolute;
  inline-size: 18%;
  block-size: 9%;
  border-radius: 2px 2px 1px 1px;
  background: linear-gradient(90deg, var(--brass-deep), var(--brass-bright), var(--brass-deep));
  transform: translateY(-410%);
  pointer-events: none;
  z-index: 1;
}

.bulb-orb {
  position: relative;
  display: grid;
  place-items: center;
  inline-size: 68%;
  block-size: 68%;
  border-radius: 50%;
  background: radial-gradient(circle at 28% 24%, var(--c-core) 0%, var(--c-main) 32%, var(--c-deep) 100%);
  box-shadow:
    0 5px 12px var(--bulb-shade),
    0 0 10px var(--c-wash);
  transform: scale(1);
  transition:
    transform 0.42s cubic-bezier(0.22, 1, 0.36, 1),
    box-shadow 0.55s ease-out,
    filter 0.45s ease-out;
  z-index: 2;
}

.bulb-orb::before {
  content: '';
  position: absolute;
  inline-size: 21%;
  block-size: 13%;
  border-radius: 50%;
  background: var(--bulb-specular);
  transform: translate(-80%, -175%) rotate(-30deg);
  pointer-events: none;
}

.bulb-orb::after {
  content: '';
  position: absolute;
  inset: 0;
  border-radius: 50%;
  background: radial-gradient(circle at 46% 44%, var(--c-core) 0%, var(--c-main) 68%, transparent 100%);
  opacity: 0;
  transition: opacity 0.62s ease-out;
  pointer-events: none;
}

.bulb-index {
  position: relative;
  font-size: 0.72rem;
  font-weight: 600;
  line-height: 1;
  font-variant-numeric: tabular-nums;
  color: var(--c-label);
  text-shadow: var(--c-label-shadow);
  opacity: 0.9;
  transition: opacity 0.25s ease;
  z-index: 3;
}

.canopy.is-dim-labels .bulb-index {
  opacity: 0;
}

.bulb-hit:hover .bulb-orb {
  transform: scale(1.1);
  box-shadow:
    0 6px 14px var(--bulb-shade),
    0 0 18px var(--c-glow);
}

.bulb-hit:hover .bulb-index,
.bulb-hit:focus-visible .bulb-index {
  opacity: 0.96;
}

.bulb-hit:active .bulb-orb {
  transform: scale(0.95);
  transition-duration: 0.06s;
}

.bulb-hit.is-lit .bulb-wash {
  opacity: 1;
  transform: scale(1.22);
  transition-duration: 0.06s;
}

.bulb-hit.is-lit .bulb-orb {
  transform: scale(1.15);
  box-shadow:
    0 4px 14px var(--bulb-shade),
    0 0 26px var(--c-glow),
    0 0 44px var(--c-wash);
  transition-duration: 0.06s;
}

.bulb-hit.is-lit .bulb-index {
  color: var(--ink-on-gold);
  text-shadow: none;
}

.bulb-hit.is-lit .bulb-orb::after {
  opacity: 1;
  transition-duration: 0.05s;
}

.bulb-hit.is-lit .bulb-index {
  opacity: 0.92;
}

/* 2023 wooden trunk */
.trunk-zone {
  position: relative;
  display: flex;
  justify-content: center;
  inline-size: 100%;
  block-size: 13.8%;
  margin-block-start: -1.2%;
  z-index: 3;
}

.trunk {
  position: relative;
  display: block;
  inline-size: 13.89%;
  min-inline-size: 40px;
  block-size: 100%;
  padding: 0;
  z-index: 4;
}

.trunk:not(.is-interactive) {
  cursor: default;
}

.trunk-body {
  position: relative;
  display: block;
  inline-size: 100%;
  block-size: 100%;
  border-radius: 0 0 18px 18px;
  background: linear-gradient(90deg, var(--trunk-lo) 0%, var(--trunk-main) 38%, var(--trunk-hi) 68%, var(--trunk-lo) 100%);
  box-shadow: 0 10px 18px var(--trunk-shadow);
  transform-origin: 50% 0%;
}

.trunk-body.is-nudged {
  @media (prefers-reduced-motion: no-preference) {
    animation: trunk-shake 0.34s ease-out;
  }
}

.ground-mound {
  position: absolute;
  inset-block-end: -14%;
  inline-size: 76%;
  block-size: 32%;
  border-radius: 50%;
  background: radial-gradient(ellipse at 50% 45%, var(--snow-mound) 0%, var(--snow-mound-edge) 58%, transparent 76%);
  pointer-events: none;
  z-index: 0;
}

.trunk-cast {
  position: absolute;
  inset-block-end: -7%;
  inline-size: 28%;
  block-size: 16%;
  border-radius: 50%;
  background: radial-gradient(ellipse, var(--snow-trunk-cast) 0%, transparent 72%);
  pointer-events: none;
  z-index: 2;
}

@keyframes chime-ring {
  0% {
    opacity: 0.78;
    transform: scale(0.85);
  }
  100% {
    opacity: 0;
    transform: scale(2.45);
  }
}

@keyframes beacon-ripple {
  0% {
    opacity: 0.72;
    transform: scale(0.95);
  }
  75%,
  100% {
    opacity: 0;
    transform: scale(1.9);
  }
}

@keyframes star-breathe {
  0%,
  100% {
    opacity: 0.68;
    transform: scale(1.04);
  }
  50% {
    opacity: 0.98;
    transform: scale(1.22);
  }
}

@keyframes trunk-shake {
  0%,
  100% {
    transform: rotate(0deg);
  }
  25% {
    transform: rotate(-3.5deg);
  }
  65% {
    transform: rotate(2.6deg);
  }
}
</style>
