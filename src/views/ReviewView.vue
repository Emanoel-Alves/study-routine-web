<script setup lang="ts">
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  watch,
} from "vue";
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
import { getQuestions, type StudyQuestion } from "../questions";
import {
  analyzeTopicReview,
  reinforcementMaxIntervalSeconds,
  reinforcementQuestionSampleSize,
  type TopicReviewAnalysis,
} from "../review-analysis";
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
  new: number;
  learning: number;
  review: number;
}

const reviewDaySeconds = 24 * 60 * 60;

const route = useRoute();
const router = useRouter();
const content = ref<ContentSnapshot>({
  subjects: [],
  topics: [],
  materials: [],
});
const questions = ref<StudyQuestion[]>([]);
const loading = ref(true);
const generating = ref(false);
const saving = ref(false);
const errorMessage = ref("");
const questionAnalysisError = ref("");
const statusMessage = ref("");
const reviewedCount = ref(0);
const sessionTotal = ref(0);
const answerRevealed = ref(false);
const selectedSubjectId = ref("");
const selectedTopicId = ref("");
const expandedSubjectId = ref("");
const deckDialogOpen = ref(false);
const mobileDeckTrigger = ref<HTMLButtonElement | null>(null);
const mobileDeckClose = ref<HTMLButtonElement | null>(null);
const previousBodyOverflow = ref("");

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
const topicReviewAnalysis = computed<Record<string, TopicReviewAnalysis>>(
  () => {
    const analysis: Record<string, TopicReviewAnalysis> = {};
    for (const topic of content.value.topics) {
      analysis[topic.id] = analyzeTopicReview(
        questions.value.filter((question) => question.topicId === topic.id),
        reviewCards.value
          .filter((item) => item.topic.id === topic.id)
          .map((item) => item.card),
      );
    }
    return analysis;
  },
);
const currentTopicId = computed(
  () => selectedTopicId.value || currentItem.value?.topic.id || "",
);
const currentTopicAnalysis = computed(
  () => topicReviewAnalysis.value[currentTopicId.value] ?? null,
);
const showCurrentTopicAnalysis = computed(
  () =>
    currentTopicAnalysis.value !== null &&
    (currentTopicAnalysis.value.answeredQuestions > 0 ||
      currentTopicAnalysis.value.totalRatings > 0),
);
const currentReviewScheduleOptions = computed(() =>
  currentTopicAnalysis.value?.needsReinforcement
    ? { maxIntervalSeconds: reinforcementMaxIntervalSeconds }
    : {},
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
    counts[subject.id] = emptyReviewDeckCounts();
  }
  for (const { card, topic } of reviewCards.value) {
    const count = counts[topic.subjectId];
    if (!count) continue;
    addDueCardToCounts(count, card);
  }
  return counts;
});
const topicDeckCounts = computed<Record<string, ReviewDeckCounts>>(() => {
  const counts: Record<string, ReviewDeckCounts> = {};
  for (const topic of content.value.topics) {
    counts[topic.id] = emptyReviewDeckCounts();
  }
  for (const { card, topic } of reviewCards.value) {
    const count = counts[topic.id];
    if (!count) continue;
    addDueCardToCounts(count, card);
  }
  return counts;
});
const activeDeckCounts = computed(() =>
  selectedTopicId.value
    ? (topicDeckCounts.value[selectedTopicId.value] ?? {
        new: 0,
        learning: 0,
        review: 0,
      })
    : selectedSubjectId.value
      ? (subjectDeckCounts.value[selectedSubjectId.value] ?? {
          new: 0,
          learning: 0,
          review: 0,
        })
      : allDeckCounts.value,
);
const activePendingCount = computed(
  () =>
    activeDeckCounts.value.new +
    activeDeckCounts.value.learning +
    activeDeckCounts.value.review,
);
const activeDeckLabel = computed(() => {
  if (selectedTopicId.value) {
    return (
      content.value.topics.find((topic) => topic.id === selectedTopicId.value)
        ?.name ?? "Tópico selecionado"
    );
  }
  if (selectedSubjectId.value) {
    return (
      content.value.subjects.find(
        (subject) => subject.id === selectedSubjectId.value,
      )?.name ?? "Conteúdo selecionado"
    );
  }
  return "Todos os conteúdos";
});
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
  const counts = emptyReviewDeckCounts();
  for (const { card } of cards) addDueCardToCounts(counts, card);
  return counts;
}

function emptyReviewDeckCounts(): ReviewDeckCounts {
  return { new: 0, learning: 0, review: 0 };
}

