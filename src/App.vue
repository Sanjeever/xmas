<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { BellAudioEngine } from '@/audio/engine.ts'
import { createMelodyPlayer } from '@/audio/playback.ts'
import MelodyTrace from '@/components/MelodyTrace.vue'
import MusicTree, { type StarState } from '@/components/MusicTree.vue'
import ShareDialog from '@/components/ShareDialog.vue'
import SongPicker from '@/components/SongPicker.vue'
import type { Song } from '@/data/songs.ts'
import SnowfallLayer from '@/components/SnowfallLayer.vue'
import SnowplowPass from '@/components/SnowplowPass.vue'
import SnowmanEasterEgg from '@/components/SnowmanEasterEgg.vue'
import {
  BULBS,
  KEY_TO_BULB_INDEX,
  SNOWMAN_SECRET_SEQUENCE,
  TRUNK_UNLOCK_TAPS,
} from '@/data/tree.ts'
import {
  buildGiftUrl,
  clampDeltaMs,
  decodeMelody,
  getNoteOffsets,
  MAX_NOTES,
  readMelodyTokenFromHash,
  type MelodyNote,
} from '@/melody/codec.ts'

type ViewMode = 'compose' | 'gift' | 'broken'

const BULB_GLOW_MS = 320
const COMPOSE_LEAD_IN_MS = 100
const GIFT_LEAD_IN_MS = 520

const engine = new BellAudioEngine()

const mode = ref<ViewMode>('compose')
const snowPaused = ref(false)
const plowStarted = ref(false)
const audioError = ref('')
const shareOpen = ref(false)

const recordedNotes = ref<MelodyNote[]>([])
const draftMessage = ref('')
let lastRecordedAt: number | null = null
let draftSuspendedAt: number | null = null
const selectedSong = ref<Song | null>(null)
const songMessage = ref('')
const pickerOpen = ref(false)

const giftNotes = ref<MelodyNote[]>([])
const giftMessage = ref('')
const hasOpenedGift = ref(false)

const isPlaying = ref(false)
const isPaused = ref(false)
let playbackRequest = 0
const transportLabel = computed(() => {
  if (isPlaying.value) return '暂停'
  if (isPaused.value) return '继续'
  return mode.value === 'gift' ? '再听一遍' : '重听'
})
const playbackElapsedMs = ref(0)
const activePlaybackIndex = ref(-1)

const starSpark = ref(0)
const litBulbs = ref<boolean[]>(BULBS.map(() => false))
const pulseCounts = ref<number[]>(BULBS.map(() => 0))
const glowTimers: Array<number | undefined> = BULBS.map(() => undefined)

const snowmanVisible = ref(false)
const snowmanHop = ref(0)
const snowmanNotice = ref('')
const trunkNudge = ref(0)
let trunkTaps = 0
let recentNotes: number[] = []

const activeNotes = computed(() => {
  if (mode.value === 'gift') return giftNotes.value
  return selectedSong.value?.notes ?? recordedNotes.value
})
const shareMessage = computed({
  get: () => selectedSong.value ? songMessage.value : draftMessage.value,
  set: (message: string) => {
    if (selectedSong.value) songMessage.value = message
    else draftMessage.value = message
  },
})
const activeDurationMs = computed(() => getNoteOffsets(activeNotes.value).totalMs)

const shareUrl = computed(() => {
  if (mode.value !== 'compose' || activeNotes.value.length === 0) {
    return ''
  }
  return buildGiftUrl(window.location.href, {
    notes: activeNotes.value,
    message: shareMessage.value,
  })
})

const starState = computed<StarState>(() => {
  if (isPlaying.value) {
    return 'playing'
  }
  if (mode.value === 'gift') {
    return hasOpenedGift.value ? 'ready' : 'inviting'
  }
  if (mode.value === 'compose' && activeNotes.value.length > 0) {
    return 'ready'
  }
  return 'idle'
})

