<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, useId, watch } from 'vue'
import MelodyTrace from '@/components/MelodyTrace.vue'
import { MAX_MESSAGE_CHARS, type MelodyNote } from '@/melody/codec.ts'
import { closeTopLayer } from '@/utils/topLayer.ts'

const props = defineProps<{
  open: boolean
  shareUrl: string
  message: string
  notes: readonly MelodyNote[]
  totalMs: number
  previewPlaying: boolean
  previewElapsedMs: number
  previewActiveIndex: number
}>()

const emit = defineEmits<{
  close: []
  'update:message': [value: string]
  'toggle-preview': []
}>()

const titleId = useId()
const messageId = useId()
const linkId = useId()

const dialogRef = ref<HTMLDialogElement | null>(null)
const copyButtonRef = ref<HTMLButtonElement | null>(null)
const copyTipRef = ref<HTMLSpanElement | null>(null)

const copied = ref(false)
const canNativeShare = ref(false)
let copyTimer: number | undefined
let lastAnnouncement = ''
let pressedOutside = false

const charCount = computed(() => Array.from(props.message).length)

const metaLabel = computed(() => {
  if (props.totalMs < 100) {
    return `${props.notes.length} 声铃`
  }
  return `${props.notes.length} 声铃 · ${(props.totalMs / 1000).toFixed(1)} 秒`
})

const previewText = computed(() => props.message.trim() || '平安夜快乐')
const isPlaceholderPreview = computed(() => props.message.trim().length === 0)

function clearCopyFeedback() {
  if (copyTimer !== undefined) {
    window.clearTimeout(copyTimer)
    copyTimer = undefined
  }
  copied.value = false
  copyButtonRef.value?.removeAttribute('data-copied')
  copyButtonRef.value?.removeAttribute('data-failed')
  if (copyTipRef.value) {
    copyTipRef.value.textContent = ''
  }
}

function reportCopy(button: HTMLButtonElement, ok: boolean) {
  const tip = copyTipRef.value
  if (!tip) return
  if (copyTimer !== undefined) {
    window.clearTimeout(copyTimer)
  }
  button.removeAttribute('data-copied')
  button.removeAttribute('data-failed')
  copied.value = ok

  let announcement = ok ? '已复制' : '复制失败'
  if (announcement === lastAnnouncement) {
    announcement += '\u00A0'
  }
  lastAnnouncement = announcement

  tip.textContent = ''
  void button.offsetWidth
  button.setAttribute(ok ? 'data-copied' : 'data-failed', '')
  window.requestAnimationFrame(() => {
    tip.textContent = announcement
  })

  copyTimer = window.setTimeout(() => {
    clearCopyFeedback()
  }, 2200)
}

async function copyTarget(button: HTMLButtonElement, target: HTMLElement) {
  const value =
    target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement
      ? target.value
      : target.innerText.trim()
  if (!value) return
  try {
    await navigator.clipboard.writeText(value)
    reportCopy(button, true)
  } catch {
    reportCopy(button, false)
  }
}

async function handleNativeShare() {
  if (!navigator.share || !props.shareUrl) return
  try {
    await navigator.share({
      title: '八音树',
      text: props.message.trim() || undefined,
      url: props.shareUrl,
    })
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') return
    if (copyButtonRef.value) {
      reportCopy(copyButtonRef.value, false)
    }
  }
}

function selectLink(event: FocusEvent) {
  const input = event.target as HTMLInputElement | null
  input?.select()
}

function handleMessageInput(event: Event) {
  emit('update:message', (event.target as HTMLInputElement).value)
}

function requestClose() {
  const dialog = dialogRef.value
  if (!dialog) return
  void closeTopLayer(dialog, 'dialog')
}

function handleDialogCancel(event: Event) {
  event.preventDefault()
  requestClose()
}

function handleDialogClose() {
  const dialog = dialogRef.value
  if (dialog) {
    dialog.removeAttribute('data-closing')
    dialog.returnValue = ''
  }
  clearCopyFeedback()
  emit('close')
}

