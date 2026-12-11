<script setup lang="ts">
defineProps<{
  visible: boolean
  hopCount: number
}>()

const emit = defineEmits<{
  greet: []
}>()
</script>

<template>
  <Transition name="peek">
    <button
      v-if="visible"
      type="button"
      class="snowman-egg"
      aria-label="2022 年会挥手的雪人，点一点打招呼"
      @click="emit('greet')"
    >
      <span :key="hopCount" class="snowman-stage" :class="{ 'is-hopping': hopCount > 0 }" aria-hidden="true">
        <span class="snowman">
          <span class="snowman-face" />
          <span class="snowman-nose" />
          <span class="snowman-buttons" />
          <span class="arm right" />
          <span class="arm left" />
        </span>
        <span class="shadow" />
      </span>
      <span class="year-tag">2022</span>
    </button>
  </Transition>
</template>

<style scoped>
/* Adapted from the repository's 2022 Snowman.vue (66e4402), originally https://codepen.io/pokecoder/pen/abLLwQM */
.snowman-egg {
  --u: 2.25px;

  position: absolute;
  inset-inline-start: calc(50% + 50px);
  inset-block-end: -14px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 5px;
  padding: 6px;
  border-radius: 14px;
  z-index: 22;
  transform-origin: 50% 90%;
}

.snowman-stage {
  display: block;
  inline-size: calc(28 * var(--u));
  block-size: calc(37 * var(--u));
  padding-inline-start: calc(1.5 * var(--u));
  text-align: left;
  font-size: 0;
  line-height: 0;
  transform-origin: 50% 92%;
}

.snowman-stage.is-hopping {
  @media (prefers-reduced-motion: no-preference) {
    animation: snowman-hop 0.48s cubic-bezier(0.22, 1, 0.36, 1);
  }
}

.snowman {
  position: relative;
  display: block;
  background: linear-gradient(166deg, var(--snowman-body) 76%, var(--snowman-shade) 90%);
  block-size: calc(23 * var(--u));
  inline-size: calc(25 * var(--u));
  border-radius: 48% 52% 51% 49% / 53% 53% 47% 47%;
  top: calc(11 * var(--u));
  filter: drop-shadow(0 6px 12px var(--trunk-shadow));
}

.snowman::after {
  position: absolute;
  content: '';
  left: 0;
  top: calc(-13 * var(--u));
  background: linear-gradient(166deg, var(--snowman-body) 76%, var(--snowman-shade) 90%);
  block-size: calc(20 * var(--u));
  inline-size: calc(25 * var(--u));
  border-radius: 48% 52% 51% 49% / 58% 59% 41% 42%;
}

.snowman::before {
  position: absolute;
  content: '';
  background: var(--snowman-neck);
  block-size: calc(10 * var(--u));
  inline-size: calc(16 * var(--u));
  border-radius: 48% 52% 51% 49% / 58% 59% 41% 42%;
  left: calc(4.5 * var(--u));
  top: calc(-2 * var(--u));
}

.snowman-face {
  position: relative;
  display: block;
  background: var(--snowman-eye);
  block-size: calc(2 * var(--u));
  inline-size: calc(2 * var(--u));
  border-radius: 50%;
  top: calc(-2 * var(--u));
  left: calc(7 * var(--u));
  box-shadow: calc(9 * var(--u)) 0 var(--snowman-eye);
  z-index: 2;

  @media (prefers-reduced-motion: no-preference) {
    animation: snowman-blink 6s infinite;
  }
}

.snowman-face::after {
  position: absolute;
  content: '';
  background: var(--snowman-highlight);
  block-size: calc(0.55 * var(--u));
  inline-size: calc(0.55 * var(--u));
  border-radius: 50%;
  left: calc(1.05 * var(--u));
  top: calc(0.4 * var(--u));
  box-shadow: calc(9 * var(--u)) 0 var(--snowman-highlight);
}

.snowman-nose {
  position: relative;
  display: block;
  background: var(--snowman-nose);
  block-size: calc(2.5 * var(--u));
  inline-size: calc(1.5 * var(--u));
  border-radius: 50% / 60% 60% 40% 40%;
  left: calc(12.5 * var(--u));
  top: calc(-3 * var(--u));
  transform: rotate(90deg);
  z-index: 2;
}

.snowman-nose::after {
  position: absolute;
  content: '';
  border-top: calc(0.7 * var(--u)) solid transparent;
  border-left: calc(2 * var(--u)) solid var(--snowman-nose);
  border-bottom: calc(0.7 * var(--u)) solid transparent;
  left: calc(-0.25 * var(--u));
  top: calc(-0.9 * var(--u));
  transform: rotate(-90deg);
}

.snowman-nose::before {
  position: absolute;
  content: '';
  background: transparent;
  block-size: calc(1.6 * var(--u));
  inline-size: calc(1.1 * var(--u));
  border-radius: 50% 60% 70% 40% / 50% 50% 60% 20%;
  border-right: calc(0.42 * var(--u)) solid var(--snowman-mouth);
  border-bottom: calc(0.42 * var(--u)) solid var(--snowman-mouth);
  top: calc(2.7 * var(--u));
  left: calc(2 * var(--u));
  transform: rotate(-10deg);
}

