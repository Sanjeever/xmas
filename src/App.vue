<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { BellAudioEngine } from '@/audio/engine.ts'
import { createMelodyPlayer } from '@/audio/playback.ts'
import MelodyTrace from '@/components/MelodyTrace.vue'
import MusicBoxStage from '@/components/MusicBoxStage.vue'
import ShareDialog from '@/components/ShareDialog.vue'
import SongPicker from '@/components/SongPicker.vue'
import type { Song } from '@/data/songs.ts'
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
import type { StarState } from '@/scene/buildTree.ts'

type ViewMode = 'compose' | 'gift' | 'broken'

const COMPOSE_LEAD_IN_MS = 100
const GIFT_LEAD_IN_MS = 520

const engine = new BellAudioEngine()

const stageRef = ref<InstanceType<typeof MusicBoxStage> | null>(null)
const pickerRef = ref<InstanceType<typeof SongPicker> | null>(null)

const mode = ref<ViewMode>('compose')
const snowPaused = ref(false)
const labelsPinned = ref<boolean | null>(null)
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
const playbackElapsedMs = ref(0)
const activePlaybackIndex = ref(-1)

const snowmanVisible = ref(false)
const snowmanNotice = ref('')
let trunkTaps = 0
let recentNotes: number[] = []

const activeNotes = computed(() => {
  if (mode.value === 'gift') return giftNotes.value
  return selectedSong.value?.notes ?? recordedNotes.value
})

const shareMessage = computed({
  get: () => (selectedSong.value ? songMessage.value : draftMessage.value),
  set: (message: string) => {
    if (selectedSong.value) songMessage.value = message
    else draftMessage.value = message
  },
})

const activeDurationMs = computed(
  () => getNoteOffsets(activeNotes.value).totalMs
)

const shareUrl = computed(() => {
  if (mode.value !== 'compose' || activeNotes.value.length === 0) {
    return ''
  }
  return buildGiftUrl(window.location.href, {
    notes: activeNotes.value,
    message: shareMessage.value,
  })
})

const giftWaiting = computed(
  () =>
    mode.value === 'gift' &&
    !hasOpenedGift.value &&
    !isPlaying.value &&
    !isPaused.value
)

const labelsMode = computed<'visible' | 'quiet' | 'hidden'>(() => {
  if (labelsPinned.value === true) return 'visible'
  if (labelsPinned.value === false) return 'hidden'
  if (mode.value === 'compose' && activeNotes.value.length === 0)
    return 'visible'
  return 'quiet'
})

const transportLabel = computed(() => {
  if (isPlaying.value) return '暂停'
  if (isPaused.value) return '继续'
  return mode.value === 'gift' ? '再听一遍' : '重听'
})

const starState = computed<StarState>(() => {
  if (isPlaying.value) return 'playing'
  if (mode.value === 'gift') {
    return hasOpenedGift.value || isPaused.value ? 'ready' : 'inviting'
  }
  if (mode.value === 'compose' && activeNotes.value.length > 0) {
    return 'ready'
  }
  return 'idle'
})

const starLabel = computed(() => {
  if (isPaused.value) return '继续播放旋律'
  if (isPlaying.value) return '暂停旋律'
  if (mode.value === 'gift') {
    return hasOpenedGift.value ? '再听一遍旋律' : '点亮树顶的星，聆听这段旋律'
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
    if (!bulb) return
    stageRef.value?.triggerBulb(note, 0.88)
    checkSnowmanMelody(note)
    void engine.playBell(bulb.index, bulb.pan, 0.88).catch(reportAudioFailure)
  },
  onProgress(elapsedMs) {
    playbackElapsedMs.value = elapsedMs
  },
  onComplete() {
    isPlaying.value = false
    isPaused.value = false
    activePlaybackIndex.value = -1
    playbackElapsedMs.value = 0
    if (
      !shareOpen.value &&
      !snowPaused.value &&
      !window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      plowStarted.value = true
    }
  },
})

function reportAudioFailure() {
  audioError.value =
    '铃声引擎未能启动，请检查浏览器音频权限或 WebAssembly 支持。'
}