function isOutsideDialog(
  event: PointerEvent,
  dialog: HTMLDialogElement
): boolean {
  const rect = dialog.getBoundingClientRect()
  return (
    event.clientX < rect.left ||
    event.clientX > rect.right ||
    event.clientY < rect.top ||
    event.clientY > rect.bottom
  )
}

function handleBackdropPointerDown(event: PointerEvent) {
  const dialog = dialogRef.value
  pressedOutside = Boolean(dialog && isOutsideDialog(event, dialog))
}

function handleBackdropPointerUp(event: PointerEvent) {
  const dialog = dialogRef.value
  if (pressedOutside && dialog && isOutsideDialog(event, dialog)) {
    requestClose()
  }
  pressedOutside = false
}

function handleCommandEvent(event: Event) {
  const commandEvent = event as Event & {
    command?: string
    source?: Element | null
  }
  if (commandEvent.command !== '--copy') return
  const button = copyButtonRef.value
  if (
    !button ||
    commandEvent.source !== button ||
    !(event.target instanceof HTMLElement)
  )
    return
  void copyTarget(button, event.target)
}

function handleCopyClickFallback(event: MouseEvent) {
  if (event.defaultPrevented || !(event.target instanceof Element)) return
  const button = event.target.closest('button[command="--copy"]')
  if (!button || button !== copyButtonRef.value) return
  const targetId = button.getAttribute('commandfor')
  const target = targetId ? document.getElementById(targetId) : null
  if (target) {
    void copyTarget(copyButtonRef.value, target)
  }
}

watch(
  () => props.open,
  isOpen => {
    const dialog = dialogRef.value
    if (!dialog) return
    if (isOpen && !dialog.open) {
      dialog.removeAttribute('data-closing')
      clearCopyFeedback()
      dialog.showModal()
    } else if (!isOpen && dialog.open) {
      requestClose()
    }
  }
)

onMounted(() => {
  canNativeShare.value = typeof navigator.share === 'function'
  const dialog = dialogRef.value
  if (dialog && !('closedBy' in HTMLDialogElement.prototype)) {
    dialog.addEventListener('pointerdown', handleBackdropPointerDown)
    dialog.addEventListener('pointerup', handleBackdropPointerUp)
  }

  if ('CommandEvent' in window) {
    document.addEventListener('command', handleCommandEvent, true)
  } else {
    document.addEventListener('click', handleCopyClickFallback)
  }

  if (props.open && dialog && !dialog.open) {
    dialog.showModal()
  }
})

onUnmounted(() => {
  clearCopyFeedback()
  dialogRef.value?.removeEventListener('pointerdown', handleBackdropPointerDown)
  dialogRef.value?.removeEventListener('pointerup', handleBackdropPointerUp)
  document.removeEventListener('command', handleCommandEvent, true)
  document.removeEventListener('click', handleCopyClickFallback)
})
</script>

