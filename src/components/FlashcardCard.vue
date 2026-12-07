<script setup lang="ts">
import { ref } from "vue";

defineProps<{
  question: string;
  answer: string;
}>();

const emit = defineEmits<{ flipped: [value: boolean] }>();
const flipped = ref(false);

function toggleCard(): void {
  flipped.value = !flipped.value;
  emit("flipped", flipped.value);
}
</script>

<template>
  <button
    class="flashcard-card"
    :class="{ 'flashcard-card--flipped': flipped }"
    type="button"
    :aria-expanded="flipped"
    :aria-label="flipped ? 'Voltar à pergunta' : 'Ver resposta'"
    @click="toggleCard"
  >
    <span class="flashcard-card-inner">
      <span
        class="flashcard-card-face flashcard-card-face--front"
        :aria-hidden="flipped"
      >
        <strong>Pergunta</strong>
        <span>{{ question }}</span>
        <small>Clique para ver a resposta</small>
      </span>
      <span
        class="flashcard-card-face flashcard-card-face--back"
        :aria-hidden="!flipped"
      >
        <strong>Resposta</strong>
        <span>{{ answer }}</span>
        <small>Clique para voltar</small>
      </span>
    </span>
  </button>
</template>

<style scoped>
.flashcard-card {
  display: block;
  width: 100%;
  padding: 0;
  border: 0;
  border-radius: 12px;
  background: transparent;
  color: inherit;
  cursor: pointer;
  font: inherit;
  perspective: 1000px;
  text-align: left;
}

.flashcard-card:focus-visible {
  outline: 3px solid var(--color-primary);
  outline-offset: 3px;
}

.flashcard-card-inner {
  display: grid;
  transform-style: preserve-3d;
  transition: transform 420ms cubic-bezier(0.2, 0.7, 0.2, 1);
}

.flashcard-card--flipped .flashcard-card-inner {
  transform: rotateY(180deg);
}

.flashcard-card-face {
  grid-area: 1 / 1;
  display: flex;
  min-height: 122px;
  flex-direction: column;
  justify-content: space-between;
  gap: 12px;
  padding: 14px;
  border: 1px solid var(--color-border);
  border-radius: 12px;
  box-shadow:
    0 2px 6px rgb(23 53 67 / 10%),
    0 1px 2px rgb(23 53 67 / 6%);
  backface-visibility: hidden;
  -webkit-backface-visibility: hidden;
  transition: box-shadow 180ms ease;
}

.flashcard-card:hover .flashcard-card-face {
  box-shadow:
    0 7px 18px rgb(23 53 67 / 16%),
    0 2px 5px rgb(23 53 67 / 8%);
}

.flashcard-card-face--front {
  border-color: #c7d9ec;
  background: #eef5fc;
  color: #233d56;
}

.flashcard-card-face--back {
  transform: rotateY(180deg);
  border-color: #b4d6ce;
  background: #e8f5f1;
  color: #174f48;
}

.flashcard-card-face strong {
  color: var(--color-muted);
  font-size: 10px;
  font-weight: 650;
  letter-spacing: 0.04em;
  text-transform: uppercase;
}

.flashcard-card-face > span {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.flashcard-card-face small {
  color: var(--color-muted);
  font-size: 10px;
}

@media (prefers-reduced-motion: reduce) {
  .flashcard-card-inner,
  .flashcard-card-face {
    transition: none;
  }
}
</style>