function addDueCardToCounts(
  counts: ReviewDeckCounts,
  card: ReviewFlashcard,
): void {
  if (!isReviewDue(card)) return;
  if (!card.lastReviewedAt) {
    counts.new += 1;
  } else if (card.intervalSeconds < reviewDaySeconds) {
    counts.learning += 1;
  } else {
    counts.review += 1;
  }
}

function selectReviewDeck(subjectId = "", topicId = ""): void {
  selectedSubjectId.value = subjectId;
  selectedTopicId.value = topicId;
  reviewedCount.value = 0;
  answerRevealed.value = false;
  statusMessage.value = "";
  sessionTotal.value = dueCards.value.length;
}

function selectAllReviewDecks(): void {
  selectReviewDeck();
  expandedSubjectId.value = "";
  deckDialogOpen.value = false;
}

function selectSubject(subjectId: string): void {
  selectReviewDeck(subjectId);
  expandedSubjectId.value = subjectId;
}

function selectTopic(subjectId: string, topicId: string): void {
  selectReviewDeck(subjectId, topicId);
  expandedSubjectId.value = subjectId;
  deckDialogOpen.value = false;
}

function toggleSubjectTopics(subjectId: string): void {
  expandedSubjectId.value =
    expandedSubjectId.value === subjectId ? "" : subjectId;
}

function closeDeckDialog(): void {
  deckDialogOpen.value = false;
}

