<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, useId, watch } from 'vue'
import { MAX_MESSAGE_CHARS } from '@/melody/codec.ts'

const props = defineProps<{
  open: boolean
  shareUrl: string
  message: string
  noteCount: number
  totalMs: number
}>()

const emit = defineEmits<{
  close: []
  'update:message': [value: string]
}>()

const titleId = useId()
const messageId = useId()
const linkId = useId()

const dialogRef = ref<HTMLDialogElement | null>(null)
const copyButtonRef = ref<HTMLButtonElement | null>(null)
const copyTipRef = ref<HTMLSpanElement | null>(null)

const copied = ref(false)
let copyTimer: number | undefined
let lastAnnouncement = ''

const charCount = computed(() => Array.from(props.message).length)

const metaLabel = computed(() => {
  if (props.totalMs < 100) {
    return `${props.noteCount} 声铃`
  }
  return `${props.noteCount} 声铃，${(props.totalMs / 1000).toFixed(1)} 秒`
})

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
  if (!tip) {
    return
  }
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
  if (!value) {
    return
  }
  try {
    await navigator.clipboard.writeText(value)
    reportCopy(button, true)
  } catch {
    reportCopy(button, false)
  }
}

function selectLink(event: FocusEvent) {
  const input = event.target as HTMLInputElement | null
  input?.select()
}

function handleMessageInput(event: Event) {
  const input = event.target as HTMLInputElement
  emit('update:message', input.value)
}

function handleDialogClose() {
  clearCopyFeedback()
  emit('close')
}

function closeDialog() {
  dialogRef.value?.close()
}

function handleBackdropFallback(event: MouseEvent) {
  const dialog = dialogRef.value
  if (!dialog || event.target !== dialog) {
    return
  }
  const rect = dialog.getBoundingClientRect()
  const inside =
    rect.top <= event.clientY &&
    event.clientY <= rect.top + rect.height &&
    rect.left <= event.clientX &&
    event.clientX <= rect.left + rect.width
  if (!inside) {
    dialog.close()
  }
}

function handleCommandEvent(event: Event) {
  const commandEvent = event as Event & {
    command?: string
    source?: Element | null
  }
  if (commandEvent.command !== '--copy') {
    return
  }
  const button = copyButtonRef.value
  if (!button || commandEvent.source !== button || !(event.target instanceof HTMLElement)) {
    return
  }
  void copyTarget(button, event.target)
}

function handleCopyClickFallback(event: MouseEvent) {
  if (event.defaultPrevented || !(event.target instanceof Element)) {
    return
  }
  const button = event.target.closest('button[command="--copy"]')
  if (!button || button !== copyButtonRef.value) {
    return
  }
  const targetId = button.getAttribute('commandfor')
  const target = targetId ? document.getElementById(targetId) : null
  if (target) {
    void copyTarget(copyButtonRef.value, target)
  }
}

watch(
  () => props.open,
  (isOpen) => {
    const dialog = dialogRef.value
    if (!dialog) {
      return
    }
    if (isOpen && !dialog.open) {
      clearCopyFeedback()
      dialog.showModal()
    } else if (!isOpen && dialog.open) {
      dialog.close()
    }
  },
)