const starLabel = computed(() => {
  if (isPaused.value) return '继续播放旋律'
  if (isPlaying.value) {
    return '暂停旋律'
  }
  if (mode.value === 'gift') {
    return hasOpenedGift.value ? '再听一遍旋律' : '点亮树顶的星，听听这段旋律'
  }
  if (selectedSong.value) return `播放${selectedSong.value.title}`
  if (mode.value === 'compose' && recordedNotes.value.length > 0) {
    return '回放刚才弹过的旋律'
  }
  return '拨响树顶的星'
})

const player = createMelodyPlayer({
  onNote(index, note) {
    activePlaybackIndex.value = index
    const bulb = BULBS[note]
    if (!bulb) {
      return
    }
    flashBulb(note)
    checkSnowmanMelody(note)
    void engine.playBell(bulb.index, bulb.pan).catch(reportAudioFailure)
  },
  onProgress(elapsedMs) {
    playbackElapsedMs.value = elapsedMs
  },
  onComplete() {
    isPlaying.value = false
    activePlaybackIndex.value = -1
    playbackElapsedMs.value = 0
    if (!snowPaused.value && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      plowStarted.value = true
    }
  },
})

function reportAudioFailure() {
  audioError.value = '铃声引擎未能启动，请检查浏览器音频权限或 WebAssembly 支持。'
}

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

function stopPlayback() {
  playbackRequest++
  player.stop()
  isPaused.value = false
  isPlaying.value = false
  activePlaybackIndex.value = -1
  playbackElapsedMs.value = 0
}

async function startPlayback(withStarChime: boolean, leadInMs: number) {
  const notes = activeNotes.value
  if (notes.length === 0) {
    return
  }
  stopPlayback()
  const request = playbackRequest
  try {
    audioError.value = ''
    await engine.ensureReady()
  } catch {
    if (request === playbackRequest) reportAudioFailure()
    return
  }
  if (request !== playbackRequest) return

  starSpark.value += 1
  if (mode.value === 'gift') {
    hasOpenedGift.value = true
  }
  if (withStarChime) {
    void engine.playStar().catch(reportAudioFailure)
  }
  isPlaying.value = true
  activePlaybackIndex.value = -1
  playbackElapsedMs.value = 0
  player.start(notes, leadInMs)
}

function checkSnowmanMelody(noteIndex: number) {
  if (snowmanVisible.value) {
    return
  }
  recentNotes = [...recentNotes.slice(-(SNOWMAN_SECRET_SEQUENCE.length - 1)), noteIndex]
  const matched =
    recentNotes.length === SNOWMAN_SECRET_SEQUENCE.length &&
    recentNotes.every((note, idx) => note === SNOWMAN_SECRET_SEQUENCE[idx])
  if (matched) {
    recentNotes = []
    snowmanVisible.value = true
    snowmanHop.value += 1
    snowmanNotice.value = '2022 年会挥手的雪人从树后探出了头'
    void engine.playSnowman().catch(reportAudioFailure)
  }
}

async function handleTapTrunk() {
  trunkNudge.value += 1
  const currentStep = trunkTaps
  trunkTaps += 1

  if (trunkTaps >= TRUNK_UNLOCK_TAPS) {
    trunkTaps = 0
    snowmanVisible.value = !snowmanVisible.value
    if (snowmanVisible.value) {
      snowmanHop.value += 1
      snowmanNotice.value = '2022 年会挥手的雪人从树后探出了头'
      try {
        audioError.value = ''
        await engine.playSnowman()
      } catch {
        reportAudioFailure()
      }
      return
    }
    snowmanNotice.value = '雪人躲回了雪地后面'
  }

  try {
    audioError.value = ''
    await engine.playWoodTap(currentStep)
  } catch {
    reportAudioFailure()
  }
}

async function handleGreetSnowman() {
  snowmanHop.value += 1
  try {
    audioError.value = ''
    await engine.playSnowman()
  } catch {
    reportAudioFailure()
  }
}