<template>
  <dialog
    ref="dialogRef"
    class="share-dialog"
    closedby="any"
    :aria-labelledby="titleId"
    @cancel="handleDialogCancel"
    @close="handleDialogClose">
    <div class="dialog-shell">
      <header class="dialog-header">
        <h1 :id="titleId" class="dialog-title">封存这段旋律</h1>
        <button
          type="button"
          class="close-button"
          aria-label="关闭"
          @click="requestClose">
          <svg viewBox="0 0 20 20" class="close-icon" aria-hidden="true">
            <path
              d="M5 5l10 10M15 5 5 15"
              fill="none"
              stroke="currentColor"
              stroke-width="1.5"
              stroke-linecap="round" />
          </svg>
        </button>
      </header>

      <!-- Warm paper keepsake preview mirroring the sealed dedication and melody strip. -->
      <article class="postcard" aria-label="卡片预览">
        <div class="postcard-inner">
          <div class="postcard-head">
            <span class="postcard-brand">八音树</span>
            <span class="postcard-year">2026</span>
          </div>

          <p
            class="postcard-message"
            :class="{ 'is-placeholder': isPlaceholderPreview }">
            {{ previewText }}
          </p>

          <MelodyTrace
            :notes="notes"
            :elapsed-ms="previewElapsedMs"
            :playing="previewPlaying"
            :active-index="previewActiveIndex"
            :interactive="false"
            :show-summary="false"
            variant="paper" />

          <div class="postcard-foot">
            <span class="postcard-meta">{{ metaLabel }}</span>
            <button
              type="button"
              class="preview-button"
              @click="emit('toggle-preview')">
              <svg
                v-if="previewPlaying"
                viewBox="0 0 16 16"
                class="preview-icon"
                aria-hidden="true">
                <rect
                  x="3.5"
                  y="3.5"
                  width="9"
                  height="9"
                  rx="1"
                  fill="currentColor" />
              </svg>
              <svg
                v-else
                viewBox="0 0 16 16"
                class="preview-icon"
                aria-hidden="true">
                <path d="M4.5 3.2 12.6 8l-8.1 4.8Z" fill="currentColor" />
              </svg>
              <span>{{ previewPlaying ? '停止' : '试听' }}</span>
            </button>
          </div>
        </div>
      </article>

      <div class="dialog-form">
        <div class="field-group">
          <div class="field-row">
            <label :for="messageId" class="field-label">附一句话</label>
            <span class="char-count">
              {{ charCount }} / {{ MAX_MESSAGE_CHARS }}
            </span>
          </div>
          <input
            :id="messageId"
            type="text"
            class="line-input"
            autofocus
            :value="message"
            :maxlength="MAX_MESSAGE_CHARS"
            autocomplete="off"
            placeholder="平安夜快乐"
            @input="handleMessageInput" />
        </div>

        <div class="field-group">
          <label :for="linkId" class="field-label">旋律链接</label>
          <div class="link-row">
            <input
              :id="linkId"
              type="text"
              class="link-input"
              readonly
              :value="shareUrl"
              @focus="selectLink" />
            <span class="copy-wrap">
              <button
                ref="copyButtonRef"
                type="button"
                class="copy-button"
                v-bind="{ command: '--copy', commandfor: linkId }">
                <svg
                  v-if="copied"
                  viewBox="0 0 20 20"
                  class="btn-icon"
                  aria-hidden="true">
                  <path
                    d="M4.5 10.4 8.2 14l7.3-7.8"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="1.8"
                    stroke-linecap="round"
                    stroke-linejoin="round" />
                </svg>
                <svg
                  v-else
                  viewBox="0 0 20 20"
                  class="btn-icon"
                  aria-hidden="true">
                  <rect
                    x="7"
                    y="7"
                    width="9"
                    height="9"
                    rx="1.6"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="1.5" />
                  <path
                    d="M13 7V5a1.6 1.6 0 0 0-1.6-1.6H5A1.6 1.6 0 0 0 3.4 5v6.4A1.6 1.6 0 0 0 5 13h2"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="1.5"
                    stroke-linecap="round" />
                </svg>
                <span>复制链接</span>
              </button>
              <span ref="copyTipRef" class="copy-tip" role="status" />
            </span>
            <button
              v-if="canNativeShare"
              type="button"
              class="share-button"
              aria-label="系统分享"
              title="分享"
              @click="handleNativeShare">
              <svg
                viewBox="0 0 20 20"
                class="btn-icon"
                fill="none"
                stroke="currentColor"
                stroke-width="1.5"
                aria-hidden="true">
                <path
                  d="M10 12.5V3.8M6.5 7 10 3.5 13.5 7M4.5 11.5v4a1.5 1.5 0 0 0 1.5 1.5h8a1.5 1.5 0 0 0 1.5-1.5v-4"
                  stroke-linecap="round"
                  stroke-linejoin="round" />
              </svg>
            </button>
          </div>
        </div>
      </div>
    </div>
  </dialog>
</template>

<style>
dialog.share-dialog {
  margin: auto;
  padding: 0;
  inline-size: min(448px, calc(100% - 2rem));
  border: 1px solid var(--hairline-strong);
  border-radius: var(--radius-lg);
  background: var(--surface-panel-solid);
  color: var(--ink-primary);
  box-shadow: var(--shadow-panel);
  opacity: 0;
  transition-property: opacity, transform, display, overlay;
  transition-duration: 0.24s;
  transition-timing-function: cubic-bezier(0.22, 1, 0.36, 1);
  transition-behavior: allow-discrete;

  @media (prefers-reduced-motion: no-preference) {
    transform: translateY(10px) scale(0.98);
  }
}