function handleDeckDialogKeydown(event: KeyboardEvent): void {
  if (event.key === "Escape" && deckDialogOpen.value) {
    closeDeckDialog();
  }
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

function previewCurrentInterval(rating: ReviewRating): string {
  const item = currentItem.value;
  if (!item) return "";
  return previewReviewInterval(
    item.card,
    rating,
    new Date(),
    currentReviewScheduleOptions.value,
  );
}

async function rateCurrentCard(rating: ReviewRating): Promise<void> {
  const item = currentItem.value;
  if (!item || saving.value) return;

  saving.value = true;
  errorMessage.value = "";
  statusMessage.value = "";
  const updatedCard = scheduleReview(
    item.card,
    rating,
    new Date(),
    currentReviewScheduleOptions.value,
  );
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
  questionAnalysisError.value = "";
  try {
    const [contentResult, questionsResult] = await Promise.allSettled([
      getContent(),
      getQuestions(),
    ]);
    if (contentResult.status === "rejected") throw contentResult.reason;
    content.value = contentResult.value;
    if (questionsResult.status === "fulfilled") {
      questions.value = questionsResult.value;
    } else {
      questionAnalysisError.value =
        questionsResult.reason instanceof Error
          ? questionsResult.reason.message
          : "Não foi possível carregar o desempenho das questões.";
    }
    if (requestedTopicId.value) {
      if (!selectedTopic.value) {
        throw new Error("O tópico desta revisão não foi encontrado.");
      }
      selectedSubjectId.value = selectedTopic.value.subjectId;
      selectedTopicId.value = selectedTopic.value.id;
      expandedSubjectId.value = selectedTopic.value.subjectId;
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

watch(deckDialogOpen, async (isOpen) => {
  if (typeof document === "undefined") return;
  if (isOpen) {
    previousBodyOverflow.value = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    await nextTick();
    mobileDeckClose.value?.focus();
    return;
  }
  document.body.style.overflow = previousBodyOverflow.value;
  await nextTick();
  mobileDeckTrigger.value?.focus();
});

onMounted(() => {
  window.addEventListener("keydown", handleDeckDialogKeydown);
  void loadReview();
});

onBeforeUnmount(() => {
  window.removeEventListener("keydown", handleDeckDialogKeydown);
  if (deckDialogOpen.value && typeof document !== "undefined") {
    document.body.style.overflow = previousBodyOverflow.value;
  }
});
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
        <RouterLink to="/contests">Concursos</RouterLink>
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
        v-if="questionAnalysisError"
        class="content-alert content-alert--warning"
        role="status"
      >
        Não foi possível combinar a revisão com as questões:
        {{ questionAnalysisError }} A sessão de flashcards continua disponível.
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
        <div
          class="review-deck-layer"
          :class="{ 'review-deck-layer--open': deckDialogOpen }"
          @click.self="closeDeckDialog"
        >
          <section
            id="review-deck-panel"
            class="review-deck-panel panel"
            :role="deckDialogOpen ? 'dialog' : undefined"
            :aria-modal="deckDialogOpen ? 'true' : undefined"
            aria-labelledby="review-deck-title"
          >
            <div class="review-deck-heading">
              <div>
                <h2 id="review-deck-title">Conteúdos</h2>
                <p>Selecione um conteúdo ou abra para escolher um tópico.</p>
              </div>
              <button
                v-if="deckDialogOpen"
                ref="mobileDeckClose"
                class="icon-action review-deck-close"
                type="button"
                aria-label="Fechar lista de conteúdos"
                @click="closeDeckDialog"
              >
                <span class="material-symbols-rounded" aria-hidden="true">
                  close
                </span>
              </button>
            </div>
            <div class="review-deck-columns" aria-hidden="true">
              <span>Baralho</span>
              <span class="review-deck-count--new">Novo</span>
              <span class="review-deck-count--learning">Aprender</span>
              <span class="review-deck-count--review">Revisar</span>
            </div>
            <button
              class="review-deck-item review-deck-item--all"
              :class="{
                'review-deck-item--selected':
                  !selectedSubjectId && !selectedTopicId,
              }"
              type="button"
              :aria-pressed="!selectedSubjectId && !selectedTopicId"
              @click="selectAllReviewDecks"
            >
              <span class="review-deck-name">Todos os conteúdos</span>
              <span class="review-deck-count review-deck-count--new">
                {{ allDeckCounts.new }}
              </span>
              <span class="review-deck-count review-deck-count--learning">
                {{ allDeckCounts.learning }}
              </span>
              <span class="review-deck-count review-deck-count--review">
                {{ allDeckCounts.review }}
              </span>
            </button>
            <div
              v-for="subject in content.subjects"
              :key="subject.id"
              class="review-deck-group"
            >
              <div class="review-deck-group-row">
                <button
                  class="review-deck-item review-deck-item--subject"
                  :class="{
                    'review-deck-item--selected':
                      selectedSubjectId === subject.id && !selectedTopicId,
                  }"
                  type="button"
                  :aria-pressed="
                    selectedSubjectId === subject.id && !selectedTopicId
                  "
                  @click="selectSubject(subject.id)"
                >
                  <span class="review-deck-name">{{ subject.name }}</span>
                  <span class="review-deck-count review-deck-count--new">
                    {{ subjectDeckCounts[subject.id]?.new ?? 0 }}
                  </span>
                  <span class="review-deck-count review-deck-count--learning">
                    {{ subjectDeckCounts[subject.id]?.learning ?? 0 }}
                  </span>
                  <span class="review-deck-count review-deck-count--review">
                    {{ subjectDeckCounts[subject.id]?.review ?? 0 }}
                  </span>
                </button>
                <button
                  class="review-deck-expand"
                  type="button"
                  :aria-label="
                    expandedSubjectId === subject.id
                      ? `Recolher tópicos de ${subject.name}`
                      : `Mostrar tópicos de ${subject.name}`
                  "
                  :aria-expanded="expandedSubjectId === subject.id"
                  @click="toggleSubjectTopics(subject.id)"
                >
                  <span class="material-symbols-rounded" aria-hidden="true">
                    {{
                      expandedSubjectId === subject.id
                        ? "expand_less"
                        : "expand_more"
                    }}
                  </span>
                </button>
              </div>
              <div
                v-if="expandedSubjectId === subject.id"
                :id="`review-topics-${subject.id}`"
                class="review-deck-topics"
              >
                <button
                  v-for="topic in topicsBySubject[subject.id] ?? []"
                  :key="topic.id"
                  class="review-deck-item review-deck-item--topic"
                  :class="{
                    'review-deck-item--selected': selectedTopicId === topic.id,
                  }"
                  type="button"
                  :aria-pressed="selectedTopicId === topic.id"
                  @click="selectTopic(subject.id, topic.id)"
                >
                  <span class="review-deck-name">{{ topic.name }}</span>
                  <span class="review-deck-count review-deck-count--new">
                    {{ topicDeckCounts[topic.id]?.new ?? 0 }}
                  </span>
                  <span class="review-deck-count review-deck-count--learning">
                    {{ topicDeckCounts[topic.id]?.learning ?? 0 }}
                  </span>
                  <span class="review-deck-count review-deck-count--review">
                    {{ topicDeckCounts[topic.id]?.review ?? 0 }}
                  </span>
                </button>
              </div>
            </div>
          </section>
        </div>

        <div class="review-session-column">
          <button
            ref="mobileDeckTrigger"
            class="review-mobile-filter-trigger"
            type="button"
            aria-haspopup="dialog"
            :aria-expanded="deckDialogOpen"
            aria-controls="review-deck-panel"
            @click="deckDialogOpen = true"
          >
            <span class="material-symbols-rounded" aria-hidden="true">
              filter_list
            </span>
            <span class="review-mobile-filter-name">
              {{ activeDeckLabel }}
            </span>
            <span class="review-mobile-filter-count">
              {{ activePendingCount }} pendentes
            </span>
          </button>
          <aside
            v-if="showCurrentTopicAnalysis"
            class="review-topic-analysis"
            :class="{
              'review-topic-analysis--reinforcement':
                currentTopicAnalysis?.needsReinforcement,
            }"
            aria-live="polite"
          >
            <strong>
              {{
                currentTopicAnalysis?.needsReinforcement
                  ? "Dificuldade confirmada neste tópico"
                  : currentTopicAnalysis?.questionDifficulty
                    ? "Atenção ao desempenho neste tópico"
                    : currentTopicAnalysis?.reviewDifficulty
                      ? "Flashcards sinalizados como difíceis"
                      : currentTopicAnalysis?.combinedAnalysisAvailable
                        ? "Sem dificuldade combinada identificada"
                        : "Análise combinada inconclusiva"
              }}
            </strong>
            <p v-if="currentTopicAnalysis?.answeredQuestions">
              Questões: {{ currentTopicAnalysis.accuracy }}% de acerto (certas:
              {{ currentTopicAnalysis.correctAnswers }}; erradas:
              {{
                currentTopicAnalysis.answeredQuestions -
                currentTopicAnalysis.correctAnswers
              }}
              de {{ currentTopicAnalysis.answeredQuestions }}).
            </p>
            <p v-else>Nenhuma questão respondida neste tópico ainda.</p>
            <p>
              Flashcards desde esta atualização:
              {{ currentTopicAnalysis?.againAndHardRatings }} marcações como “De
              novo” ou “Difícil” e
              {{ currentTopicAnalysis?.goodAndEasyRatings }} como “Bom” ou
              “Fácil”.
            </p>
            <p v-if="currentTopicAnalysis?.needsReinforcement">
              Nas próximas avaliações, os intervalos deste tópico serão
              limitados a 1 dia para reforçar o conteúdo.
            </p>
            <p v-else-if="currentTopicAnalysis?.questionDifficulty">
              As questões mostram baixo acerto, mas as marcações de dificuldade
              nos flashcards ainda não predominam. A prioridade aumenta quando
              os dois sinais apontam dificuldade.
            </p>
            <p v-else-if="currentTopicAnalysis?.reviewDifficulty">
              <template v-if="!currentTopicAnalysis.questionSampleSufficient">
                Faltam
                {{
                  reinforcementQuestionSampleSize -
                  currentTopicAnalysis.answeredQuestions
                }}
                questões respondidas para comparar os dois sinais.
              </template>
              <template v-else>
                As questões ainda não mostram baixo acerto suficiente para
                confirmar dificuldade combinada.
              </template>
            </p>
            <p v-else-if="!currentTopicAnalysis?.combinedAnalysisAvailable">
              Para combinar os sinais, responda pelo menos
              {{ reinforcementQuestionSampleSize }} questões e avalie
              flashcards. Os contadores atuais:
              {{ currentTopicAnalysis?.answeredQuestions }}/{{
                reinforcementQuestionSampleSize
              }}
              questões e {{ currentTopicAnalysis?.totalRatings }} ratings
              registrados.
            </p>
            <p v-else>
              Com os dados atuais, questões e ratings não indicam dificuldade ao
              mesmo tempo.
            </p>
            <p class="review-topic-analysis-note">
              Ratings anteriores a esta atualização não foram armazenados e não
              podem ser recuperados; a contagem começa nas próximas avaliações.
            </p>
          </aside>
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
                <small>{{ previewCurrentInterval(rating.value) }}</small>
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
  grid-template-columns: minmax(300px, 360px) minmax(0, 1fr);
  align-items: start;
  gap: 24px;
}

