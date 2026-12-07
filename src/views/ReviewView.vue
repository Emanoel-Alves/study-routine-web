<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { RouterLink, useRoute, useRouter } from "vue-router";
import { currentUser, logout } from "../auth";
import {
  createMaterial,
  getContent,
  isFlashcardSessionMaterial,
  isMindmapMaterial,
  isReviewDeckMaterial,
  parseReviewDeck,
  serializeReviewDeck,
  updateMaterial,
  updateTopicReviewSchedule,
  type ContentSnapshot,
  type Material,
  type MaterialInput,
  type ReviewFlashcard,
  type Topic,
} from "../content";
import { generateTopicFlashcards, indexTopicMaterials } from "../ai";
import FlashcardCard from "../components/FlashcardCard.vue";
import {
  createReviewFlashcards,
  isReviewDue,
  previewReviewInterval,
  scheduleReview,
  type ReviewRating,
} from "../review-scheduler";

interface ReviewQueueItem {
  card: ReviewFlashcard;
  material: Material;
  topic: Topic;
}

interface ReviewDeckCounts {
  pending: number;
  total: number;
}

const route = useRoute();
const router = useRouter();
const content = ref<ContentSnapshot>({
  subjects: [],
  topics: [],
  materials: [],
});
const loading = ref(true);
const generating = ref(false);
const saving = ref(false);
const errorMessage = ref("");
const statusMessage = ref("");
const reviewedCount = ref(0);
const sessionTotal = ref(0);
const answerRevealed = ref(false);
const selectedSubjectId = ref("");
const selectedTopicId = ref("");

const requestedTopicId = computed(() =>
  typeof route.query.topicId === "string" ? route.query.topicId : "",
);
const selectedTopic = computed(
  () =>
    content.value.topics.find((topic) => topic.id === requestedTopicId.value) ??
    null,
);
const reviewCards = computed<ReviewQueueItem[]>(() =>
  content.value.materials.filter(isReviewDeckMaterial).flatMap((material) => {
    const topic = content.value.topics.find(
      (item) => item.id === material.topicId,
    );
    const cards = parseReviewDeck(material.text);
    if (!topic || !cards) return [];
    return cards.map((card) => ({ card, material, topic }));
  }),
);
const filteredReviewCards = computed(() =>
  reviewCards.value.filter(
    ({ topic }) =>
      (!selectedSubjectId.value ||
        topic.subjectId === selectedSubjectId.value) &&
      (!selectedTopicId.value || topic.id === selectedTopicId.value),
  ),
);
const dueCards = computed(() =>
  filteredReviewCards.value
    .filter(({ card }) => isReviewDue(card))
    .sort((first, second) => first.card.dueAt.localeCompare(second.card.dueAt)),
);
const currentItem = computed(() => dueCards.value[0] ?? null);
const nextScheduledReview = computed(
  () =>
    filteredReviewCards.value
      .filter(({ card }) => !isReviewDue(card))
      .sort((first, second) =>
        first.card.dueAt.localeCompare(second.card.dueAt),
      )
      .at(0) ?? null,
);
const topicsBySubject = computed(() =>
  Object.fromEntries(
    content.value.subjects.map((subject) => [
      subject.id,
      content.value.topics.filter((topic) => topic.subjectId === subject.id),
    ]),
  ),
);
const allDeckCounts = computed(() => countReviewCards(reviewCards.value));
const subjectDeckCounts = computed<Record<string, ReviewDeckCounts>>(() => {
  const counts: Record<string, ReviewDeckCounts> = {};
  for (const subject of content.value.subjects) {
    counts[subject.id] = { pending: 0, total: 0 };
  }
  for (const { card, topic } of reviewCards.value) {
    const count = counts[topic.subjectId];
    if (!count) continue;
    count.total += 1;
    if (isReviewDue(card)) count.pending += 1;
  }
  return counts;
});
const topicDeckCounts = computed<Record<string, ReviewDeckCounts>>(() => {
  const counts: Record<string, ReviewDeckCounts> = {};
  for (const topic of content.value.topics) {
    counts[topic.id] = { pending: 0, total: 0 };
  }
  for (const { card, topic } of reviewCards.value) {
    const count = counts[topic.id];
    if (!count) continue;
    count.total += 1;
    if (isReviewDue(card)) count.pending += 1;
  }
  return counts;
});
const activeDeckCounts = computed(() =>
  selectedTopicId.value
    ? (topicDeckCounts.value[selectedTopicId.value] ?? {
        pending: 0,
        total: 0,
      })
    : selectedSubjectId.value
      ? (subjectDeckCounts.value[selectedSubjectId.value] ?? {
          pending: 0,
          total: 0,
        })
      : allDeckCounts.value,
);
const subjectName = (topic: Topic): string =>
  content.value.subjects.find((subject) => subject.id === topic.subjectId)
    ?.name ?? "Disciplina";