async function handlePlayBulb(index: number) {
  const bulb = BULBS[index]
  if (!bulb) {
    return
  }

  if (mode.value === 'compose') {
    returnToDraft()
    if (recordedNotes.value.length < MAX_NOTES) {
      const now = performance.now()
      const dtMs =
        recordedNotes.value.length === 0 || lastRecordedAt === null
          ? 0
          : clampDeltaMs(now - lastRecordedAt)
      lastRecordedAt = now
      recordedNotes.value = [...recordedNotes.value, { note: index, dtMs }]
    }
  }

  flashBulb(index)
  checkSnowmanMelody(index)
  try {
    audioError.value = ''
    await engine.playBell(bulb.index, bulb.pan)
  } catch {
    reportAudioFailure()
  }
}

async function handlePressStar() {
  if (isPlaying.value) {
    player.pause()
    isPlaying.value = false
    isPaused.value = true
    return
  }
  if (isPaused.value) {
    player.resume()
    isPlaying.value = true
    isPaused.value = false
    return
  }
  if (mode.value === 'gift') {
    await startPlayback(true, GIFT_LEAD_IN_MS)
    return
  }
  if (mode.value === 'compose' && activeNotes.value.length > 0) {
    await startPlayback(false, COMPOSE_LEAD_IN_MS)
    return
  }
  starSpark.value += 1
  try {
    audioError.value = ''
    await engine.playStar()
  } catch {
    reportAudioFailure()
  }
}

function updateDraftClock() {
  const now = performance.now()
  if (selectedSong.value || pickerOpen.value) {
    draftSuspendedAt ??= now
  } else if (draftSuspendedAt !== null) {
    if (lastRecordedAt !== null) lastRecordedAt += now - draftSuspendedAt
    draftSuspendedAt = null
  }
}

function setPickerOpen(open: boolean) {
  pickerOpen.value = open
  updateDraftClock()
}

function selectSong(song: Song) {
  if (selectedSong.value?.title !== song.title) songMessage.value = ''
  selectedSong.value = song
  updateDraftClock()
  void startPlayback(false, COMPOSE_LEAD_IN_MS)
}

function returnToDraft() {
  stopPlayback()
  selectedSong.value = null
  songMessage.value = ''
  updateDraftClock()
}

function undoLastNote() {
  if (recordedNotes.value.length === 0) {
    return
  }
  stopPlayback()
  recordedNotes.value = recordedNotes.value.slice(0, -1)
  lastRecordedAt = recordedNotes.value.length > 0 ? performance.now() : null
}

function clearRecording() {
  stopPlayback()
  recordedNotes.value = []
  draftMessage.value = ''
  lastRecordedAt = null
}

function switchToCompose() {
  stopPlayback()
  shareOpen.value = false
  giftNotes.value = []
  giftMessage.value = ''
  hasOpenedGift.value = false
  recordedNotes.value = []
  draftMessage.value = ''
  lastRecordedAt = null
  mode.value = 'compose'

  if (window.location.hash) {
    const cleanUrl = `${window.location.pathname}${window.location.search}`
    window.history.pushState(null, '', cleanUrl)
  }
}

function syncFromHash() {
  pickerOpen.value = false
  returnToDraft()
  shareOpen.value = false
  snowmanVisible.value = false
  snowmanNotice.value = ''
  trunkTaps = 0
  recentNotes = []
  const token = readMelodyTokenFromHash(window.location.hash)
  if (token === null) {
    mode.value = 'compose'
    giftNotes.value = []
    giftMessage.value = ''
    hasOpenedGift.value = false
    return
  }
  const result = decodeMelody(token)
  if (!result.ok) {
    mode.value = 'broken'
    giftNotes.value = []
    giftMessage.value = ''
    hasOpenedGift.value = false
    return
  }
  mode.value = 'gift'
  giftNotes.value = result.gift.notes
  giftMessage.value = result.gift.message
  hasOpenedGift.value = false
}

function openShareDialog() {
  if (activeNotes.value.length === 0) {
    return
  }
  stopPlayback()
  shareOpen.value = true
}

function handleKeyDown(event: KeyboardEvent) {
  if (shareOpen.value || pickerOpen.value || event.repeat || event.metaKey || event.ctrlKey || event.altKey) {
    return
  }
  const target = event.target
  if (target instanceof HTMLElement && (target.isContentEditable || target.matches('input, textarea, select'))) {
    return
  }
  const index = KEY_TO_BULB_INDEX.get(event.key.toLowerCase())
  if (index !== undefined) {
    event.preventDefault()
    void handlePlayBulb(index)
  }
}

