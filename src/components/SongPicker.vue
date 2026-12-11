<script setup lang="ts">
import { ref, useId } from 'vue'
import { SONGS, type Song } from '@/data/songs.ts'
import { getNoteOffsets } from '@/melody/codec.ts'

defineProps<{ selected: Song | null }>()
const emit = defineEmits<{ select: [song: Song], openChange: [open: boolean] }>()
const panel = ref<HTMLElement | null>(null)
const panelId = useId()
const options = SONGS.map(song => ({
  song,
  opening: song.notes.slice(0, 6).map(note => note.note + 1).join(' '),
  seconds: Math.round(getNoteOffsets(song.notes).totalMs / 1000),
}))

function choose(song: Song) {
  panel.value?.hidePopover()
  emit('select', song)
}
</script>

<template>
  <div class="song-picker">
    <button class="picker-trigger" type="button" :popovertarget="panelId">
      <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true">
        <path d="M8 14V5l8-2v9M8 8l8-2" />
        <ellipse cx="5.5" cy="14.5" rx="2.5" ry="2" /><ellipse cx="13.5" cy="12.5" rx="2.5" ry="2" />
      </svg>
      {{ selected ? '换首曲子' : '选首曲子' }}
    </button>
    <section :id="panelId" ref="panel" popover="auto" aria-label="选择曲目" class="songs"
      @beforetoggle="emit('openChange', ($event as ToggleEvent).newState === 'open')">
      <header>
        <h2>选首曲子</h2>
        <button type="button" :popovertarget="panelId" popovertargetaction="hide" aria-label="关闭曲单">×</button>
      </header>
      <button v-for="{ song, opening, seconds } in options" :key="song.title"
        type="button" class="song" :aria-label="`试听${song.title}`" @click="choose(song)">
        <span class="play" aria-hidden="true">▶</span>
        <span class="song-title">{{ song.title }}</span>
        <span class="opening" aria-hidden="true">{{ opening }}</span>
        <span class="duration">{{ seconds }} 秒</span>
      </button>
    </section>
  </div>
</template>

<style scoped>
.picker-trigger {
  anchor-name: --songs-trigger;
  display: inline-flex;
  align-items: center;
  gap: .5rem;
  min-height: 42px;
  padding: .35rem 1rem;
  color: var(--brass-bright);
  border: 1px solid var(--brass-edge);
  border-radius: var(--radius-pill);
  background: var(--surface-control);
}
.picker-trigger:hover { background: var(--surface-control-hover); }
.picker-trigger svg { width: 16px; }
.songs {
  position: fixed;
  inset: 0;
  margin: auto;
  width: min(350px, calc(100% - 2rem));
  height: fit-content;
  padding: .5rem .9rem;
  border: 1px solid var(--surface-dialog-edge);
  border-radius: var(--radius-card);
  background: var(--surface-dialog);
  color: var(--ink-primary);
  box-shadow: var(--shadow-dialog);
}
@supports (position-area: top) {
  .songs {
    position-anchor: --songs-trigger;
    position-area: bottom center;
    position-try-fallbacks: flip-block;
    inset: auto;
    margin: .4rem 0;
    width: min(350px, 90vw);
  }
}
.songs header, .song { display: flex; align-items: center; gap: .7rem; }
.songs header { justify-content: space-between; }
.songs h2 { font: 500 1rem var(--font-display); }
.songs header button { width: 40px; height: 40px; font-size: 1.4rem; color: var(--ink-muted); }
.song {
  width: 100%;
  min-height: 50px;
  border-top: 1px solid var(--surface-border);
  text-align: start;
}
.song:hover .song-title, .play { color: var(--brass-bright); }
.play { font-size: .65rem; }
.opening { margin-inline-start: auto; font: .75rem var(--font-mono); color: var(--ink-subtle); }
.duration { width: 3em; text-align: end; font-size: .75rem; color: var(--ink-muted); }
@media (max-width: 600px) {
  .songs {
    position-area: none;
    inset: auto 0 0;
    margin: 0;
    width: 100%;
    padding: .6rem 1.25rem max(.8rem, env(safe-area-inset-bottom));
    border-radius: var(--radius-card) var(--radius-card) 0 0;
  }
  .songs::backdrop { background: rgba(6, 12, 18, .32); }
}
</style>