const progress = computed(() =>
  sessionTotal.value > 0
    ? Math.min(
        100,
        Math.round((reviewedCount.value / sessionTotal.value) * 100),
      )
    : 0,
);

function countReviewCards(cards: ReviewQueueItem[]): ReviewDeckCounts {
  return {
    pending: cards.filter(({ card }) => isReviewDue(card)).length,
    total: cards.length,
  };
}

function selectReviewDeck(subjectId = "", topicId = ""): void {
  selectedSubjectId.value = subjectId;
  selectedTopicId.value = topicId;
  reviewedCount.value = 0;
  answerRevealed.value = false;
  statusMessage.value = "";
  sessionTotal.value = dueCards.value.length;
}

function selectSubjectFilter(event: Event): void {
  const target = event.target;
  if (!(target instanceof HTMLSelectElement)) return;
  selectReviewDeck(target.value);
}

function selectTopicFilter(event: Event): void {
  const target = event.target;
  if (!(target instanceof HTMLSelectElement)) return;
  selectReviewDeck(selectedSubjectId.value, target.value);
}

function artifactInput(material: Material, text: string): MaterialInput {
  return {
    topicId: material.topicId,
    title: material.title,
    type: material.type,
    url: material.url,
    text,
    professor: material.professor ?? "",
    thumbnailUrl: material.thumbnailUrl ?? "",
  };
}

function replaceMaterial(updated: Material): void {
  content.value.materials = content.value.materials.map((material) =>
    material.id === updated.id ? updated : material,
  );
}

async function updateTopicScheduleIfCaughtUp(topicId: string): Promise<void> {
  const topicCards = reviewCards.value.filter(
    ({ topic }) => topic.id === topicId,
  );
  if (topicCards.some(({ card }) => isReviewDue(card))) return;
  const nextDueAt =
    topicCards
      .map(({ card }) => card.dueAt)
      .sort((first, second) => first.localeCompare(second))[0] ?? null;
  const updatedTopic = await updateTopicReviewSchedule(topicId, nextDueAt);
  content.value.topics = content.value.topics.map((topic) =>
    topic.id === topicId ? updatedTopic : topic,
  );
}

async function rateCurrentCard(rating: ReviewRating): Promise<void> {
  const item = currentItem.value;
  if (!item || saving.value) return;

  saving.value = true;
  errorMessage.value = "";
  statusMessage.value = "";
  const updatedCard = scheduleReview(item.card, rating);
  const deck = parseReviewDeck(item.material.text);
  if (!deck) {
    errorMessage.value =
      "O baralho salvo está inválido; não foi possível revisar.";
    saving.value = false;
    return;
  }
  const updatedDeck = deck.map((card) =>
    card.id === updatedCard.id ? updatedCard : card,
  );

  try {
    const updatedMaterial = await updateMaterial(
      item.material.id,
      artifactInput(item.material, serializeReviewDeck(updatedDeck)),
    );
    replaceMaterial(updatedMaterial);
    reviewedCount.value += 1;
    answerRevealed.value = false;
    await updateTopicScheduleIfCaughtUp(item.topic.id);
    if (dueCards.value.length === 0) {
      statusMessage.value =
        "Revisão concluída. As próximas datas foram agendadas.";
    }
  } catch (error) {
    errorMessage.value =
      error instanceof Error
        ? error.message
        : "Não foi possível salvar a avaliação deste flashcard.";
  } finally {
    saving.value = false;
  }
}

