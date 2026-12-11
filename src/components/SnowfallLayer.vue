<script setup lang="ts">
defineProps<{
  paused: boolean
}>()
</script>

<template>
  <div class="snowfield" :class="{ 'is-paused': paused }" aria-hidden="true">
    <span class="stars" />
    <span class="flake-layer layer-far" />
    <span class="flake-layer layer-mid" />
    <span class="flake-layer layer-near" />
  </div>
</template>

<style scoped>
.snowfield {
  position: fixed;
  inset: 0;
  overflow: hidden;
  pointer-events: none;
  z-index: 0;
}

.stars {
  position: absolute;
  inset: 0 0 38% 0;
  opacity: 0.55;
  background-image:
    radial-gradient(1px 1px at 14% 22%, var(--star-dust) 99%, transparent),
    radial-gradient(1.2px 1.2px at 27% 11%, var(--star-dust) 99%, transparent),
    radial-gradient(1px 1px at 39% 29%, var(--star-dust) 99%, transparent),
    radial-gradient(1.4px 1.4px at 64% 14%, var(--star-dust) 99%, transparent),
    radial-gradient(1px 1px at 78% 26%, var(--star-dust) 99%, transparent),
    radial-gradient(1.2px 1.2px at 88% 12%, var(--star-dust) 99%, transparent),
    radial-gradient(1px 1px at 9% 46%, var(--star-dust) 99%, transparent),
    radial-gradient(1px 1px at 91% 42%, var(--star-dust) 99%, transparent);
}

.flake-layer {
  position: absolute;
  inset: -500px;
  background-repeat: repeat;
  will-change: transform;
}

/* Reuses the repository's 2022 snowfall sprites on compositor-only transform layers. */
.layer-far {
  background-image: url('../assets/pic/snow3.png');
  background-size: 300px 300px;
  opacity: 0.24;

  @media (prefers-reduced-motion: no-preference) {
    animation: drift-far 34s linear infinite;
  }
}

.layer-mid {
  background-image: url('../assets/pic/snow2.png');
  background-size: 400px 400px;
  opacity: 0.32;

  @media (prefers-reduced-motion: no-preference) {
    animation: drift-mid 26s linear infinite;
  }
}

.layer-near {
  background-image: url('../assets/pic/snow1.png');
  background-size: 500px 500px;
  opacity: 0.42;

  @media (prefers-reduced-motion: no-preference) {
    animation: drift-near 20s linear infinite;
  }
}

.snowfield.is-paused .flake-layer {
  animation-play-state: paused;
}

@keyframes drift-far {
  from {
    transform: translate3d(0, 0, 0);
  }
  to {
    transform: translate3d(300px, 300px, 0);
  }
}

@keyframes drift-mid {
  from {
    transform: translate3d(0, 0, 0);
  }
  to {
    transform: translate3d(-400px, 400px, 0);
  }
}

@keyframes drift-near {
  from {
    transform: translate3d(0, 0, 0);
  }
  to {
    transform: translate3d(500px, 500px, 0);
  }
}
</style>