dialog.share-dialog:modal {
  overscroll-behavior: contain;
}

dialog.share-dialog[open]:where(:not([data-closing])) {
  opacity: 1;

  @starting-style {
    opacity: 0;
  }

  @media (prefers-reduced-motion: no-preference) {
    transform: translateY(0) scale(1);

    @starting-style {
      transform: translateY(10px) scale(0.98);
    }
  }
}

dialog.share-dialog::backdrop {
  overflow: hidden;
  overscroll-behavior: contain;
  background-color: rgba(5, 9, 14, 0);
  backdrop-filter: blur(5px);
  transition-property: background-color, display, overlay;
  transition-duration: 0.24s;
  transition-timing-function: ease-out;
  transition-behavior: allow-discrete;
}

dialog.share-dialog[open]:where(:not([data-closing]))::backdrop {
  background-color: var(--scrim);

  @starting-style {
    background-color: rgba(5, 9, 14, 0);
  }
}

@media (prefers-reduced-motion: reduce) {
  dialog.share-dialog,
  dialog.share-dialog::backdrop {
    transition-duration: 0.1s;
  }
}
</style>

<style scoped>
.dialog-shell {
  display: flex;
  flex-direction: column;
  gap: 1.1rem;
  padding: 1.25rem 1.35rem 1.45rem;
}

.dialog-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
}

.dialog-title {
  font-family: var(--font-display);
  font-size: 1.15rem;
  font-weight: 500;
  font-size-adjust: from-font;
  letter-spacing: 0.04em;
  color: var(--ink-primary);
}

.close-button {
  display: grid;
  place-items: center;
  min-inline-size: 36px;
  min-block-size: 36px;
  margin-inline-end: -0.3rem;
  border-radius: var(--radius-md);
  color: var(--ink-muted);
  transition:
    color 0.16s ease,
    background-color 0.16s ease;
}

.close-button:hover {
  color: var(--ink-primary);
  background: var(--surface-hover);
}

.close-icon {
  inline-size: 17px;
  block-size: 17px;
}

.postcard {
  padding: 0.55rem;
  border-radius: var(--radius-md);
  background: radial-gradient(
    120% 90% at 15% 0%,
    #f6f0e4 0%,
    var(--surface-card-paper) 68%,
    #e4d9c6 100%
  );
  color: var(--surface-card-ink);
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.72),
    0 10px 26px rgba(2, 6, 11, 0.34);
}

.postcard-inner {
  display: flex;
  flex-direction: column;
  gap: 0.85rem;
  padding: 0.9rem 1rem 0.8rem;
  border: 1px solid rgba(30, 36, 41, 0.14);
  border-radius: 5px;
}

.postcard-head,
.postcard-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
}

.postcard-brand {
  font-family: var(--font-display);
  font-size: 0.82rem;
  font-weight: 500;
  font-size-adjust: from-font;
  letter-spacing: 0.1em;
  color: var(--surface-card-muted);
}

.postcard-year,
.postcard-meta {
  font-size: 0.75rem;
  font-variant-numeric: tabular-nums;
  letter-spacing: 0.05em;
  color: var(--surface-card-muted);
}

.postcard-message {
  min-block-size: 1.65em;
  font-family: var(--font-display);
  font-size: 1.15rem;
  font-size-adjust: from-font;
  line-height: 1.5;
  color: var(--surface-card-ink);
  overflow-wrap: anywhere;
}

.postcard-message.is-placeholder {
  color: rgba(30, 36, 41, 0.42);
}

.preview-button {
  display: inline-flex;
  align-items: center;
  gap: 0.32rem;
  min-block-size: 28px;
  padding: 0.15rem 0.55rem;
  border: 1px solid rgba(30, 36, 41, 0.22);
  border-radius: var(--radius-sm);
  font-size: 0.78rem;
  color: var(--surface-card-ink);
  transition: background-color 0.16s ease;
}