async function generateTopicDeck(topic: Topic): Promise<void> {
  if (generating.value) return;
  generating.value = true;
  errorMessage.value = "";
  statusMessage.value = "";
  try {
    const materials = content.value.materials.filter(
      (material) =>
        material.topicId === topic.id &&
        !isFlashcardSessionMaterial(material) &&
        !isReviewDeckMaterial(material) &&
        !isMindmapMaterial(material),
    );
    if (!materials.some((material) => material.url || material.text.trim())) {
      throw new Error(
        "Anexe um material com texto ou link a este tópico antes de gerar a revisão.",
      );
    }

    await indexTopicMaterials(topic.id);
    const result = await generateTopicFlashcards(
      topic.id,
      `Crie flashcards de revisão espaçada sobre "${topic.name}". Cubra os principais conceitos e pontos importantes presentes nos materiais anexados. Faça perguntas objetivas e respostas concisas, sem repetir cartões anteriores.`,
    );
    if (result.cards.length === 0) {
      statusMessage.value =
        "Os assuntos dos materiais já têm flashcards; nenhum cartão repetido foi adicionado.";
      return;
    }

    const cards = createReviewFlashcards(result.cards);
    const savedMaterial = await createMaterial(topic.subjectId, {
      topicId: topic.id,
      title: `Revisão espaçada: ${topic.name}`.slice(0, 200),
      type: "document",
      url: "",
      text: serializeReviewDeck(cards),
      professor: "",
      thumbnailUrl: "",
    });
    content.value.materials = [savedMaterial, ...content.value.materials];
    sessionTotal.value = dueCards.value.length;
    statusMessage.value = `${cards.length} flashcards novos adicionados à revisão.`;
  } catch (error) {
    errorMessage.value =
      error instanceof Error
        ? error.message
        : "Não foi possível gerar flashcards para este tópico.";
  } finally {
    generating.value = false;
  }
}

async function loadReview(): Promise<void> {
  loading.value = true;
  errorMessage.value = "";
  try {
    content.value = await getContent();
    if (requestedTopicId.value) {
      if (!selectedTopic.value) {
        throw new Error("O tópico desta revisão não foi encontrado.");
      }
      selectedSubjectId.value = selectedTopic.value.subjectId;
      selectedTopicId.value = selectedTopic.value.id;
      sessionTotal.value = dueCards.value.length;
      await generateTopicDeck(selectedTopic.value);
      sessionTotal.value = dueCards.value.length;
    } else {
      sessionTotal.value = dueCards.value.length;
    }
  } catch (error) {
    errorMessage.value =
      error instanceof Error
        ? error.message
        : "Não foi possível carregar os flashcards para revisão.";
  } finally {
    loading.value = false;
  }
}

function formatDueAt(value: string): string {
  return new Intl.DateTimeFormat("pt-BR", {
    dateStyle: "short",
    timeStyle: "short",
  }).format(new Date(value));
}

async function logoutAndReturnToLogin(): Promise<void> {
  try {
    await logout();
  } catch (error) {
    console.error("Não foi possível encerrar a sessão no servidor.", error);
  }
  await router.replace({ name: "login" });
}

onMounted(loadReview);
</script>

