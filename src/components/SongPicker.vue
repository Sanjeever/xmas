<script setup lang="ts">
import { ref, useId } from 'vue'
import { SONGS, type Song } from '@/data/songs.ts'
import { getNoteOffsets } from '@/melody/codec.ts'
import { closeTopLayer } from '@/utils/topLayer.ts'

defineProps<{
  selected: Song | null
}>()

const emit = defineEmits<{
  select: [song: Song]
  openChange: [open: boolean]
}>()

const triggerRef = ref<HTMLButtonElement | null>(null)
const panelRef = ref<HTMLElement | null>(null)
const panelId = useId()
const isOpen = ref(false)

const options = SONGS.map(song => ({
  song,
  opening: song.notes
    .slice(0, 6)
    .map(note => note.note + 1)
    .join(' '),
  seconds: Math.round(getNoteOffsets(song.notes).totalMs / 1000),
}))

function hidePanel() {
  if (panelRef.value) {
    void closeTopLayer(panelRef.value, 'popover')
  }
}

function choose(song: Song) {
  hidePanel()
  emit('select', song)
}

function onBeforeToggle(event: Event) {
  const nextOpen = (event as ToggleEvent).newState === 'open'
  isOpen.value = nextOpen
  if (nextOpen) {
    panelRef.value?.removeAttribute('data-closing')
  }
  emit('openChange', nextOpen)
}

defineExpose({
  open() {
    const panel = panelRef.value as
      | (HTMLElement & {
          showPopover: (options?: { source?: HTMLElement }) => void
        })
      | null
    if (!panel) return
    if (triggerRef.value) {
      panel.showPopover({ source: triggerRef.value })
    } else {
      panel.showPopover()
    }
  },
})
</script>

<template>
  <div class="song-picker">
    <button
      ref="triggerRef"
      type="button"
      class="topbar-trigger"
      :class="{ 'is-active': isOpen || Boolean(selected) }"
      :popovertarget="panelId"
      aria-label="曲单"
      title="曲单">
      <svg
        viewBox="0 0 20 20"
        class="trigger-icon"
        fill="none"
        stroke="currentColor"
        stroke-width="1.45"
        aria-hidden="true">
        <path
          d="M8 14.2V4.8l8-1.9v9.2M8 7.9l8-1.9"
          stroke-linecap="round"
          stroke-linejoin="round" />
        <ellipse cx="5.7" cy="14.5" rx="2.3" ry="1.8" />
        <ellipse cx="13.7" cy="12.6" rx="2.3" ry="1.8" />
      </svg>
    </button>

    <section
      :id="panelId"
      ref="panelRef"
      popover="auto"
      aria-label="曲单"
      class="songs-panel"
      @beforetoggle="onBeforeToggle">
      <header class="panel-header">
        <h2 class="panel-title">曲单</h2>
        <button
          type="button"
          class="panel-close"
          aria-label="关闭曲单"
          @click="hidePanel">
          <svg viewBox="0 0 20 20" class="close-svg" aria-hidden="true">
            <path
              d="M5.5 5.5l9 9M14.5 5.5l-9 9"
              fill="none"
              stroke="currentColor"
              stroke-width="1.45"
              stroke-linecap="round" />
          </svg>
        </button>
      </header>
      <div class="song-list">
        <button
          v-for="{ song, opening, seconds } in options"
          :key="song.title"
          type="button"
          class="song-row"
          :class="{ 'is-selected': selected?.title === song.title }"
          :aria-label="`试听${song.title}`"
          @click="choose(song)">
          <span class="song-indicator" aria-hidden="true" />
          <span class="song-title">{{ song.title }}</span>
          <span class="song-opening" aria-hidden="true">{{ opening }}</span>
          <span class="song-duration">{{ seconds }} 秒</span>
        </button>
      </div>
    </section>
  </div>
</template>

<style>
.songs-panel {
  position: fixed;
  inset: 0;
  margin: auto;
  inline-size: min(332px, calc(100% - 2rem));
  block-size: fit-content;
  padding: 0.35rem 0;
  border: 1px solid var(--hairline-strong);
  border-radius: var(--radius-lg);
  background: var(--surface-panel);
  backdrop-filter: blur(14px);
  color: var(--ink-primary);
  box-shadow: var(--shadow-panel);
  opacity: 0;
  transition-property: opacity, transform, display, overlay;
  transition-duration: 0.22s;
  transition-timing-function: cubic-bezier(0.22, 1, 0.36, 1);
  transition-behavior: allow-discrete;

  @media (prefers-reduced-motion: no-preference) {
    transform: translateY(-6px) scale(0.98);
  }
}