.preview-button:hover {
  background: rgba(30, 36, 41, 0.07);
}

.preview-icon {
  inline-size: 11px;
  block-size: 11px;
}

.dialog-form {
  display: flex;
  flex-direction: column;
  gap: 1.05rem;
}

.field-group {
  display: flex;
  flex-direction: column;
  gap: 0.35rem;
}

.field-row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 0.5rem;
}

.field-label {
  font-size: 0.8rem;
  letter-spacing: 0.03em;
  color: var(--ink-muted);
}

.char-count {
  font-size: 0.75rem;
  font-variant-numeric: tabular-nums;
  color: var(--ink-subtle);
}

.line-input {
  inline-size: 100%;
  min-block-size: 40px;
  padding: 0.4rem 0;
  border: 0;
  border-block-end: 1px solid var(--hairline-strong);
  background: transparent;
  color: var(--ink-primary);
  font-family: var(--font-display);
  font-size: 0.98rem;
  font-size-adjust: from-font;
  transition: border-color 0.18s ease;
}

.line-input::placeholder {
  color: var(--ink-subtle);
}

.line-input:focus {
  border-block-end-color: var(--brass);
}

.line-input:focus-visible {
  outline: none;
  box-shadow: 0 2px 0 0 var(--brass);
}

.link-row {
  display: flex;
  align-items: stretch;
  gap: 0.5rem;
}

.link-input {
  min-inline-size: 0;
  flex: 1 1 auto;
  min-block-size: 40px;
  padding: 0.45rem 0.7rem;
  border: 1px solid var(--hairline);
  border-radius: var(--radius-md);
  background: rgba(6, 11, 16, 0.58);
  font-family: var(--font-mono);
  font-size: 0.78rem;
  color: var(--ink-muted);
}

.copy-wrap {
  position: relative;
  flex: 0 0 auto;
}

.copy-button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.38rem;
  min-inline-size: 98px;
  min-block-size: 40px;
  padding: 0.45rem 0.9rem;
  border-radius: var(--radius-md);
  background: linear-gradient(180deg, var(--brass-hi) 0%, var(--brass) 100%);
  color: var(--ink-on-brass);
  font-size: 0.86rem;
  font-weight: 600;
  white-space: nowrap;
  transition:
    filter 0.16s ease,
    transform 0.14s ease;
}

.copy-button:hover {
  filter: brightness(1.06);
}

.copy-button:active {
  transform: scale(0.98);
}

.share-button {
  display: grid;
  place-items: center;
  min-inline-size: 40px;
  min-block-size: 40px;
  border: 1px solid var(--hairline-strong);
  border-radius: var(--radius-md);
  color: var(--ink-secondary);
  transition:
    color 0.16s ease,
    background-color 0.16s ease;
}

.share-button:hover {
  color: var(--ink-primary);
  background: var(--surface-hover);
}

.btn-icon {
  inline-size: 16px;
  block-size: 16px;
}

.copy-tip {
  position: absolute;
  inset-inline-end: 0;
  inset-block-end: calc(100% + 0.45rem);
  padding: 0.2rem 0.55rem;
  border: 1px solid var(--hairline-strong);
  border-radius: var(--radius-sm);
  background: var(--surface-card);
  font-size: 0.75rem;
  white-space: nowrap;
  opacity: 0;
  pointer-events: none;
  transition:
    opacity 0.18s ease,
    transform 0.18s ease;

  @media (prefers-reduced-motion: no-preference) {
    transform: translateY(4px);
  }
}

.copy-button[data-copied] + .copy-tip {
  color: var(--status-ok);
  opacity: 1;
  transform: translateY(0);
}

.copy-button[data-failed] + .copy-tip {
  color: var(--status-error);
  opacity: 1;
  transform: translateY(0);
}

@media (max-width: 440px) {
  .link-row {
    flex-wrap: wrap;
  }

  .link-input {
    flex-basis: 100%;
  }

  .copy-wrap {
    flex: 1 1 auto;
  }

  .copy-button {
    inline-size: 100%;
  }
}
</style>