<template>
  <div class="app-shell">
    <header class="topbar">
      <RouterLink class="brand" to="/" aria-label="Study Routine — visão geral">
        <span class="brand-mark" aria-hidden="true">
          <span class="material-symbols-rounded">school</span>
        </span>
        <span>Study Routine</span>
      </RouterLink>
      <nav class="content-navigation" aria-label="Navegação principal">
        <RouterLink to="/">Visão geral</RouterLink>
        <RouterLink to="/content">Conteúdo</RouterLink>
        <RouterLink to="/review">Revisão</RouterLink>
        <RouterLink to="/planning">Planejamento</RouterLink>
        <RouterLink to="/questions">Questões</RouterLink>
      </nav>
      <div class="account-menu">
        <span class="topbar-note">{{ currentUser?.email }}</span>
        <button
          class="text-button"
          type="button"
          @click="logoutAndReturnToLogin"
        >
          Sair
        </button>
      </div>
    </header>

    <main class="main-content review-page">
      <div class="content-page-heading">
        <div>
          <p class="eyebrow">Repetição espaçada</p>
          <h1>Revisão de flashcards</h1>
          <p class="page-intro">
            Escolha um conteúdo ou tópico para filtrar os cartões. Vire cada
            cartão e avalie sua lembrança para agendar a próxima revisão.
          </p>
        </div>
        <RouterLink class="secondary-button" to="/content">
          Voltar ao conteúdo
        </RouterLink>
      </div>

      <p
        v-if="errorMessage"
        class="content-alert content-alert--error"
        role="alert"
      >
        {{ errorMessage }}
      </p>
      <p
        v-if="statusMessage"
        class="content-alert content-alert--success"
        role="status"
      >
        {{ statusMessage }}
      </p>
      <p v-if="loading || generating" class="content-loading" role="status">
        {{
          generating
            ? "Lendo os materiais e criando flashcards..."
            : "Carregando revisões..."
        }}
      </p>

      <div v-else class="review-browser">
        <section
          class="review-deck-panel panel"
          aria-label="Filtros da revisão"
        >
          <div class="review-deck-heading">
            <div>
              <h2>Filtrar revisão</h2>
              <p>Escolha um conteúdo e, se quiser, um tópico.</p>
            </div>
          </div>
          <div class="review-filter-grid">
            <label class="review-filter-field">
              <span>Conteúdo</span>
              <select
                class="review-filter-select"
                aria-label="Filtrar por conteúdo"
                :value="selectedSubjectId"
                @change="selectSubjectFilter"
              >
                <option value="">
                  Todos os conteúdos ({{ allDeckCounts.pending }} pendentes /
                  {{ allDeckCounts.total }} cartões)
                </option>
                <option
                  v-for="subject in content.subjects"
                  :key="subject.id"
                  :value="subject.id"
                >
                  {{ subject.name }} ({{
                    subjectDeckCounts[subject.id]?.pending ?? 0
                  }}
                  pendentes /
                  {{ subjectDeckCounts[subject.id]?.total ?? 0 }} cartões)
                </option>
              </select>
            </label>
            <label class="review-filter-field">
              <span>Tópico</span>
              <select
                class="review-filter-select"
                aria-label="Filtrar por tópico"
                :value="selectedTopicId"
                :disabled="!selectedSubjectId"
                @change="selectTopicFilter"
              >
                <option value="">
                  {{
                    selectedSubjectId
                      ? "Todos os tópicos deste conteúdo"
                      : "Selecione um conteúdo primeiro"
                  }}
                </option>
                <option
                  v-for="topic in topicsBySubject[selectedSubjectId] ?? []"
                  :key="topic.id"
                  :value="topic.id"
                >
                  {{ topic.name }} ({{
                    topicDeckCounts[topic.id]?.pending ?? 0
                  }}
                  pendentes /
                  {{ topicDeckCounts[topic.id]?.total ?? 0 }} cartões)
                </option>
              </select>
            </label>
          </div>
          <p class="review-filter-summary">
            <strong>{{ activeDeckCounts.pending }}</strong>
            pendentes de
            <strong>{{ activeDeckCounts.total }}</strong>
            cartões neste filtro
          </p>
        </section>

        <div class="review-session-column">
          <section
            v-if="currentItem"
            class="review-study-card"
            aria-label="Sessão de revisão"
          >
            <div class="review-study-heading">
              <div>
                <p class="eyebrow">
                  {{ subjectName(currentItem.topic) }} ·
                  {{ currentItem.topic.name }}
                </p>
                <h2>{{ currentItem.material.title }}</h2>
              </div>
              <span class="review-card-count">
                {{ reviewedCount }} / {{ sessionTotal }} revisados
              </span>
            </div>
            <div
              class="review-progress"
              role="progressbar"
              aria-label="Progresso da revisão"
              :aria-valuemin="0"
              :aria-valuemax="sessionTotal"
              :aria-valuenow="reviewedCount"
            >
              <span :style="{ width: `${progress}%` }" />
            </div>
            <FlashcardCard
              :key="currentItem.card.id"
              class="review-flashcard"
              :question="currentItem.card.question"
              :answer="currentItem.card.answer"
              @flipped="answerRevealed = $event"
            />
            <p v-if="!answerRevealed" class="review-hint">
              Tente lembrar antes de revelar a resposta.
            </p>
            <div
              v-else
              class="review-ratings"
              aria-label="Avalie sua lembrança"
            >
              <button
                v-for="rating in [
                  { value: 'again', label: 'De novo' },
                  { value: 'hard', label: 'Difícil' },
                  { value: 'good', label: 'Bom' },
                  { value: 'easy', label: 'Fácil' },
                ] as const"
                :key="rating.value"
                class="review-rating-button"
                type="button"
                :disabled="saving"
                @click="rateCurrentCard(rating.value)"
              >
                <small>
                  {{ previewReviewInterval(currentItem.card, rating.value) }}
                </small>
                <strong>{{ rating.label }}</strong>
              </button>
            </div>
            <p v-if="saving" class="content-loading" role="status">
              Salvando sua avaliação...
            </p>
          </section>

          <section v-else class="review-empty panel">
            <span class="material-symbols-rounded" aria-hidden="true">
              event_available
            </span>
            <h2>
              {{
                selectedTopicId
                  ? "Nenhuma revisão pendente neste tópico"
                  : selectedSubjectId
                    ? "Nenhuma revisão pendente neste conteúdo"
                    : "Tudo revisado por agora"
              }}
            </h2>
            <p v-if="nextScheduledReview">
              Próximo cartão de {{ nextScheduledReview.topic.name }}:
              {{ formatDueAt(nextScheduledReview.card.dueAt) }}.
            </p>
            <p v-else-if="!filteredReviewCards.length && selectedTopicId">
              Ainda não há flashcards salvos neste tópico.
            </p>
            <p v-else-if="!filteredReviewCards.length && selectedSubjectId">
              Este conteúdo ainda não tem flashcards salvos.
            </p>
            <p v-else>
              Os cartões deste filtro reaparecerão aqui quando chegar a hora de
              revisá-los.
            </p>
            <RouterLink class="primary-button" to="/content">
              Ir para o conteúdo
            </RouterLink>
          </section>
        </div>
      </div>
    </main>
  </div>