onMounted(() => {
  const dialog = dialogRef.value
  if (dialog && !('closedBy' in HTMLDialogElement.prototype)) {
    dialog.addEventListener('click', handleBackdropFallback)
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
  dialogRef.value?.removeEventListener('click', handleBackdropFallback)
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
    @close="handleDialogClose"
  >
    <div class="dialog-inner">
      <div class="dialog-header">
        <div>
          <h2 :id="titleId" class="dialog-title">封存这段旋律</h2>
          <p class="dialog-meta">{{ metaLabel }}</p>
        </div>
        <button type="button" class="close-button" aria-label="关闭" @click="closeDialog">
          <svg viewBox="0 0 20 20" class="close-icon" aria-hidden="true">
            <path
              d="M5 5l10 10M15 5 5 15"
              fill="none"
              stroke="currentColor"
              stroke-width="1.6"
              stroke-linecap="round"
            />
          </svg>
        </button>
      </div>

      <div class="field-group">
        <div class="field-label-row">
          <label :for="messageId" class="field-label">附一句话</label>
          <span class="char-count">{{ charCount }} / {{ MAX_MESSAGE_CHARS }}</span>
        </div>
        <input
          :id="messageId"
          type="text"
          class="text-field"
          :value="message"
          :maxlength="MAX_MESSAGE_CHARS"
          autocomplete="off"
          placeholder="平安夜快乐"
          @input="handleMessageInput"
        />
      </div>

      <div class="field-group">
        <label :for="linkId" class="field-label">旋律链接</label>
        <div class="link-row">
          <input
            :id="linkId"
            type="text"
            class="text-field link-field"
            readonly
            :value="shareUrl"
            @focus="selectLink"
          />
          <span class="copy-wrap">
            <button
              ref="copyButtonRef"
              type="button"
              class="copy-button"
              v-bind="{ command: '--copy', commandfor: linkId }"
            >
              <svg v-if="copied" viewBox="0 0 20 20" class="copy-icon" aria-hidden="true">
                <path
                  d="M4.5 10.4 8.2 14l7.3-7.8"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.8"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                />
              </svg>
              <svg v-else viewBox="0 0 20 20" class="copy-icon" aria-hidden="true">
                <rect
                  x="7"
                  y="7"
                  width="9"
                  height="9"
                  rx="2"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.5"
                />
                <path
                  d="M13 7V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h2"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.5"
                  stroke-linecap="round"
                />
              </svg>
              <span>复制链接</span>
            </button>
            <span ref="copyTipRef" class="copy-tip" role="status" />
          </span>
        </div>
      </div>
    </div>
  </dialog>
</template>

<style>
dialog.share-dialog {
  margin: auto;
  padding: 0;
  inline-size: min(440px, calc(100% - 2rem));
  border: 1px solid var(--surface-dialog-edge);
  border-radius: var(--radius-card);
  background: var(--surface-dialog);
  color: var(--ink-primary);
  box-shadow: var(--shadow-dialog);
  opacity: 0;
  transform: translateY(10px) scale(0.98);
  transition:
    opacity 0.22s ease-out,
    transform 0.22s ease-out,
    display 0.22s,
    overlay 0.22s;
  transition-behavior: allow-discrete;

  @media (prefers-reduced-motion: reduce) {
    transform: none;
    transition:
      opacity 0.16s ease-out,
      display 0.16s,
      overlay 0.16s;
    transition-behavior: allow-discrete;
  }
}

dialog.share-dialog[open] {
  opacity: 1;
  transform: translateY(0) scale(1);
}

@starting-style {
  dialog.share-dialog[open] {
    opacity: 0;
    transform: translateY(10px) scale(0.98);
  }
}

dialog.share-dialog::backdrop {
  background: var(--backdrop-scrim);
  backdrop-filter: blur(4px);
  opacity: 0;
  transition:
    opacity 0.22s ease-out,
    display 0.22s,
    overlay 0.22s;
  transition-behavior: allow-discrete;
}

dialog.share-dialog[open]::backdrop {
  opacity: 1;
}

@starting-style {
  dialog.share-dialog[open]::backdrop {
    opacity: 0;
  }
}
</style>

<style scoped>
.dialog-inner {
  display: flex;
  flex-direction: column;
  gap: 1.25rem;
  padding: 1.5rem;
}

.dialog-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 1rem;
}

.dialog-title {
  font-family: var(--font-display);
  font-size: 1.25rem;
  font-weight: 500;
  line-height: 1.3;
  color: var(--ink-primary);
}

.dialog-meta {
  margin-block-start: 0.25rem;
  font-size: 0.875rem;
  font-variant-numeric: tabular-nums;
  color: var(--ink-subtle);
}

.close-button {
  display: grid;
  place-items: center;
  min-inline-size: 36px;
  min-block-size: 36px;
  margin: -0.25rem -0.25rem 0 0;
  border-radius: var(--radius-pill);
  color: var(--ink-muted);
  transition:
    background-color 0.18s ease,
    color 0.18s ease;
}

.close-button:hover {
  background: var(--surface-control-hover);
  color: var(--ink-primary);
}

.close-icon {
  inline-size: 18px;
  block-size: 18px;
}

.field-group {
  display: flex;
  flex-direction: column;
  gap: 0.45rem;
}

.field-label-row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 0.5rem;
}

.field-label {
  font-size: 0.875rem;
  color: var(--ink-muted);
}

.char-count {
  font-size: 0.8125rem;
  font-variant-numeric: tabular-nums;
  color: var(--ink-subtle);
}

.text-field {
  inline-size: 100%;
  min-block-size: 42px;
  padding: 0.55rem 0.8rem;
  border: 1px solid var(--surface-border);
  border-radius: var(--radius-field);
  background: var(--surface-field);
  color: var(--ink-primary);
  font-size: 0.9375rem;
  transition: border-color 0.18s ease;
}

.text-field::placeholder {
  color: var(--ink-subtle);
}

.text-field:hover {
  border-color: var(--surface-border-hover);
}

.link-row {
  display: flex;
  gap: 0.6rem;
  align-items: stretch;
}

.link-field {
  min-inline-size: 0;
  flex: 1 1 auto;
  font-family: var(--font-mono);
  font-size: 0.8125rem;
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
  gap: 0.4rem;
  min-inline-size: 98px;
  min-block-size: 42px;
  padding: 0.55rem 0.95rem;
  border-radius: var(--radius-field);
  background: var(--brass);
  color: var(--ink-on-brass);
  font-size: 0.9rem;
  font-weight: 600;
  white-space: nowrap;
  transition:
    background-color 0.18s ease,
    transform 0.14s ease;
}

.copy-button:hover {
  background: var(--brass-bright);
}

.copy-button:active {
  transform: scale(0.97);
}

.copy-icon {
  inline-size: 16px;
  block-size: 16px;
}

.copy-tip {
  position: absolute;
  inset-inline-end: 0;
  inset-block-end: calc(100% + 0.45rem);
  padding: 0.25rem 0.6rem;
  border-radius: var(--radius-pill);
  border: 1px solid var(--surface-border);
  background: var(--status-surface);
  font-size: 0.8125rem;
  white-space: nowrap;
  opacity: 0;
  transform: translateY(4px);
  pointer-events: none;
  transition:
    opacity 0.18s ease,
    transform 0.18s ease;

  @media (prefers-reduced-motion: reduce) {
    transform: none;
    transition: opacity 0.16s ease;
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
    flex-direction: column;
  }

  .copy-button {
    inline-size: 100%;
  }
}
</style>