function toggleLabels() {
  labelsPinned.value = labelsMode.value !== 'visible'
}

function openSongPicker() {
  pickerRef.value?.open()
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
  if (notes.length === 0) return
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

  stageRef.value?.triggerStarSpark()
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

function handleSeek(positionMs: number) {
  const notes = activeNotes.value
  if (notes.length === 0) return
  if (mode.value === 'gift') {
    hasOpenedGift.value = true
  }
  const reachedIndex = player.seek(positionMs, notes)
  activePlaybackIndex.value = reachedIndex
  playbackElapsedMs.value = positionMs
  if (!isPlaying.value) {
    isPaused.value = true
  }
}

async function toggleSharePreview() {
  if (isPlaying.value) {
    stopPlayback()
    return
  }
  await startPlayback(false, COMPOSE_LEAD_IN_MS)
}

function closeShareDialog() {
  shareOpen.value = false
  stopPlayback()
}

function checkSnowmanMelody(noteIndex: number) {
  if (snowmanVisible.value) return
  recentNotes = [
    ...recentNotes.slice(-(SNOWMAN_SECRET_SEQUENCE.length - 1)),
    noteIndex,
  ]
  const matched =
    recentNotes.length === SNOWMAN_SECRET_SEQUENCE.length &&
    recentNotes.every((note, idx) => note === SNOWMAN_SECRET_SEQUENCE[idx])
  if (matched) {
    recentNotes = []
    snowmanVisible.value = true
    stageRef.value?.triggerSnowmanHop()
    snowmanNotice.value = '2022 年会挥手的雪人从树后探出了头'
    void engine.playSnowman().catch(reportAudioFailure)
  }
}

async function handleTapTrunk() {
  stageRef.value?.triggerTrunkNudge()
  const currentStep = trunkTaps
  trunkTaps += 1

  if (trunkTaps >= TRUNK_UNLOCK_TAPS) {
    trunkTaps = 0
    snowmanVisible.value = !snowmanVisible.value
    if (snowmanVisible.value) {
      stageRef.value?.triggerSnowmanHop()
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
  stageRef.value?.triggerSnowmanHop()
  try {
    audioError.value = ''
    await engine.playSnowman()
  } catch {
    reportAudioFailure()
  }
}

async function handlePlayBulb(index: number, pan?: number, velocity = 0.9) {
  const bulb = BULBS[index]
  if (!bulb) return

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

  stageRef.value?.triggerBulb(index, velocity)
  checkSnowmanMelody(index)
  try {
    audioError.value = ''
    await engine.playBell(bulb.index, pan ?? bulb.pan, velocity)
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
    try {
      audioError.value = ''
      await engine.ensureReady()
    } catch {
      reportAudioFailure()
      return
    }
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
  stageRef.value?.triggerStarSpark()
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
  if (recordedNotes.value.length === 0) return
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
  plowStarted.value = false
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
  plowStarted.value = false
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
  if (activeNotes.value.length === 0) return
  stopPlayback()
  shareOpen.value = true
}

function handleKeyDown(event: KeyboardEvent) {
  if (
    shareOpen.value ||
    pickerOpen.value ||
    event.repeat ||
    event.metaKey ||
    event.ctrlKey ||
    event.altKey
  ) {
    return
  }
  const target = event.target
  if (
    target instanceof HTMLElement &&
    (target.isContentEditable || target.matches('input, textarea, select'))
  ) {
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
  engine.dispose()
})
</script>

<template>
  <div class="page">
    <MusicBoxStage
      ref="stageRef"
      :star-state="starState"
      :star-label="starLabel"
      :snow-paused="snowPaused"
      :snowman-visible="snowmanVisible"
      :plow-started="plowStarted"
      :labels-mode="labelsMode"
      :idle-hint="mode === 'compose' && activeNotes.length === 0"
      :gift-focus="mode === 'gift' && isPlaying"
      :gift-waiting="giftWaiting"
      @play-bulb="handlePlayBulb"
      @press-star="handlePressStar"
      @tap-trunk="handleTapTrunk"
      @greet-snowman="handleGreetSnowman" />

    <header class="topbar">
      <div class="brand">
        <h1 class="brand-title">八音树</h1>
        <span class="brand-year">2026</span>
      </div>

      <div class="topbar-actions">
        <button
          v-if="giftWaiting"
          type="button"
          class="text-action"
          @click="switchToCompose">
          我来弹一首
        </button>

        <SongPicker
          v-if="mode === 'compose'"
          ref="pickerRef"
          :selected="selectedSong"
          @select="selectSong"
          @open-change="setPickerOpen" />

        <button
          type="button"
          class="icon-button"
          :class="{
            'is-active': labelsMode === 'visible',
            'is-muted': labelsMode === 'hidden',
          }"
          :aria-pressed="labelsMode === 'visible'"
          :aria-label="labelsMode === 'visible' ? '隐藏标号' : '显示标号'"
          :title="labelsMode === 'visible' ? '隐藏标号' : '显示标号'"
          @click="toggleLabels">
          <svg
            viewBox="0 0 20 20"
            class="icon-svg"
            fill="none"
            stroke="currentColor"
            stroke-width="1.45"
            aria-hidden="true">
            <path
              d="M7.5 4.2 6.2 15.8M13.8 4.2 12.5 15.8M4.3 7.8h11.6M3.8 12.4h11.6"
              stroke-linecap="round" />
            <path
              v-if="labelsMode === 'hidden'"
              d="M3.5 3.5 16.5 16.5"
              stroke-width="1.6"
              stroke-linecap="round" />
          </svg>
        </button>

        <button
          type="button"
          class="icon-button"
          :class="{ 'is-muted': snowPaused }"
          :aria-pressed="snowPaused"
          :aria-label="snowPaused ? '继续飘雪' : '暂停飘雪'"
          :title="snowPaused ? '继续飘雪' : '暂停飘雪'"
          @click="snowPaused = !snowPaused">
          <svg
            viewBox="0 0 20 20"
            class="icon-svg"
            fill="none"
            stroke="currentColor"
            stroke-width="1.4"
            aria-hidden="true">
            <path
              d="M10 2.7v14.6M3.7 6.35l12.6 7.3M16.3 6.35l-12.6 7.3M8.3 4.5 10 6.1l1.7-1.6M8.3 15.5 10 13.9l1.7 1.6"
              stroke-linecap="round"
              stroke-linejoin="round" />
            <path
              v-if="snowPaused"
              d="M3.5 3.5 16.5 16.5"
              stroke-width="1.65"
              stroke-linecap="round" />
          </svg>
        </button>
      </div>
    </header>

    <p v-if="mode === 'gift' && giftMessage" class="dedication">
      {{ giftMessage }}
    </p>

    <p class="sr-only" role="status">{{ snowmanNotice }}</p>

    <footer class="console" aria-label="旋律控制">
      <template v-if="mode === 'broken'">
        <div class="empty-bar">
          <p class="whisper">这段旋律走散了</p>
          <button type="button" class="primary-button" @click="switchToCompose">
            弹一首新的
          </button>
        </div>
      </template>

      <template v-else-if="mode === 'gift'">
        <template v-if="giftWaiting">
          <MelodyTrace
            :notes="giftNotes"
            :elapsed-ms="0"
            :playing="false"
            :active-index="-1"
            waiting
            :interactive="false"
            :show-summary="false" />
          <button type="button" class="invite-button" @click="handlePressStar">
            点亮树顶星，聆听这段旋律
          </button>
        </template>

        <template v-else>
          <MelodyTrace
            :notes="giftNotes"
            :elapsed-ms="playbackElapsedMs"
            :playing="isPlaying || isPaused"
            :active-index="activePlaybackIndex"
            @seek="handleSeek" />
          <div class="action-bar">
            <div class="action-group">
              <button
                type="button"
                class="text-action"
                @click="handlePressStar">
                {{ transportLabel }}
              </button>
            </div>
            <button
              type="button"
              class="primary-button"
              @click="switchToCompose">
              回寄一首
            </button>
          </div>
        </template>
      </template>

      <template v-else>
        <div v-if="activeNotes.length === 0" class="empty-bar">
          <p class="whisper">轻点树灯，弹一段旋律寄给朋友</p>
          <span class="dot-sep" aria-hidden="true">·</span>
          <button type="button" class="inline-link" @click="openSongPicker">
            选首曲子
          </button>
        </div>

        <template v-else>
          <p v-if="selectedSong" class="song-name">{{ selectedSong.title }}</p>
          <MelodyTrace
            :notes="activeNotes"
            :elapsed-ms="playbackElapsedMs"
            :playing="isPlaying || isPaused"
            :active-index="activePlaybackIndex"
            @seek="handleSeek" />
          <div class="action-bar">
            <div class="action-group">
              <button
                type="button"
                class="text-action"
                @click="handlePressStar">
                {{ transportLabel }}
              </button>
              <span class="bar-divider" aria-hidden="true" />
              <template v-if="!selectedSong">
                <button type="button" class="text-action" @click="undoLastNote">
                  撤回
                </button>
                <button
                  type="button"
                  class="text-action"
                  @click="clearRecording">
                  清空
                </button>
              </template>
              <template v-else>
                <button
                  type="button"
                  class="text-action"
                  @click="openSongPicker">
                  换曲
                </button>
                <button
                  type="button"
                  class="text-action"
                  @click="returnToDraft">
                  返回自弹
                </button>
              </template>
            </div>
            <button
              type="button"
              class="primary-button"
              @click="openShareDialog">
              封存寄出
            </button>
          </div>
        </template>
      </template>

      <p v-if="audioError" class="error-note" role="alert">{{ audioError }}</p>
    </footer>

    <ShareDialog
      :open="shareOpen"
      :share-url="shareUrl"
      v-model:message="shareMessage"
      :notes="activeNotes"
      :total-ms="activeDurationMs"
      :preview-playing="shareOpen && isPlaying"
      :preview-elapsed-ms="playbackElapsedMs"
      :preview-active-index="activePlaybackIndex"
      @close="closeShareDialog"
      @toggle-preview="toggleSharePreview" />
  </div>
</template>

<style scoped>
.page {
  position: relative;
  inline-size: 100%;
  block-size: 100dvh;
  overflow: clip;
}

/* Faint monochrome grain prevents subtle 8-bit radial banding across the dark room vignette. */
.page::after {
  content: '';
  position: absolute;
  inset: 0;
  pointer-events: none;
  z-index: 2;
  opacity: 0.032;
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='2' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E");
}

.topbar {
  position: absolute;
  inset-block-start: 0;
  inset-inline: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  inline-size: min(100%, var(--stage-max-width));
  margin-inline: auto;
  padding: max(1.05rem, env(safe-area-inset-top)) clamp(1.1rem, 3vw, 1.75rem) 0;
  pointer-events: none;
  z-index: 10;
}

.brand,
.topbar-actions {
  pointer-events: auto;
  display: flex;
  align-items: center;
}

.brand {
  align-items: baseline;
  gap: 0.58rem;
}

.brand-title {
  font-family: var(--font-display);
  font-size: clamp(1.22rem, 2.2vw, 1.48rem);
  font-weight: 500;
  font-size-adjust: from-font;
  letter-spacing: 0.06em;
  color: var(--ink-primary);
}

.brand-year {
  font-family: var(--font-display);
  font-size: 0.85rem;
  font-size-adjust: from-font;
  font-variant-numeric: tabular-nums;
  letter-spacing: 0.08em;
  color: var(--ink-subtle);
}

.topbar-actions {
  gap: 0.25rem;
}

.icon-button {
  display: grid;
  place-items: center;
  min-inline-size: 38px;
  min-block-size: 38px;
  border-radius: var(--radius-md);
  color: var(--ink-secondary);
  transition:
    color 0.18s ease,
    background-color 0.18s ease,
    opacity 0.18s ease;
}

.icon-button:hover {
  color: var(--ink-primary);
  background: var(--surface-hover);
}

.icon-button.is-active {
  color: var(--brass-hi);
}

.icon-button.is-muted {
  color: var(--ink-subtle);
}

.icon-svg {
  inline-size: 18px;
  block-size: 18px;
}

.dedication {
  position: absolute;
  inset-block-start: max(1.18rem, 2.8dvh);
  inset-inline: 50%;
  transform: translateX(-50%);
  inline-size: min(44vw, 28ch);
  font-family: var(--font-display);
  font-size: clamp(1rem, 1.9vw, 1.22rem);
  font-size-adjust: from-font;
  line-height: 1.45;
  letter-spacing: 0.03em;
  color: var(--ink-primary);
  text-align: center;
  text-wrap: balance;
  text-shadow: 0 2px 16px rgba(5, 9, 14, 0.82);
  pointer-events: none;
  z-index: 8;
}

@media (max-width: 760px) {
  .dedication {
    inset-block-start: clamp(5rem, 12.5dvh, 7.2rem);
    inline-size: min(calc(100% - 2.5rem), 26ch);
  }
}

.console {
  position: absolute;
  inset-block-end: 0;
  inset-inline: 50%;
  transform: translateX(-50%);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.42rem;
  inline-size: min(calc(100% - 2rem), 432px);
  padding-block-end: max(
    clamp(1.1rem, 3.2dvh, 2rem),
    env(safe-area-inset-bottom)
  );
  pointer-events: none;
  z-index: 10;
}

.console > * {
  pointer-events: auto;
}

.empty-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: center;
  gap: 0.55rem;
  min-block-size: 40px;
}

.whisper {
  font-family: var(--font-display);
  font-size: 0.94rem;
  font-size-adjust: from-font;
  letter-spacing: 0.03em;
  color: var(--ink-secondary);
}

.dot-sep {
  color: var(--ink-subtle);
}

.inline-link,
.invite-button {
  min-block-size: 36px;
  padding: 0.2rem 0.15rem;
  font-family: var(--font-display);
  font-size: 0.94rem;
  font-size-adjust: from-font;
  letter-spacing: 0.04em;
  color: var(--brass-hi);
  border-block-end: 1px solid var(--brass-hairline);
  transition:
    color 0.18s ease,
    border-color 0.18s ease;
}

.inline-link:hover,
.invite-button:hover {
  color: var(--ink-primary);
  border-block-end-color: var(--brass-hi);
}

.song-name {
  font-family: var(--font-display);
  font-size: 0.98rem;
  font-weight: 500;
  font-size-adjust: from-font;
  letter-spacing: 0.06em;
  color: var(--brass-hi);
  pointer-events: none;
}

.action-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  inline-size: 100%;
  padding-block-start: 0.22rem;
}

.action-group {
  display: flex;
  align-items: center;
  gap: 0.15rem;
  min-inline-size: 0;
}

.text-action {
  min-block-size: 36px;
  padding: 0.3rem 0.58rem;
  border-radius: var(--radius-md);
  font-size: 0.875rem;
  color: var(--ink-secondary);
  white-space: nowrap;
  transition:
    color 0.16s ease,
    background-color 0.16s ease;
}

.text-action:hover {
  color: var(--ink-primary);
  background: var(--surface-hover);
}

.text-action:active {
  background: var(--surface-active);
}

.bar-divider {
  inline-size: 1px;
  block-size: 13px;
  margin-inline: 0.18rem;
  background: var(--hairline-strong);
}

.primary-button {
  min-block-size: 36px;
  padding: 0.35rem 1.02rem;
  border-radius: var(--radius-md);
  background: linear-gradient(180deg, var(--brass-hi) 0%, var(--brass) 100%);
  color: var(--ink-on-brass);
  font-size: 0.86rem;
  font-weight: 600;
  letter-spacing: 0.02em;
  white-space: nowrap;
  box-shadow: 0 6px 18px rgba(4, 8, 14, 0.36);
  transition:
    filter 0.16s ease,
    transform 0.14s ease;
}

.primary-button:hover {
  filter: brightness(1.06);
}

.primary-button:active {
  transform: scale(0.98);
}

.error-note {
  font-size: 0.8125rem;
  color: var(--status-error);
  text-align: center;
}

@media (max-width: 420px) {
  .text-action {
    padding-inline: 0.42rem;
    font-size: 0.83rem;
  }

  .primary-button {
    padding-inline: 0.82rem;
    font-size: 0.83rem;
  }
}
</style>
