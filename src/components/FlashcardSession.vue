<script setup lang="ts">
import { computed, ref } from "vue";
import type { Flashcard } from "../content";
import FlashcardCard from "./FlashcardCard.vue";

const props = defineProps<{
  cards: Flashcard[];
  title: string;
}>();

const currentIndex = ref(0);
const currentCard = computed(() => props.cards[currentIndex.value] ?? null);
const progress = computed(() =>
  props.cards.length
    ? ((currentIndex.value + 1) / props.cards.length) * 100
    : 0,
);

function moveToCard(offset: number): void {
  currentIndex.value = Math.max(
    0,
    Math.min(props.cards.length - 1, currentIndex.value + offset),
  );
}
</script>

<template>
  <section class="flashcard-session" aria-label="Sessão de flashcards">
    <h4>{{ title }}</h4>
    <p v-if="currentCard" class="flashcard-session-count" role="status">
      Cartão {{ currentIndex + 1 }} de {{ cards.length }}
    </p>
    <div
      v-if="currentCard"
      class="flashcard-session-progress"
      role="progressbar"
      aria-label="Progresso da sessão"
      :aria-valuemin="1"
      :aria-valuemax="cards.length"
      :aria-valuenow="currentIndex + 1"
    >
      <span :style="{ width: `${progress}%` }" />
    </div>
    <FlashcardCard
      v-if="currentCard"
      :key="currentCard.id"
      :question="currentCard.question"
      :answer="currentCard.answer"
    />
    <p v-else class="flashcard-session-error" role="alert">
      Não foi possível abrir esta sessão: nenhum flashcard válido foi
      encontrado.
    </p>
    <div v-if="currentCard" class="flashcard-session-controls">
      <button
        type="button"
        class="secondary-button"
        :disabled="currentIndex === 0"
        @click="moveToCard(-1)"
      >
        Anterior
      </button>
      <button
        type="button"
        class="secondary-button"
        :disabled="currentIndex === cards.length - 1"
        @click="moveToCard(1)"
      >
        Próximo
      </button>
    </div>
  </section>
</template>

<style scoped>
.flashcard-session {
  display: grid;
  gap: 10px;
  margin-top: 10px;
  padding: 12px;
  border: 1px solid var(--color-border);
  border-radius: 12px;
  background: #f8fafb;
}

.flashcard-session h4,
.flashcard-session-count,
.flashcard-session-error {
  margin: 0;
}

.flashcard-session h4 {
  color: var(--color-ink);
  font-size: 12px;
}

.flashcard-session-count {
  color: var(--color-muted);
  font-size: 11px;
}

.flashcard-session-progress {
  height: 5px;
  overflow: hidden;
  border-radius: 999px;
  background: #e5ecee;
}

.flashcard-session-progress span {
  display: block;
  height: 100%;
  border-radius: inherit;
  background: var(--color-primary);
  transition: width 180ms ease;
}

.flashcard-session-controls {
  display: flex;
  justify-content: space-between;
  gap: 8px;
}

.flashcard-session-controls button:disabled {
  cursor: not-allowed;
  opacity: 0.55;
}

.flashcard-session-error {
  color: #a23c35;
  font-size: 12px;
}

@media (prefers-reduced-motion: reduce) {
  .flashcard-session-progress span {
    transition: none;
  }
}
</style>