</template>

<style scoped>
.review-page {
  display: grid;
  gap: 18px;
}

.review-browser {
  display: grid;
  grid-template-columns: minmax(230px, 300px) minmax(0, 1fr);
  align-items: start;
  gap: 18px;
}

.review-deck-panel {
  display: grid;
  gap: 14px;
  padding: 16px;
}

.review-deck-heading h2 {
  margin: 0;
  color: var(--color-ink);
  font-size: 15px;
}

.review-deck-heading p {
  margin: 4px 0 0;
  color: var(--color-muted);
  font-size: 11px;
}

.review-filter-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
}

.review-filter-field {
  display: grid;
  min-width: 0;
  gap: 6px;
  color: var(--color-muted);
  font-size: 12px;
  font-weight: 650;
}

.review-filter-select {
  width: 100%;
  min-width: 0;
  min-height: 42px;
  padding: 8px 34px 8px 10px;
  border: 1px solid var(--color-border);
  border-radius: 9px;
  background: #fff;
  color: var(--color-ink);
  cursor: pointer;
  font: inherit;
  font-size: 13px;
}

.review-filter-select:focus-visible {
  border-color: var(--color-primary);
  outline: 2px solid var(--color-primary-soft);
}

.review-filter-select:disabled {
  background: var(--color-surface-soft);
  color: var(--color-muted);
  cursor: not-allowed;
}