.review-deck-layer {
  display: contents;
}

.review-deck-panel {
  display: grid;
  min-width: 0;
  min-height: 0;
  max-height: min(680px, calc(100vh - 180px));
  align-content: start;
  gap: 9px;
  overflow-y: auto;
  padding: 14px 24px 14px 14px;
  position: sticky;
  scrollbar-gutter: stable;
  top: 20px;
}

.review-deck-heading {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}

.review-deck-heading h2 {
  margin: 0;
  color: var(--color-ink);
  font-size: 16px;
}

.review-deck-heading p {
  margin: 4px 0 0;
  color: var(--color-muted);
  font-size: 12px;
}

.review-deck-columns,
.review-deck-item {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 32px 54px 48px;
  align-items: center;
  gap: 4px;
}

.review-deck-columns {
  padding: 10px 8px 7px;
  border-bottom: 1px solid var(--color-border);
  color: var(--color-muted);
  font-size: 10px;
  font-weight: 650;
}

.review-deck-columns span:not(:first-child),
.review-deck-count {
  text-align: right;
}

.review-deck-item {
  width: 100%;
  min-width: 0;
  padding: 10px 8px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--color-ink);
  cursor: pointer;
  font: inherit;
  font-size: 12px;
  text-align: left;
}

.review-deck-item:hover,
.review-deck-expand:hover {
  background: var(--color-surface-soft);
}