.snowman-buttons {
  position: relative;
  display: block;
  background: var(--snowman-button);
  block-size: calc(2 * var(--u));
  inline-size: calc(2 * var(--u));
  border-radius: 50%;
  top: calc(6 * var(--u));
  left: calc(11.7 * var(--u));
  box-shadow: 0 calc(3 * var(--u)) var(--snowman-button);
  z-index: 1;
}

.snowman-buttons::after {
  position: absolute;
  content: '';
  background: var(--snowman-highlight);
  color: var(--snowman-highlight);
  block-size: calc(0.38 * var(--u));
  inline-size: calc(0.38 * var(--u));
  border-radius: 50%;
  left: calc(0.85 * var(--u));
  top: calc(0.3 * var(--u));
  box-shadow:
    calc(-0.48 * var(--u)) calc(0.48 * var(--u)),
    calc(0.48 * var(--u)) calc(0.48 * var(--u)),
    0 calc(0.95 * var(--u)),
    0 calc(3 * var(--u)),
    calc(-0.48 * var(--u)) calc(3.48 * var(--u)),
    calc(0.48 * var(--u)) calc(3.48 * var(--u)),
    0 calc(3.95 * var(--u));
}

.snowman-buttons::before {
  position: absolute;
  content: '';
  background: var(--snowman-blush);
  block-size: calc(2 * var(--u));
  inline-size: calc(3 * var(--u));
  border-radius: 50%;
  left: calc(-7 * var(--u));
  top: calc(-11.1 * var(--u));
  box-shadow: calc(12.5 * var(--u)) 0 var(--snowman-blush);
  z-index: 2;
}

.arm {
  position: relative;
  display: block;
  background: var(--snowman-arm);
  block-size: calc(9 * var(--u));
  inline-size: calc(0.75 * var(--u));
  border-radius: var(--radius-pill);
  top: calc(-5 * var(--u));
  left: calc(26.2 * var(--u));
  transform: rotate(50deg);
}

.arm::after,
.arm::before {
  position: absolute;
  content: '';
  background: var(--snowman-arm);
  block-size: calc(2.7 * var(--u));
  inline-size: calc(0.72 * var(--u));
  border-radius: var(--radius-pill);
}

.arm::after {
  left: calc(0.75 * var(--u));
  top: 0;
  transform: rotate(35deg);
}

.arm::before {
  left: calc(-0.8 * var(--u));
  top: calc(0.2 * var(--u));
  transform: rotate(-45deg);
}

.left {
  transform: scaleX(-1) rotate(50deg);
  left: calc(-1.9 * var(--u));
  top: calc(-13 * var(--u));
}

.right {
  transform-origin: 20% 92%;

  @media (prefers-reduced-motion: no-preference) {
    animation: snowman-wave 1.9s ease-in-out infinite;
  }
}

.shadow {
  position: relative;
  display: block;
  background: var(--snowman-shadow);
  block-size: calc(3 * var(--u));
  inline-size: calc(22 * var(--u));
  margin-inline-start: calc(1.5 * var(--u));
  border-radius: 50%;
  top: calc(9.5 * var(--u));
  z-index: -1;
}

.year-tag {
  font-family: var(--font-display);
  font-size: 0.72rem;
  line-height: 1;
  font-variant-numeric: tabular-nums;
  color: var(--ink-subtle);
}

.peek-enter-active,
.peek-leave-active {
  transition:
    opacity 0.42s ease-out,
    transform 0.52s cubic-bezier(0.22, 1.15, 0.36, 1);

  @media (prefers-reduced-motion: reduce) {
    transition: opacity 0.2s ease;
  }
}

.peek-enter-from,
.peek-leave-to {
  opacity: 0;
  transform: translateY(20px) scale(0.86);

  @media (prefers-reduced-motion: reduce) {
    transform: none;
  }
}

@media (max-width: 440px) {
  .snowman-egg {
    --u: 1.85px;
    inset-inline-start: calc(50% + 38px);
    inset-block-end: -12px;
  }
}

@keyframes snowman-blink {
  0%,
  9%,
  11%,
  19%,
  21%,
  69%,
  71%,
  100% {
    transform: scaleY(1);
  }
  10%,
  20%,
  70% {
    transform: scaleY(0);
  }
}

@keyframes snowman-wave {
  0%,
  100% {
    transform: rotate(46deg);
  }
  50% {
    transform: rotate(74deg);
  }
}

@keyframes snowman-hop {
  0%,
  100% {
    transform: translateY(0) scale(1);
  }
  35% {
    transform: translateY(-9px) scale(1.04, 0.98);
  }
  70% {
    transform: translateY(1px) scale(0.98, 1.02);
  }
}
</style>
