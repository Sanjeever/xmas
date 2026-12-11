<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'
import { BellAudioEngine } from '@/audio/engine.ts'
import MusicTree from '@/components/MusicTree.vue'
import SnowfallLayer from '@/components/SnowfallLayer.vue'
import { BULBS, KEY_TO_BULB_INDEX } from '@/data/tree.ts'

const BULB_GLOW_MS = 640

const engine = new BellAudioEngine()
const snowPaused = ref(false)
const audioError = ref('')
const starSpark = ref(0)
const litBulbs = ref<boolean[]>(BULBS.map(() => false))
const pulseCounts = ref<number[]>(BULBS.map(() => 0))

const glowTimers: Array<number | undefined> = BULBS.map(() => undefined)

function flashBulb(index: number) {
  const previous = glowTimers[index]
  if (previous !== undefined) {
    window.clearTimeout(previous)
  }
  litBulbs.value = litBulbs.value.with(index, true)
  pulseCounts.value = pulseCounts.value.with(index, pulseCounts.value[index]! + 1)
  glowTimers[index] = window.setTimeout(() => {
    litBulbs.value = litBulbs.value.with(index, false)
    glowTimers[index] = undefined
  }, BULB_GLOW_MS)
}

async function handlePlayBulb(index: number) {
  const bulb = BULBS[index]
  if (!bulb) {
    return
  }
  flashBulb(index)
  try {
    audioError.value = ''
    await engine.playBell(bulb.index, bulb.pan)
  } catch {
    audioError.value = '铃声引擎未能启动，请检查浏览器音频权限或 WebAssembly 支持。'
  }
}

async function handlePressStar() {
  starSpark.value += 1
  try {
    audioError.value = ''
    await engine.playStar()
  } catch {
    audioError.value = '铃声引擎未能启动，请检查浏览器音频权限或 WebAssembly 支持。'
  }
}

function handleKeyDown(event: KeyboardEvent) {
  if (event.repeat || event.metaKey || event.ctrlKey || event.altKey) {
    return
  }
  const target = event.target as HTMLElement | null
  if (target && (target.isContentEditable || target.matches('input, textarea, select'))) {
    return
  }
  const index = KEY_TO_BULB_INDEX.get(event.key.toLowerCase())
  if (index !== undefined) {
    event.preventDefault()
    void handlePlayBulb(index)
  }
}

onMounted(() => {
  engine.preload()
  window.addEventListener('keydown', handleKeyDown)
})

onUnmounted(() => {
  window.removeEventListener('keydown', handleKeyDown)
  for (const timer of glowTimers) {
    if (timer !== undefined) {
      window.clearTimeout(timer)
    }
  }
  engine.dispose()
})
</script>

<template>
  <div class="page">
    <SnowfallLayer :paused="snowPaused" />

    <header class="topbar">
      <div class="brand">
        <h1 class="brand-title">八音树</h1>
        <span class="brand-year">2026</span>
      </div>
      <div class="topbar-actions">
        <button
          type="button"
          class="icon-button"
          :aria-label="snowPaused ? '继续飘雪' : '暂停飘雪'"
          :title="snowPaused ? '继续飘雪' : '暂停飘雪'"
          @click="snowPaused = !snowPaused"
        >
          <svg v-if="snowPaused" viewBox="0 0 20 20" class="icon-svg" aria-hidden="true">
            <path d="M7 4.8 15.2 10 7 15.2Z" fill="currentColor" />
          </svg>
          <svg v-else viewBox="0 0 20 20" class="icon-svg" aria-hidden="true">
            <path
              d="M10 2.5v15M3.5 6.25l13 7.5M16.5 6.25l-13 7.5M8.2 4.3 10 6l1.8-1.7M8.2 15.7 10 14l1.8 1.7"
              fill="none"
              stroke="currentColor"
              stroke-width="1.4"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </svg>
        </button>
      </div>
    </header>

    <main class="stage">
      <div class="tree-frame">
        <MusicTree
          :lit-bulbs="litBulbs"
          :pulse-counts="pulseCounts"
          star-state="idle"
          star-label="拨响树顶的星"
          :star-spark="starSpark"
          @play-bulb="handlePlayBulb"
          @press-star="handlePressStar"
        />
      </div>

      <section class="console" aria-label="演奏状态">
        <p class="whisper">轻点树上的灯，弹一小段旋律</p>
        <p v-if="audioError" class="error-note" role="alert">{{ audioError }}</p>
      </section>
    </main>

    <div class="snowbank" aria-hidden="true">
      <svg class="snowbank-svg" viewBox="0 0 1440 160" preserveAspectRatio="none">
        <path
          d="M0 78 Q 340 24 720 60 T 1440 52 L 1440 160 L 0 160 Z"
          class="snowbank-far"
        />
        <path
          d="M0 94 Q 390 44 740 72 T 1440 82 L 1440 160 L 0 160 Z"
          class="snowbank-near"
        />
      </svg>
    </div>
  </div>
</template>

<style scoped>
.page {
  position: relative;
  display: grid;
  grid-template-rows: auto 1fr;
  min-block-size: 100dvh;
  overflow: clip;
}

.topbar {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: space-between;
  inline-size: min(100%, var(--stage-max-width));
  margin-inline: auto;
  padding: 1.25rem 1.5rem 0;
  z-index: 10;
}

.brand {
  display: flex;
  align-items: baseline;
  gap: 0.6rem;
}

.brand-title {
  font-family: var(--font-display);
  font-size: clamp(1.25rem, 2.4vw, 1.55rem);
  font-weight: 500;
  color: var(--ink-primary);
  overflow-wrap: break-word;
  min-width: 0;
}

.brand-year {
  font-size: 0.875rem;
  font-variant-numeric: tabular-nums;
  color: var(--ink-subtle);
}

.topbar-actions {
  display: flex;
  align-items: center;
  gap: 0.625rem;
}

.icon-button {
  display: grid;
  place-items: center;
  min-inline-size: 38px;
  min-block-size: 38px;
  border-radius: var(--radius-pill);
  border: 1px solid var(--surface-border);
  background: var(--surface-control);
  color: var(--ink-muted);
  transition:
    background-color 0.2s ease,
    border-color 0.2s ease,
    color 0.2s ease;
}

.icon-button:hover {
  background: var(--surface-control-hover);
  border-color: var(--surface-border-hover);
  color: var(--ink-primary);
}

.icon-svg {
  inline-size: 18px;
  block-size: 18px;
}

.stage {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 1.35rem;
  inline-size: min(100%, var(--stage-max-width));
  margin-inline: auto;
  padding: 0.75rem 1.25rem 2.25rem;
  z-index: 6;
}

.tree-frame {
  display: flex;
  justify-content: center;
  inline-size: 100%;
  container-type: inline-size;
}

.console {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.75rem;
  inline-size: min(100%, 440px);
  min-block-size: 4.75rem;
}

.whisper {
  font-family: var(--font-display);
  font-size: 0.975rem;
  color: var(--ink-muted);
  text-align: center;
}

.error-note {
  font-size: 0.875rem;
  color: var(--status-error);
  text-align: center;
}

.snowbank {
  position: fixed;
  inset-inline: 0;
  inset-block-end: 0;
  block-size: clamp(72px, 12dvh, 128px);
  pointer-events: none;
  z-index: 1;
}

.snowbank-svg {
  display: block;
  inline-size: 100%;
  block-size: 100%;
}

.snowbank-far {
  fill: var(--snow-far);
  opacity: 0.55;
}

.snowbank-near {
  fill: var(--snow-top);
  opacity: 0.14;
}
</style>