.review-deck-item--selected,
.review-deck-item--selected:hover {
  background: var(--color-primary-soft);
  color: var(--color-primary-dark);
  font-weight: 700;
}

.review-deck-item:focus-visible,
.review-deck-expand:focus-visible {
  outline: 2px solid var(--color-primary);
  outline-offset: 1px;
}

.review-deck-name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.review-deck-item--topic {
  padding-left: 22px;
  color: var(--color-muted);
}

.review-deck-item--topic .review-deck-name::before {
  margin-right: 6px;
  color: var(--color-primary);
  content: "-";
}

.review-deck-count {
  color: var(--color-muted);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}

.review-deck-count--new {
  color: #438ce5;
}

.review-deck-count--learning {
  color: #e15b64;
}

.review-deck-count--review {
  color: #2e9b5b;
  font-weight: 650;
}

.review-deck-group {
  display: grid;
  gap: 4px;
}

.review-deck-group-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 30px;
  align-items: center;
  gap: 2px;
}

.review-deck-expand {
  display: grid;
  width: 30px;
  height: 34px;
  place-items: center;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--color-muted);
  cursor: pointer;
}

.review-deck-expand .material-symbols-rounded {
  font-size: 20px;
}

.review-mobile-filter-trigger {
  display: none;
}

.review-session-column {
  min-width: 0;
}

.review-topic-analysis {
  display: grid;
  gap: 5px;
  max-width: 860px;
  margin: 0 auto 16px;
  padding: 14px 18px;
  border: 1px solid var(--color-border);
  border-radius: 12px;
  background: #f7f9f8;
  color: var(--color-ink);
  font-size: 13px;
}

.review-topic-analysis strong {
  font-size: 14px;
}

.review-topic-analysis p {
  margin: 0;
  color: var(--color-muted);
}

.review-topic-analysis .review-topic-analysis-note {
  margin-top: 3px;
  font-size: 11px;
}

.review-topic-analysis--reinforcement {
  border-color: #efdfb9;
  background: #fff9e9;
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

  .review-deck-layer {
    display: none;
  }

  .review-deck-layer--open {
    position: fixed;
    z-index: 1000;
    inset: 0;
    display: grid;
    align-items: center;
    justify-items: center;
    padding: 16px;
    background: rgb(23 47 50 / 48%);
  }

  .review-deck-panel {
    position: static;
    width: min(100%, 460px);
    max-height: calc(100dvh - 32px);
    padding: 18px;
  }

  .review-mobile-filter-trigger {
    display: flex;
    width: 100%;
    min-height: 46px;
    align-items: center;
    gap: 10px;
    margin-bottom: 14px;
    padding: 9px 12px;
    border: 1px solid var(--color-border);
    border-radius: 10px;
    background: #fff;
    color: var(--color-ink);
    cursor: pointer;
    font: inherit;
    text-align: left;
  }

  .review-mobile-filter-trigger:focus-visible {
    outline: 2px solid var(--color-primary);
    outline-offset: 2px;
  }

  .review-mobile-filter-trigger > .material-symbols-rounded {
    color: var(--color-primary);
  }

  .review-mobile-filter-name {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .review-mobile-filter-count {
    flex: 0 0 auto;
    margin-left: auto;
    color: var(--color-muted);
    font-size: 12px;
  }

  .review-study-card {
    max-width: none;
    margin: 0;
  }
}

@media (prefers-reduced-motion: reduce) {
  .review-progress span {
    transition: none;
  }
}
</style>