onMounted(() => {
  syncFromHash()
  engine.preload()
  window.addEventListener('hashchange', syncFromHash)
  window.addEventListener('popstate', syncFromHash)
  window.addEventListener('keydown', handleKeyDown)
})

onUnmounted(() => {
  stopPlayback()
  window.removeEventListener('hashchange', syncFromHash)
  window.removeEventListener('popstate', syncFromHash)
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
          v-if="mode === 'gift' && !hasOpenedGift && !isPlaying"
          type="button"
          class="quiet-link"
          @click="switchToCompose"
        >
          我来弹一首
        </button>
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
      <p v-if="mode === 'gift' && giftMessage" class="dedication">{{ giftMessage }}</p>

      <div class="tree-frame">
        <svg class="snow-horizon" viewBox="0 0 1440 160" preserveAspectRatio="none" aria-hidden="true">
          <defs>
            <linearGradient id="distant-snow" x2="0" y2="1" gradientUnits="objectBoundingBox">
              <stop stop-color="#4b697a" /><stop offset=".45" stop-color="#324c60" />
              <stop offset="1" stop-color="#263a4b" />
            </linearGradient>
          </defs>
          <path d="M0 29Q180 1 360 27T710 49Q890 54 1040 27T1440 19V160H0Z" fill="#334e60" />
          <path d="M0 55Q180 67 320 51T690 46Q865 59 1020 53T1440 32V160H0Z" fill="url(#distant-snow)" />
          <path d="M0 55Q180 67 320 51T690 46Q865 59 1020 53T1440 32" fill="none" stroke="#a5bece" opacity=".29" />
        </svg>
        <MusicTree
          :lit-bulbs="litBulbs"
          :pulse-counts="pulseCounts"
          :star-state="starState"
          :star-label="starLabel"
          :star-spark="starSpark"
          :dim-labels="mode === 'gift'"
          trunk-interactive
          :trunk-nudge="trunkNudge"
          @play-bulb="handlePlayBulb"
          @press-star="handlePressStar"
          @tap-trunk="handleTapTrunk"
        >
          <template #beside-trunk>
            <SnowmanEasterEgg
              :visible="snowmanVisible"
              :hop-count="snowmanHop"
              @greet="handleGreetSnowman"
            />
          </template>
        </MusicTree>
      </div>
      <p class="sr-only" role="status">{{ snowmanNotice }}</p>

      <section class="console" aria-label="旋律控制">
        <template v-if="mode === 'broken'">
          <p class="whisper">这段旋律走散了</p>
          <div class="controls">
            <button type="button" class="action-button is-primary" @click="switchToCompose">
              弹一首新的
            </button>
          </div>
        </template>

        <template v-else-if="mode === 'gift'">
          <MelodyTrace
            :notes="giftNotes"
            :elapsed-ms="playbackElapsedMs"
            :playing="isPlaying || isPaused"
            :active-index="activePlaybackIndex"
            :waiting="!hasOpenedGift && !isPlaying"
            :show-summary="hasOpenedGift || isPlaying"
          />
          <p v-if="!hasOpenedGift && !isPlaying" class="whisper">点亮树顶的星</p>
          <div v-else class="controls">
            <button type="button" class="action-button" @click="handlePressStar">
              {{ transportLabel }}
            </button>
            <button type="button" class="action-button is-primary" @click="switchToCompose">
              回寄一首
            </button>
          </div>
        </template>

        <template v-else>
          <p v-if="activeNotes.length === 0" class="whisper">轻点树灯，弹一段旋律寄给朋友</p>
          <template v-else>
            <p v-if="selectedSong" class="song-name">{{ selectedSong.title }}</p>
            <MelodyTrace
              :notes="activeNotes"
              :elapsed-ms="playbackElapsedMs"
              :playing="isPlaying || isPaused"
              :active-index="activePlaybackIndex"
            />
            <div class="controls">
              <button type="button" class="action-button" @click="handlePressStar">
                {{ transportLabel }}
              </button>
              <template v-if="!selectedSong">
                <button type="button" class="action-button" @click="undoLastNote">撤回</button>
                <button type="button" class="action-button" @click="clearRecording">清空</button>
              </template>
              <button v-else type="button" class="action-button" @click="returnToDraft">返回弹奏</button>
              <button type="button" class="action-button is-primary" @click="openShareDialog">
                寄给朋友
              </button>
            </div>
          </template>
          <SongPicker :selected="selectedSong" @select="selectSong" @open-change="setPickerOpen" />
        </template>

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
      <SnowplowPass v-if="plowStarted" :paused="snowPaused" />
    </div>

    <ShareDialog
      :open="shareOpen"
      :share-url="shareUrl"
      v-model:message="shareMessage"
      :note-count="activeNotes.length"
      :total-ms="activeDurationMs"
      @close="shareOpen = false"
    />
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
  padding: 1.15rem 1.5rem 0;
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

.quiet-link {
  min-block-size: 38px;
  padding: 0.35rem 0.85rem;
  border-radius: var(--radius-pill);
  border: 1px solid var(--surface-border);
  background: var(--surface-control);
  color: var(--ink-muted);
  font-size: 0.875rem;
  transition:
    background-color 0.2s ease,
    border-color 0.2s ease,
    color 0.2s ease;
}

.quiet-link:hover {
  background: var(--surface-control-hover);
  border-color: var(--surface-border-hover);
  color: var(--ink-primary);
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
  gap: 1.05rem;
  inline-size: min(100%, var(--stage-max-width));
  margin-inline: auto;
  padding: 0.5rem 1.25rem clamp(3.8rem, 8dvh, 5.5rem);
  z-index: 6;
}

.dedication {
  max-inline-size: min(90%, 30ch);
  font-family: var(--font-display);
  font-size: clamp(1.05rem, 2.2vw, 1.3rem);
  line-height: 1.5;
  color: var(--ink-primary);
  text-align: center;
  text-wrap: balance;
}

.tree-frame {
  position: relative;
  display: flex;
  justify-content: center;
  inline-size: 100%;
  container-type: inline-size;
}

.snow-horizon {
  position: absolute;
  top: calc(100% - 46px);
  left: 50%;
  width: 100vw;
  height: 150px;
  transform: translateX(-50%);
  pointer-events: none;
}

.tree-frame::before {
  content: '';
  position: absolute;
  top: calc(100% + 103px);
  width: 100vw;
  height: 100vh;
  background: var(--sky-horizon);
  pointer-events: none;
}

.console {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.55rem;
  inline-size: min(100%, 460px);
  min-block-size: 10.5rem;
}

.whisper {
  font-family: var(--font-display);
  font-size: 0.975rem;
  color: var(--ink-muted);
  text-align: center;
}

.song-name {
  font: 500 1.1rem var(--font-display);
  color: var(--brass-bright);
}

.controls {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: center;
  gap: 0.55rem;
}

.action-button {
  min-block-size: 38px;
  padding: 0.45rem 0.95rem;
  border-radius: var(--radius-pill);
  border: 1px solid var(--surface-border);
  background: var(--surface-control);
  color: var(--ink-primary);
  font-size: 0.875rem;
  font-weight: 500;
  transition:
    background-color 0.18s ease,
    border-color 0.18s ease,
    transform 0.14s ease;
}

.action-button:hover {
  background: var(--surface-control-hover);
  border-color: var(--surface-border-hover);
}

.action-button:active {
  background: var(--surface-control-active);
  transform: scale(0.97);
}

.action-button.is-primary {
  border-color: var(--brass-edge);
  background: var(--brass);
  color: var(--ink-on-brass);
  font-weight: 600;
  padding-inline: 1.15rem;
}

.action-button.is-primary:hover {
  background: var(--brass-bright);
}

.error-note {
  font-size: 0.875rem;
  color: var(--status-error);
  text-align: center;
}

.snowbank {
  position: absolute;
  inset-inline: 0;
  inset-block-end: 0;
  block-size: clamp(48px, 7dvh, 80px);
  pointer-events: none;
  z-index: 7;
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