.review-filter-summary {
  margin: 0;
  color: var(--color-muted);
  font-size: 12px;
}

.review-filter-summary strong {
  color: var(--color-primary);
  font-weight: 700;
}

.review-session-column {
  min-width: 0;
}

.review-study-card {
  display: grid;
  gap: 18px;
  max-width: 860px;
  margin: 0 auto;
  padding: clamp(18px, 4vw, 36px);
  border: 1px solid var(--color-border);
  border-radius: 18px;
  background: #fff;
  box-shadow: var(--shadow-card);
}

.review-study-heading {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
}

.review-study-heading h2 {
  margin: 4px 0 0;
  color: var(--color-ink);
  font-size: clamp(18px, 3vw, 24px);
}

.review-study-heading .eyebrow {
  margin: 0;
}

.review-card-count,
.review-hint {
  color: var(--color-muted);
  font-size: 13px;
}

.review-card-count {
  white-space: nowrap;
}

.review-progress {
  height: 7px;
  overflow: hidden;
  border-radius: 999px;
  background: #e8efed;
}

.review-progress span {
  display: block;
  height: 100%;
  border-radius: inherit;
  background: var(--color-primary);
  transition: width 180ms ease;
}

.review-flashcard :deep(.flashcard-card-face) {
  min-height: 240px;
  justify-content: center;
  text-align: center;
}

.review-hint {
  margin: 0;
  text-align: center;
}

.review-ratings {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 10px;
}

.review-rating-button {
  display: grid;
  min-height: 58px;
  align-content: center;
  gap: 3px;
  border: 1px solid var(--color-border);
  border-radius: 12px;
  background: #f7f9f8;
  color: var(--color-ink);
  cursor: pointer;
  font: inherit;
}

.review-rating-button:hover:not(:disabled) {
  border-color: var(--color-primary);
  background: var(--color-primary-soft);
}

.review-rating-button small {
  color: var(--color-muted);
  font-size: 11px;
}

.review-rating-button strong {
  font-size: 13px;
}

.review-rating-button:disabled {
  cursor: wait;
  opacity: 0.6;
}

.review-empty {
  display: grid;
  justify-items: center;
  gap: 12px;
  padding: 38px 20px;
  text-align: center;
}

.review-empty > .material-symbols-rounded {
  color: var(--color-primary);
  font-size: 34px;
}

.review-empty h2,
.review-empty p {
  margin: 0;
}

.review-empty p {
  max-width: 560px;
  color: var(--color-muted);
}

@media (max-width: 580px) {
  .review-ratings {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .review-study-heading {
    flex-direction: column;
  }
}

@media (max-width: 760px) {
  .review-browser {
    grid-template-columns: minmax(0, 1fr);
  }

  .review-session-column {
    order: -1;
  }

  .review-study-card {
    max-width: none;
    margin: 0;
  }
}

@media (max-width: 520px) {
  .review-filter-grid {
    grid-template-columns: minmax(0, 1fr);
  }
}

@media (prefers-reduced-motion: reduce) {
  .review-progress span {
    transition: none;
  }
}
</style>
