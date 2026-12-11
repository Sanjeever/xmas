<script setup lang="ts">
import { ref } from 'vue'

defineProps<{ paused: boolean }>()
const finished = ref(false)
</script>

<template>
  <div class="lane" :class="{ paused, finished }" aria-hidden="true">
    <span class="drift" />
    <div v-if="!finished" class="pass" @animationend.self="finished = true">
      <span class="track" />
      <svg class="truck" viewBox="0 0 108 55" fill="none">
        <ellipse cx="49" cy="49" rx="37" ry="3" fill="#182d3d" opacity=".65" />
        <path d="M11 32h59l-4 9H17z" fill="#263847" />
        <path d="M12 23h20v12H12a3 3 0 0 1-3-3v-6a3 3 0 0 1 3-3Z" fill="#9a3b36" />
        <path d="M11 23q9-3 20-1v3H11z" fill="#e6e3d7" />
        <path d="m29 32 3-21q0-3 4-3h14q3 0 5 4l6 12 9 2q4 1 4 5v5H29z" fill="#c85447" />
        <path d="m36 12-1 11h8V12zm10 0v11h11l-5-10q-.5-1-2-1z" fill="#a0c9ce" />
        <path d="M31 10q1-5 8-5h10q6 0 7 5z" fill="#e0e8e7" />
        <path d="M41 26h4" stroke="#702e31" stroke-width="2" stroke-linecap="round" />
        <path d="m66 39 16 3m-12-9 12 9" stroke="#788996" stroke-width="3" />
        <path d="m85 29-3 12 9 5-2 3-14-5 6-17z" fill="#b6c8cd" />
        <path d="m85 29-3 12 9 5" stroke="#e5edef" stroke-width="2" />
        <path d="m72 27 32 8-32-3z" fill="#ffe5a3" opacity=".23" />
        <rect x="69" y="26" width="5" height="5" rx="1.5" fill="#ffe8a2" />
        <rect x="35" y="2.5" width="6" height="3" rx="1.4" fill="#efb75e" />
        <g v-for="x in [23, 60]" :key="x" :transform="`translate(${x} 40)`">
          <circle r="8.5" fill="#182835" stroke="#6e8290" stroke-width="1.3" />
          <circle r="4.5" fill="#9bacb2" /><circle r="2" fill="#485866" />
          <path class="wheel" d="M0-7v2m7 5H5m-5 7V5m-7-5h2" stroke="#81919e" />
        </g>
        <g class="load">
          <path d="M84 45q1-6 5-6 2-9 7-7 3 1 4 6 5 0 7 8-11 4-23-1Z" fill="#b9d0df" />
          <path d="M87 41q3-3 5-2 1-7 4-5" stroke="#e7eff2" stroke-linecap="round" />
        </g>
      </svg>
    </div>
  </div>
</template>

<style scoped>
.lane {
  --truck-width: clamp(78px, 7.8vw, 112px);
  --pass-time: 7.2s;
  position: absolute;
  inset: 0;
  pointer-events: none;
}
.pass {
  position: absolute;
  inset: auto 0 38%;
  height: 0;
  animation: plow-pass var(--pass-time) both;
}
.truck {
  position: absolute;
  right: 0;
  bottom: calc(var(--truck-width) * -.05);
  width: var(--truck-width);
  overflow: visible;
}
.track, .finished::after {
  content: '';
  position: absolute;
  height: 3px;
  border-top: 1px solid #778e9e;
  background: #3d5669;
  opacity: .7;
}
.track { left: -100%; right: calc(var(--truck-width) * .4); }
.finished::after { inset: 62% 0 auto; }
.wheel {
  transform-origin: 0 0;
  animation: wheel-turn .85s linear infinite;
}
.load {
  transform-box: fill-box;
  transform-origin: left bottom;
  animation: gather-snow var(--pass-time) both;
}
.drift {
  position: absolute;
  right: 2.6%;
  bottom: 38%;
  width: calc(var(--truck-width) * .37);
  height: calc(var(--truck-width) * .13);
  background: linear-gradient(170deg, #ccdfeb, #92aebf);
  border-radius: 68% 45% 20% 18% / 100% 90% 10% 8%;
  transform-origin: bottom;
  animation: drop-snow var(--pass-time) both;
}
.paused *, .paused .wheel, .paused .load { animation-play-state: paused; }
@keyframes plow-pass {
  0% { transform: translateX(-100%); animation-timing-function: ease-in; }
  18% { transform: translateX(-80%); animation-timing-function: ease-out; }
  76%, 83% { transform: translateX(-4%); }
  100% { transform: translateX(var(--truck-width)); }
}
@keyframes wheel-turn { to { transform: rotate(360deg); } }
@keyframes gather-snow {
  0% { transform: scale(.12); }
  75% { transform: scale(1.3); }
  83%, 100% { transform: scale(0); }
}
@keyframes drop-snow {
  0%, 75% { transform: scale(0); }
  83%, 100% { transform: scale(1); }
}
@media (prefers-reduced-motion: reduce) {
  .lane { display: none; }
}
</style>