.songs-panel:is(:popover-open, .\:popover-open):where(:not([data-closing])) {
  opacity: 1;

  @starting-style {
    opacity: 0;
  }

  @media (prefers-reduced-motion: no-preference) {
    transform: translateY(0) scale(1);

    @starting-style {
      transform: translateY(-6px) scale(0.98);
    }
  }
}

.songs-panel::backdrop {
  background-color: rgba(5, 9, 14, 0);
  transition-property: background-color, display, overlay;
  transition-duration: 0.22s;
  transition-timing-function: ease-out;
  transition-behavior: allow-discrete;
}

@supports (position-area: block-end) {
  .songs-panel {
    inset: auto;
    margin: 0.55rem 0 0;
    position-area: block-end span-inline-start;
    position-try-fallbacks:
      flip-block,
      flip-inline,
      flip-block flip-inline;
    inline-size: min(332px, 90vw);
  }
}

@media (max-width: 600px) {
  .songs-panel {
    position-area: none;
    inset: auto 0 0;
    margin: 0;
    inline-size: 100%;
    padding: 0.45rem 0 max(0.75rem, env(safe-area-inset-bottom));
    border-inline: 0;
    border-block-end: 0;
    border-radius: var(--radius-lg) var(--radius-lg) 0 0;

    @media (prefers-reduced-motion: no-preference) {
      transform: translateY(16px);
    }
  }

  .songs-panel:is(:popover-open, .\:popover-open):where(:not([data-closing])) {
    @media (prefers-reduced-motion: no-preference) {
      transform: translateY(0);

      @starting-style {
        transform: translateY(16px);
      }
    }
  }

  .songs-panel:is(:popover-open, .\:popover-open):where(
      :not([data-closing])
    )::backdrop {
    background-color: rgba(5, 9, 14, 0.42);

    @starting-style {
      background-color: rgba(5, 9, 14, 0);
    }
  }
}

@media (prefers-reduced-motion: reduce) {
  .songs-panel,
  .songs-panel::backdrop {
    transition-duration: 0.1s;
  }
}
</style>

<style scoped>
.topbar-trigger {
  display: grid;
  place-items: center;
  min-inline-size: 38px;
  min-block-size: 38px;
  border-radius: var(--radius-md);
  color: var(--ink-secondary);
  transition:
    color 0.18s ease,
    background-color 0.18s ease;
}

.topbar-trigger:hover {
  color: var(--ink-primary);
  background: var(--surface-hover);
}

.topbar-trigger.is-active {
  color: var(--brass-hi);
}

.trigger-icon {
  inline-size: 19px;
  block-size: 19px;
}

.panel-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0.35rem 0.6rem 0.35rem 1.05rem;
}

.panel-title {
  font-family: var(--font-display);
  font-size: 0.95rem;
  font-weight: 500;
  font-size-adjust: from-font;
  letter-spacing: 0.06em;
  color: var(--ink-secondary);
}

.panel-close {
  display: grid;
  place-items: center;
  min-inline-size: 34px;
  min-block-size: 34px;
  border-radius: var(--radius-md);
  color: var(--ink-muted);
  transition:
    color 0.16s ease,
    background-color 0.16s ease;
}

.panel-close:hover {
  color: var(--ink-primary);
  background: var(--surface-hover);
}

.close-svg {
  inline-size: 16px;
  block-size: 16px;
}

.song-list {
  display: flex;
  flex-direction: column;
}

.song-row {
  position: relative;
  display: flex;
  align-items: center;
  gap: 0.7rem;
  inline-size: 100%;
  min-block-size: 48px;
  padding: 0.55rem 1.1rem;
  border-block-start: 1px solid var(--hairline);
  text-align: start;
  transition: background-color 0.16s ease;
}

.song-row:hover {
  background: var(--surface-hover);
}

.song-indicator {
  inline-size: 2px;
  block-size: 14px;
  border-radius: 1px;
  background: transparent;
  transition: background-color 0.16s ease;
}

.song-row.is-selected .song-indicator {
  background: var(--brass);
}

.song-row:hover:not(.is-selected) .song-indicator {
  background: var(--brass-hairline);
}

.song-title {
  font-family: var(--font-display);
  font-size: 0.96rem;
  font-size-adjust: from-font;
  color: var(--ink-primary);
  transition: color 0.16s ease;
}

.song-row.is-selected .song-title,
.song-row:hover .song-title {
  color: var(--brass-hi);
}

.song-opening {
  margin-inline-start: auto;
  font-family: var(--font-mono);
  font-size: 0.72rem;
  letter-spacing: 0.05em;
  color: var(--ink-subtle);
}

.song-duration {
  inline-size: 2.9em;
  text-align: end;
  font-size: 0.75rem;
  font-variant-numeric: tabular-nums;
  color: var(--ink-muted);
}
</style>
