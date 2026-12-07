<script setup lang="ts">
import { computed, nextTick, ref } from "vue";
import { markdownToPlainText, renderMarkdown } from "../markdown";
import {
  createMaterial,
  serializeReviewDeck,
  updateTopicReviewSchedule,
} from "../content";
import { createReviewFlashcards } from "../review-scheduler";
import FlashcardCard from "./FlashcardCard.vue";
import MermaidPreview from "./MermaidPreview.vue";
import {
  askTopic,
  generateTopicFlashcards,
  generateTopicMindmap,
  generateTopicQuestions,
  indexTopicMaterials,
  searchTopicMaterials,
  type AiSource,
  type TokenUsage,
  type TopicIndexResponse,
} from "../ai";

const props = defineProps<{
  subjectId: string;
  topicId: string;
  topicName: string;
  disabled?: boolean;
}>();
const emit = defineEmits<{ materialsUpdated: [] }>();
const questionsHref = computed(
  () =>
    `${import.meta.env.BASE_URL}#/questions?topicId=${encodeURIComponent(props.topicId)}`,
);

type Mode = "chat" | "flashcards" | "mindmap" | "questions";

const isOpen = ref(false);
const menuOpen = ref(false);
const mode = ref<Mode>("chat");
const prompt = ref("");
const loading = ref(false);
const errorMessage = ref("");
const indexingMessage = ref("");
const estimatedTokenUsage = ref<{
  promptTokens: number;
  outputTokens: number;
  totalTokens: number;
} | null>(null);
const tokenUsage = ref<TokenUsage | null>(null);
const submittedPrompt = ref("");
const answer = ref("");
const copyStatus = ref<"idle" | "copied" | "error">("idle");
const copyFeedback = ref("");
const responseModel = ref("");
const cards = ref<{ question: string; answer: string }[]>([]);
const flashcardDuplicateCount = ref(0);
const hasFlashcardResult = ref(false);
const generatedQuestionCount = ref(0);
const generatedDuplicateCount = ref(0);
const hasGeneratedQuestionResult = ref(false);
const savingFlashcards = ref(false);
const flashcardsSaved = ref(false);
const flashcardSaveMessage = ref("");
const mermaidCode = ref("");
const mermaidTitle = ref("");
const panelContainer = ref<HTMLElement | null>(null);
const mermaidSaved = ref(false);
const mermaidSaveMessage = ref("");
const sources = ref<AiSource[]>([]);

function formatModelName(model: string): string {
  if (!model.toLowerCase().startsWith("gemini-")) return model;
  return `Gemini ${model
    .slice("gemini-".length)
    .split("-")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ")}`;
}

function handlePromptKeydown(event: KeyboardEvent): void {
  if (event.key !== "Enter" || event.shiftKey || event.isComposing) return;
  event.preventDefault();
  void submitPrompt();
}

async function copyAnswer(): Promise<void> {
  if (!answer.value) return;
  copyStatus.value = "idle";
  copyFeedback.value = "";
  try {
    const clipboard = navigator.clipboard;
    if (!clipboard) {
      throw new Error(
        "Seu navegador não permite copiar para a área de transferência.",
      );
    }
    const html = renderMarkdown(answer.value);
    const plainText = markdownToPlainText(answer.value);
    if (typeof ClipboardItem !== "undefined" && clipboard.write) {
      await clipboard.write([
        new ClipboardItem({
          "text/html": new Blob([html], { type: "text/html" }),
          "text/plain": new Blob([plainText], { type: "text/plain" }),
        }),
      ]);
      copyFeedback.value =
        "Resposta copiada com formatação para Word e Google Docs.";
    } else if (clipboard.writeText) {
      await clipboard.writeText(plainText);
      copyFeedback.value = "Resposta copiada como texto simples.";
    } else {
      throw new Error(
        "Seu navegador não permite copiar para a área de transferência.",
      );
    }
    copyStatus.value = "copied";
  } catch (error) {
    copyStatus.value = "error";
    errorMessage.value =
      error instanceof Error
        ? error.message
        : "Não foi possível copiar a resposta.";
  }
}

function isFlashcardGenerationRequest(value: string): boolean {
  const mentionsFlashcards = /\bflash[\s-]?cards?\b|\bcart(?:õ|o)es?\b/i.test(
    value,
  );
  if (!mentionsFlashcards) return false;

  const asksToCreate =
    /\b(?:crie|criar|cria|gere|gerar|gera|faça|fazer|faz|monte|montar|monta|elabore|elaborar|elabora|prepare|preparar|prepara|produza|produzir|produz)\b/i.test(
      value,
    );
  const startsWithCards =
    /^\s*(?:\d+\s+)?(?:flash[\s-]?cards?|cart(?:õ|o)es?)\b/i.test(value);
  return asksToCreate || startsWithCards;
}

async function scrollToLatestMessage(): Promise<void> {
  await nextTick();
  if (isOpen.value && typeof panelContainer.value?.scrollTo === "function") {
    panelContainer.value.scrollTo({
      top: panelContainer.value.scrollHeight,
      behavior: "smooth",
    });
  }
}

function formatIndexResult(
  result: TopicIndexResponse,
  sourceCount?: number,
): string {
  let message =
    sourceCount === undefined
      ? `${result.indexedChunks} trecho(s) indexado(s).`
      : sourceCount > 0
        ? `${sourceCount} fonte(s) encontrada(s); ${result.indexedChunks} trecho(s) indexado(s).`
        : `${result.indexedChunks} trecho(s) indexado(s) dos materiais do tópico.`;
  if (result.skippedMaterials > 0) {
    message += ` ${result.skippedMaterials} material(is) sem texto utilizável.`;
  }
  if (result.failedMaterials.length > 0) {
    const failures = result.failedMaterials
      .slice(0, 3)
      .map(({ title, source, reason }) => `${title} (${source}): ${reason}`)
      .join("; ");
    const remaining = result.failedMaterials.length - 3;
    message += ` Falha ao extrair ${result.failedMaterials.length} material(is): ${failures}`;
    if (remaining > 0) message += `; e mais ${remaining}.`;
    else message += ".";
  }
  return message;
}

async function searchAndIndex(): Promise<void> {
  menuOpen.value = false;
  loading.value = true;
  errorMessage.value = "";
  indexingMessage.value = "";
  try {
    const searchResult = await searchTopicMaterials(
      props.topicId,
      props.topicName,
    );
    emit("materialsUpdated");
    indexingMessage.value =
      searchResult.sources.length > 0
        ? `${searchResult.sources.length} fonte(s) encontrada(s); iniciando a indexação.`
        : "Indexando os materiais já associados ao tópico.";
    const indexResult = await indexTopicMaterials(props.topicId);
    indexingMessage.value = formatIndexResult(
      indexResult,
      searchResult.sources.length,
    );
  } catch (error) {
    errorMessage.value =
      error instanceof Error
        ? error.message
        : "Não foi possível buscar e indexar os materiais.";
  } finally {
    loading.value = false;
    await scrollToLatestMessage();
  }
}

async function indexExistingMaterials(): Promise<void> {
  menuOpen.value = false;
  loading.value = true;
  errorMessage.value = "";
  indexingMessage.value = "";
  try {
    const result = await indexTopicMaterials(props.topicId);
    indexingMessage.value = formatIndexResult(result);
  } catch (error) {
    errorMessage.value =
      error instanceof Error
        ? error.message
        : "Não foi possível indexar os materiais.";
  } finally {
    loading.value = false;
    await scrollToLatestMessage();
  }
}

async function submitPrompt(): Promise<void> {
  const value = prompt.value.trim();
  if (!value) {
    errorMessage.value =
      mode.value === "chat"
        ? "Escreva uma pergunta para o tópico."
        : mode.value === "questions"
          ? "Informe o foco das questões."
          : "Informe o foco do material de estudo.";
    return;
  }

  loading.value = true;
  errorMessage.value = "";
  indexingMessage.value = "";
  estimatedTokenUsage.value = null;
  tokenUsage.value = null;
  responseModel.value = "";
  submittedPrompt.value = value;
  answer.value = "";
  copyStatus.value = "idle";
  copyFeedback.value = "";
  cards.value = [];
  flashcardDuplicateCount.value = 0;
  hasFlashcardResult.value = false;
  generatedQuestionCount.value = 0;
  generatedDuplicateCount.value = 0;
  hasGeneratedQuestionResult.value = false;
  mermaidCode.value = "";
  mermaidTitle.value = "";
  mermaidSaved.value = false;
  mermaidSaveMessage.value = "";
  flashcardsSaved.value = false;
  flashcardSaveMessage.value = "";
  sources.value = [];
  try {
    if (mode.value === "chat") {
      if (isFlashcardGenerationRequest(value)) {
        indexingMessage.value = "Indexando os materiais anexados do tópico.";
        const indexResult = await indexTopicMaterials(props.topicId);
        indexingMessage.value = formatIndexResult(indexResult);
        const result = await generateTopicFlashcards(
          props.topicId,
          value,
          (progress) => {
            estimatedTokenUsage.value = {
              promptTokens: progress.estimatedPromptTokens,
              outputTokens: progress.estimatedOutputTokens,
              totalTokens: progress.estimatedTotalTokens,
            };
          },
        );
        cards.value = result.cards;
        flashcardDuplicateCount.value = result.duplicatesSkipped ?? 0;
        hasFlashcardResult.value = true;
        responseModel.value = result.model ?? "";
        sources.value = result.sources;
        tokenUsage.value = result.usage;
      } else {
        const result = await askTopic(props.topicId, value);
        answer.value = result.answer;
        responseModel.value = result.model ?? "";
        sources.value = result.sources;
      }
    } else if (mode.value === "flashcards") {
      const result = await generateTopicFlashcards(
        props.topicId,
        value,
        (progress) => {
          estimatedTokenUsage.value = {
            promptTokens: progress.estimatedPromptTokens,
            outputTokens: progress.estimatedOutputTokens,
            totalTokens: progress.estimatedTotalTokens,
          };
        },
      );
      cards.value = result.cards;
      flashcardDuplicateCount.value = result.duplicatesSkipped ?? 0;
      hasFlashcardResult.value = true;
      responseModel.value = result.model ?? "";
      sources.value = result.sources;
      tokenUsage.value = result.usage;
    } else if (mode.value === "questions") {
      const result = await generateTopicQuestions(
        props.topicId,
        value,
        (progress) => {
          estimatedTokenUsage.value = {
            promptTokens: progress.estimatedPromptTokens,
            outputTokens: progress.estimatedOutputTokens,
            totalTokens: progress.estimatedTotalTokens,
          };
        },
      );
      generatedQuestionCount.value = result.questions.length;
      generatedDuplicateCount.value = result.duplicatesSkipped ?? 0;
      hasGeneratedQuestionResult.value = true;
      responseModel.value = result.model ?? "";
      sources.value = result.sources;
      tokenUsage.value = result.usage;
    } else {
      const result = await generateTopicMindmap(
        props.topicId,
        value,
        (progress) => {
          estimatedTokenUsage.value = {
            promptTokens: progress.estimatedPromptTokens,
            outputTokens: progress.estimatedOutputTokens,
            totalTokens: progress.estimatedTotalTokens,
          };
        },
      );
      mermaidCode.value = result.mermaidCode;
      responseModel.value = result.model ?? "";
      mermaidTitle.value = `Mapa mental: ${value}`.slice(0, 200);
      sources.value = result.sources;
      tokenUsage.value = result.usage;
    }
    prompt.value = "";
  } catch (error) {
    errorMessage.value =
      error instanceof Error
        ? error.message
        : "Não foi possível gerar uma resposta.";
  } finally {
    loading.value = false;
    await scrollToLatestMessage();
  }
}

function selectMode(selectedMode: Mode): void {
  if (mode.value === selectedMode) return;
  mode.value = selectedMode;
  submittedPrompt.value = "";
  answer.value = "";
  copyStatus.value = "idle";
  copyFeedback.value = "";
  responseModel.value = "";
  cards.value = [];
  flashcardDuplicateCount.value = 0;
  hasFlashcardResult.value = false;
  generatedQuestionCount.value = 0;
  generatedDuplicateCount.value = 0;
  hasGeneratedQuestionResult.value = false;
  mermaidCode.value = "";
  mermaidTitle.value = "";
  mermaidSaved.value = false;
  mermaidSaveMessage.value = "";
  flashcardsSaved.value = false;
  flashcardSaveMessage.value = "";
  sources.value = [];
  estimatedTokenUsage.value = null;
  tokenUsage.value = null;
  errorMessage.value = "";
}

async function saveGeneratedFlashcards(): Promise<void> {
  if (!cards.value.length || flashcardsSaved.value) return;
  savingFlashcards.value = true;
  errorMessage.value = "";
  flashcardSaveMessage.value = "";
  try {
    const reviewCards = createReviewFlashcards(cards.value);
    await createMaterial(props.subjectId, {
      topicId: props.topicId,
      title: `Revisão espaçada: ${props.topicName}`.slice(0, 200),
      type: "document",
      url: "",
      text: serializeReviewDeck(reviewCards),
      professor: "",
      thumbnailUrl: "",
    });
    flashcardsSaved.value = true;
    emit("materialsUpdated");
    try {
      await updateTopicReviewSchedule(
        props.topicId,
        reviewCards[0]?.dueAt ?? new Date().toISOString(),
      );
      flashcardSaveMessage.value =
        "Baralho salvo no conteúdo, associado ao tópico e incluído na revisão.";
    } catch (error) {
      flashcardSaveMessage.value =
        "Baralho salvo no conteúdo e na revisão, mas o status do tópico não foi atualizado.";
      errorMessage.value =
        error instanceof Error
          ? error.message
          : "Não foi possível atualizar o status de revisão do tópico.";
    }
  } catch (error) {
    errorMessage.value =
      error instanceof Error
        ? error.message
        : "Não foi possível salvar o baralho de revisão.";
  } finally {
    savingFlashcards.value = false;
    await scrollToLatestMessage();
  }
}

async function saveGeneratedMindmap(): Promise<void> {
  if (!mermaidCode.value || mermaidSaved.value) return;
  loading.value = true;
  errorMessage.value = "";
  try {
    await createMaterial(props.subjectId, {
      topicId: props.topicId,
      title: mermaidTitle.value,
      type: "document",
      url: "",
      text: mermaidCode.value,
      professor: "",
      thumbnailUrl: "",
    });
    mermaidSaved.value = true;
    mermaidSaveMessage.value = "Mapa mental salvo nos materiais do tópico.";
    emit("materialsUpdated");
  } catch (error) {
    errorMessage.value =
      error instanceof Error
        ? error.message
        : "Não foi possível salvar o mapa mental.";
  } finally {
    loading.value = false;
    await scrollToLatestMessage();
  }
}
</script>

<template>
  <div class="topic-ai-widget">
    <section
      v-show="isOpen"
      id="topic-ai-panel"
      class="topic-ai-panel"
      aria-labelledby="topic-ai-heading"
      @keydown.esc="menuOpen = false"
      @click="menuOpen = false"
    >
      <header class="topic-ai-header">
        <div class="topic-ai-menu">
          <button
            class="topic-ai-menu-button"
            type="button"
            aria-label="Opções de indexação"
            aria-haspopup="true"
            :aria-expanded="menuOpen"
            aria-controls="topic-ai-index-menu"
            :disabled="disabled || loading"
            @click.stop="menuOpen = !menuOpen"
          >
            <span class="material-symbols-rounded" aria-hidden="true">
              more_vert
            </span>
          </button>
          <div
            v-if="menuOpen"
            id="topic-ai-index-menu"
            class="topic-ai-menu-list"
            role="menu"
            aria-label="Indexação de materiais"
            @click.stop
          >
            <button
              type="button"
              role="menuitem"
              :disabled="disabled || loading"
              @click="searchAndIndex"
            >
              <span class="material-symbols-rounded" aria-hidden="true">
                download
              </span>
              <span>Buscar, baixar e indexar materiais</span>
            </button>
            <button
              type="button"
              role="menuitem"
              :disabled="disabled || loading"
              @click="indexExistingMaterials"
            >
              <span class="material-symbols-rounded" aria-hidden="true">
                refresh
              </span>
              <span>Reindexar materiais existentes</span>
            </button>
          </div>
        </div>
        <div class="topic-ai-header-title">
          <h3 id="topic-ai-heading">Assistente de estudos</h3>
          <p>{{ topicName }}</p>
        </div>
        <button
          class="topic-ai-close"
          type="button"
          aria-label="Fechar chat"
          @click="
            isOpen = false;
            menuOpen = false;
          "
        >
          <span class="material-symbols-rounded" aria-hidden="true">close</span>
        </button>
      </header>

      <div ref="panelContainer" class="topic-ai-messages" aria-live="polite">
        <p
          v-if="!submittedPrompt && !indexingMessage && !errorMessage"
          class="topic-ai-welcome"
        >
          Olá! Pergunte sobre
          <strong>{{ topicName }}</strong>
          ou escolha uma ferramenta abaixo.
        </p>

        <p v-if="indexingMessage" class="topic-ai-status" role="status">
          {{ indexingMessage }}
        </p>
        <p v-if="errorMessage" class="topic-ai-error" role="alert">
          {{ errorMessage }}
        </p>

        <p v-if="submittedPrompt" class="topic-ai-user-message">
          {{ submittedPrompt }}
        </p>

        <div v-if="loading" class="topic-ai-thinking" role="status">
          <svg
            class="topic-ai-neural-loader"
            viewBox="0 0 56 56"
            aria-hidden="true"
          >
            <path
              d="M28 8v12M28 20 15 31m13-11 13 11M15 31l-4 12m4-12 13 8m13-8 4 12m-4-12-13 8m-1-8v20"
            />
            <circle cx="28" cy="8" r="3" />
            <circle cx="15" cy="31" r="3" />
            <circle cx="41" cy="31" r="3" />
            <circle cx="28" cy="20" r="4" />
            <circle cx="11" cy="43" r="3" />
            <circle cx="45" cy="43" r="3" />
            <circle cx="28" cy="39" r="3" />
            <circle cx="28" cy="51" r="3" />
          </svg>
          <span>
            <strong>A IA está trabalhando</strong>
            <small>Processando seu pedido...</small>
            <small v-if="estimatedTokenUsage">
              Tokens estimados: ~{{ estimatedTokenUsage.promptTokens }} no
              prompt + ~{{ estimatedTokenUsage.outputTokens }} na resposta = ~{{
                estimatedTokenUsage.totalTokens
              }}
              no total.
            </small>
          </span>
        </div>

        <p v-if="tokenUsage" class="topic-ai-status" role="status">
          Tokens exatos: {{ tokenUsage.promptTokens }} no prompt +
          {{ tokenUsage.outputTokens }} na resposta =
          {{ tokenUsage.totalTokens }} no total.
        </p>

        <article v-if="answer" class="topic-ai-answer">
          <div class="topic-ai-answer-toolbar">
            <small v-if="responseModel" class="topic-ai-model">
              Modelo: {{ formatModelName(responseModel) }}
            </small>
            <button
              class="topic-ai-copy"
              type="button"
              :aria-label="
                copyStatus === 'copied' ? 'Resposta copiada' : 'Copiar resposta'
              "
              :title="
                copyStatus === 'copied' ? 'Resposta copiada' : 'Copiar resposta'
              "
              @click="copyAnswer"
            >
              <span class="material-symbols-rounded" aria-hidden="true">
                {{ copyStatus === "copied" ? "check" : "content_copy" }}
              </span>
            </button>
          </div>
          <!-- eslint-disable vue/no-v-html -- renderMarkdown sanitizes the HTML -->
          <div
            class="topic-ai-answer-markdown"
            v-html="renderMarkdown(answer)"
          />
          <!-- eslint-enable vue/no-v-html -->
          <p v-if="copyFeedback" class="topic-ai-copy-feedback" role="status">
            {{ copyFeedback }}
          </p>
        </article>

        <div v-if="hasFlashcardResult" class="topic-ai-cards">
          <h4>Flashcards</h4>
          <p v-if="!cards.length" class="topic-ai-status" role="status">
            Todos os flashcards gerados já existiam neste tópico; nenhum
            repetido foi adicionado.
          </p>
          <p v-else-if="flashcardDuplicateCount" class="topic-ai-status">
            {{ flashcardDuplicateCount }} flashcard(s) repetido(s) ignorado(s).
          </p>
          <FlashcardCard
            v-for="(card, index) in cards"
            :key="`${index}-${card.question}`"
            :question="card.question"
            :answer="card.answer"
          />
          <p v-if="flashcardSaveMessage" class="topic-ai-status" role="status">
            {{ flashcardSaveMessage }}
          </p>
          <button
            v-if="cards.length && !flashcardsSaved"
            class="secondary-button"
            type="button"
            :disabled="disabled || loading || savingFlashcards"
            @click="saveGeneratedFlashcards"
          >
            {{
              savingFlashcards
                ? "Salvando baralho..."
                : "Salvar na revisão e anexar ao tópico"
            }}
          </button>
          <small v-if="responseModel" class="topic-ai-model">
            Modelo: {{ formatModelName(responseModel) }}
          </small>
        </div>

        <div v-if="mermaidCode" class="topic-ai-mindmap">
          <h4>{{ mermaidTitle }}</h4>
          <p v-if="mermaidSaveMessage" class="topic-ai-status" role="status">
            {{ mermaidSaveMessage }}
          </p>
          <MermaidPreview
            :code="mermaidCode"
            :title="mermaidTitle"
            class="topic-ai-mermaid"
          />
          <button
            v-if="!mermaidSaved"
            class="secondary-button"
            type="button"
            :disabled="disabled || loading"
            @click="saveGeneratedMindmap"
          >
            {{ loading ? "Salvando..." : "Salvar mapa mental" }}
          </button>
          <small v-if="responseModel" class="topic-ai-model">
            Modelo: {{ formatModelName(responseModel) }}
          </small>
        </div>

        <div v-if="hasGeneratedQuestionResult" class="topic-ai-questions">
          <h4>Questões geradas</h4>
          <p v-if="generatedQuestionCount">
            {{ generatedQuestionCount }}
            {{
              generatedQuestionCount === 1
                ? "questão nova adicionada"
                : "questões novas adicionadas"
            }}
            ao banco para este tópico<span v-if="generatedDuplicateCount">
              e {{ generatedDuplicateCount }}
              {{
                generatedDuplicateCount === 1
                  ? "repetida ignorada"
                  : "repetidas ignoradas"
              }}</span
            >.
          </p>
          <p v-else>
            As questões geradas já existiam neste tópico; nenhuma duplicada foi
            adicionada.
          </p>
          <a
            v-if="generatedQuestionCount"
            class="secondary-button"
            :href="questionsHref"
          >
            Abrir no banco de questões
          </a>
          <small v-if="responseModel" class="topic-ai-model">
            Modelo: {{ formatModelName(responseModel) }}
          </small>
        </div>

        <div v-if="sources.length" class="topic-ai-sources">
          <h4>Fontes</h4>
          <ul>
            <li
              v-for="(source, index) in sources"
              :key="`${source.url || source.title}-${index}`"
            >
              <a
                v-if="source.url"
                :href="source.url"
                target="_blank"
                rel="noopener noreferrer"
              >
                {{ source.title }}
              </a>
              <span v-else>Material anexado: {{ source.title }}</span>
            </li>
          </ul>
        </div>
      </div>

      <div class="topic-ai-composer">
        <div
          class="topic-ai-tabs"
          role="group"
          aria-label="Ferramenta de estudo"
        >
          <button
            v-for="option in [
              { value: 'chat', label: 'Chat' },
              { value: 'flashcards', label: 'Flashcards' },
              { value: 'mindmap', label: 'Mapa mental' },
              { value: 'questions', label: 'Questões' },
            ]"
            :key="option.value"
            class="topic-ai-tab"
            :class="{ 'topic-ai-tab--active': mode === option.value }"
            type="button"
            :aria-pressed="mode === option.value"
            :disabled="loading"
            @click="selectMode(option.value as Mode)"
          >
            {{ option.label }}
          </button>
        </div>

        <form class="topic-ai-form" @submit.prevent="submitPrompt">
          <label class="visually-hidden" for="topic-ai-prompt">
            {{
              mode === "chat"
                ? "Pergunta sobre o tópico"
                : "Foco do material de estudo"
            }}
          </label>
          <textarea
            id="topic-ai-prompt"
            v-model="prompt"
            rows="2"
            :maxlength="mode === 'chat' ? 4000 : 1000"
            :placeholder="
              mode === 'chat'
                ? 'Pergunte sobre este tópico...'
                : mode === 'questions'
                  ? 'Ex.: gere questões sobre os conceitos principais'
                  : 'Ex.: conceitos principais e diferenças entre eles'
            "
            :disabled="disabled || loading"
            @keydown="handlePromptKeydown"
          />
          <button
            class="topic-ai-send"
            type="submit"
            :aria-label="
              mode === 'chat'
                ? 'Enviar pergunta'
                : mode === 'flashcards'
                  ? 'Gerar flashcards'
                  : mode === 'mindmap'
                    ? 'Gerar mapa mental'
                    : 'Gerar questões'
            "
            :disabled="disabled || loading"
          >
            <span class="material-symbols-rounded" aria-hidden="true">
              {{ loading ? "progress_activity" : "arrow_upward" }}
            </span>
          </button>
        </form>
        <p class="topic-ai-context">Contexto: {{ topicName }}</p>
      </div>
    </section>

    <button
      class="topic-ai-launcher"
      type="button"
      :aria-expanded="isOpen"
      aria-controls="topic-ai-panel"
      :aria-label="
        isOpen ? 'Ocultar assistente de estudos' : 'Abrir assistente de estudos'
      "
      @click="
        isOpen = !isOpen;
        menuOpen = false;
      "
    >
      <span class="material-symbols-rounded" aria-hidden="true">
        chat_bubble
      </span>
      <span v-if="loading" class="topic-ai-launcher-pulse" aria-hidden="true" />
    </button>
  </div>
</template>

<style scoped>
.topic-ai-widget {
  position: fixed;
  z-index: 1200;
  right: 20px;
  bottom: 20px;
  display: grid;
  justify-items: end;
  gap: 10px;
}

.topic-ai-launcher {
  position: relative;
  display: grid;
  width: 54px;
  height: 54px;
  place-items: center;
  border: 0;
  border-radius: 14px;
  background: var(--color-primary);
  box-shadow: 0 8px 26px rgb(23 47 50 / 22%);
  color: #fff;
  cursor: pointer;
}

.topic-ai-launcher .material-symbols-rounded {
  font-size: 25px;
}

.topic-ai-launcher:hover {
  background: var(--color-primary-dark);
}

.topic-ai-launcher:focus-visible,
.topic-ai-close:focus-visible {
  outline: 3px solid rgb(18 107 104 / 35%);
  outline-offset: 3px;
}

.topic-ai-launcher-pulse {
  position: absolute;
  top: 8px;
  right: 8px;
  width: 8px;
  height: 8px;
  border: 1px solid #fff;
  border-radius: 50%;
  background: #9af4c5;
  animation: topic-ai-pulse 1s ease-in-out infinite alternate;
}

.topic-ai-panel {
  display: flex;
  width: min(390px, calc(100vw - 32px));
  height: min(620px, calc(100dvh - 110px));
  min-height: 260px;
  flex-direction: column;
  overflow: hidden;
  border: 1px solid var(--color-border);
  border-radius: 12px;
  background: #fff;
  box-shadow: 0 18px 56px rgb(23 47 50 / 24%);
}

.topic-ai-header {
  position: relative;
  display: flex;
  min-height: 58px;
  flex: 0 0 auto;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 7px 10px;
  border-bottom: 1px solid var(--color-border);
}

.topic-ai-header::before {
  position: absolute;
  top: 0;
  right: 0;
  left: 0;
  height: 3px;
  background: linear-gradient(90deg, #8d5be8, var(--color-primary), #61d7c2);
  content: "";
}

.topic-ai-header-title {
  min-width: 0;
  flex: 1;
  text-align: center;
}

.topic-ai-header-title h3 {
  overflow: hidden;
  margin: 0;
  color: var(--color-ink);
  font-size: 13px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.topic-ai-header-title p {
  overflow: hidden;
  margin: 2px 0 0;
  color: var(--color-muted);
  font-size: 10px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.topic-ai-menu {
  position: relative;
  flex: 0 0 auto;
}

.topic-ai-menu-button,
.topic-ai-close {
  display: grid;
  width: 36px;
  height: 36px;
  place-items: center;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--color-ink);
  cursor: pointer;
}

.topic-ai-menu-button:hover,
.topic-ai-close:hover {
  background: var(--color-surface-soft);
}

.topic-ai-menu-button .material-symbols-rounded,
.topic-ai-close .material-symbols-rounded {
  font-size: 21px;
}

.topic-ai-menu-button:disabled {
  cursor: not-allowed;
  opacity: 0.55;
}

.topic-ai-menu-list {
  position: absolute;
  z-index: 5;
  top: calc(100% + 6px);
  left: 0;
  display: grid;
  width: 245px;
  gap: 2px;
  padding: 5px;
  border: 1px solid var(--color-border);
  border-radius: 10px;
  background: #fff;
  box-shadow: 0 10px 28px rgb(23 47 50 / 18%);
}

.topic-ai-menu-list button {
  display: flex;
  min-height: 40px;
  align-items: center;
  gap: 9px;
  padding: 7px 9px;
  border: 0;
  border-radius: 7px;
  background: transparent;
  color: var(--color-ink);
  cursor: pointer;
  font: inherit;
  font-size: 12px;
  text-align: left;
}

.topic-ai-menu-list button:hover:not(:disabled) {
  background: var(--color-surface-soft);
}

.topic-ai-menu-list button:disabled {
  cursor: not-allowed;
  opacity: 0.55;
}

.topic-ai-menu-list .material-symbols-rounded {
  color: var(--color-primary-dark);
  font-size: 19px;
}

.topic-ai-messages {
  display: flex;
  min-height: 0;
  flex: 1;
  flex-direction: column;
  gap: 12px;
  overflow-y: auto;
  padding: 14px;
  overscroll-behavior: contain;
  scrollbar-gutter: stable;
}

.topic-ai-welcome {
  align-self: flex-start;
  max-width: 90%;
  margin: auto 0;
  padding: 12px 14px;
  border-radius: 4px 14px 14px;
  background: #f2f4f7;
  color: var(--color-ink);
  font-size: 13px;
  line-height: 1.55;
}

.topic-ai-user-message {
  align-self: flex-end;
  max-width: 88%;
  margin: 8px 0 0;
  padding: 10px 13px;
  border-radius: 14px 4px 14px 14px;
  background: var(--color-primary);
  color: #fff;
  font-size: 13px;
  line-height: 1.5;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.topic-ai-thinking {
  display: flex;
  align-self: flex-start;
  align-items: center;
  gap: 10px;
  max-width: 90%;
  padding: 9px 12px;
  border: 1px solid #c9e8d8;
  border-radius: 4px 14px 14px;
  background: #eff9f3;
  color: var(--color-primary-dark);
}

.topic-ai-thinking > span {
  display: grid;
  gap: 3px;
}

.topic-ai-thinking strong {
  font-size: 12px;
}

.topic-ai-thinking small {
  color: var(--color-muted);
  font-size: 11px;
}

.topic-ai-close {
  flex: 0 0 auto;
  align-self: center;
}

.topic-ai-neural-loader {
  width: 42px;
  height: 42px;
  flex: 0 0 auto;
  overflow: visible;
  fill: var(--color-primary);
  stroke: var(--color-primary);
  stroke-linecap: round;
  stroke-width: 1.8;
}

.topic-ai-neural-loader path {
  fill: none;
  stroke-dasharray: 4 5;
  animation: topic-ai-signal 1.2s linear infinite;
}

.topic-ai-neural-loader circle {
  transform-box: fill-box;
  transform-origin: center;
  animation: topic-ai-neuron 1s ease-in-out infinite alternate;
}

.topic-ai-neural-loader circle:nth-of-type(2n) {
  animation-delay: 180ms;
}

.topic-ai-neural-loader circle:nth-of-type(3n) {
  animation-delay: 360ms;
}

@keyframes topic-ai-signal {
  to {
    stroke-dashoffset: -18;
  }
}

@keyframes topic-ai-neuron {
  to {
    opacity: 0.45;
    transform: scale(0.7);
  }
}

@keyframes topic-ai-pulse {
  to {
    opacity: 0.4;
    transform: scale(0.75);
  }
}

.topic-ai-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}

.topic-ai-tab {
  min-height: 30px;
  padding: 5px 10px;
  border: 1px solid var(--color-border);
  border-radius: 999px;
  background: #fff;
  color: var(--color-muted);
  cursor: pointer;
  font: inherit;
  font-size: 11px;
  font-weight: 650;
}

.topic-ai-tab:disabled {
  cursor: not-allowed;
  opacity: 0.6;
}

.topic-ai-tab--active {
  border-color: var(--color-primary);
  background: var(--color-primary-soft);
  color: var(--color-primary-dark);
}

.topic-ai-form {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 34px;
  align-items: center;
  gap: 4px;
  padding: 4px;
  border: 1px solid var(--color-border);
  border-radius: 10px;
  background: #f8fafb;
}

.topic-ai-form textarea {
  box-sizing: border-box;
  width: 100%;
  min-height: 42px;
  max-height: 120px;
  padding: 8px;
  border: 0;
  background: transparent;
  color: var(--color-ink);
  font: inherit;
  font-size: 12px;
  resize: vertical;
}

.topic-ai-form textarea::-webkit-resizer {
  background: linear-gradient(
    135deg,
    transparent 45%,
    #cbd4d8 47% 51%,
    transparent 53% 67%,
    #cbd4d8 69% 73%,
    transparent 75%
  );
}

.topic-ai-form textarea:focus {
  outline: none;
}

.topic-ai-send {
  display: grid;
  width: 34px;
  height: 34px;
  place-items: center;
  border: 0;
  border-radius: 50%;
  background: var(--color-primary);
  color: #fff;
  cursor: pointer;
}

.topic-ai-send:disabled {
  cursor: not-allowed;
  opacity: 0.6;
}

.topic-ai-send .material-symbols-rounded {
  font-size: 19px;
}

.topic-ai-composer {
  display: grid;
  flex: 0 0 auto;
  gap: 8px;
  padding: 10px 12px;
  border-top: 1px solid var(--color-border);
  background: #fff;
}

.topic-ai-context {
  margin: 0;
  color: var(--color-muted);
  font-size: 10px;
  text-align: center;
}

.topic-ai-answer,
.topic-ai-cards,
.topic-ai-mindmap,
.topic-ai-questions,
.topic-ai-sources {
  display: grid;
  gap: 9px;
}

.topic-ai-answer {
  align-self: flex-start;
  max-width: 96%;
  padding: 11px 13px;
  border: 1px solid #e8ebee;
  border-radius: 4px 14px 14px;
  background: #f5f6f8;
  color: var(--color-ink);
  font-size: 13px;
}

.topic-ai-answer-toolbar {
  display: flex;
  min-height: 24px;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.topic-ai-copy {
  display: inline-grid;
  width: 28px;
  height: 28px;
  flex: 0 0 auto;
  place-items: center;
  border: 1px solid var(--color-border);
  border-radius: 7px;
  background: #fff;
  color: var(--color-primary-dark);
  cursor: pointer;
}

.topic-ai-copy:hover {
  border-color: var(--color-primary);
  background: var(--color-primary-soft);
}

.topic-ai-copy:focus-visible {
  outline: 3px solid rgb(18 107 104 / 20%);
  outline-offset: 2px;
}

.topic-ai-copy .material-symbols-rounded {
  font-size: 16px;
}

.topic-ai-answer-markdown {
  overflow-wrap: anywhere;
  line-height: 1.65;
}

.topic-ai-answer-markdown :deep(:first-child) {
  margin-top: 0;
}

.topic-ai-answer-markdown :deep(:last-child) {
  margin-bottom: 0;
}

.topic-ai-answer-markdown :deep(p) {
  margin: 0 0 9px;
  line-height: 1.65;
}

.topic-ai-answer-markdown :deep(h1),
.topic-ai-answer-markdown :deep(h2),
.topic-ai-answer-markdown :deep(h3),
.topic-ai-answer-markdown :deep(h4),
.topic-ai-answer-markdown :deep(h5),
.topic-ai-answer-markdown :deep(h6) {
  margin: 12px 0 6px;
  color: var(--color-ink);
  line-height: 1.35;
}

.topic-ai-answer-markdown :deep(h1),
.topic-ai-answer-markdown :deep(h2) {
  font-size: 16px;
}

.topic-ai-answer-markdown :deep(h3),
.topic-ai-answer-markdown :deep(h4),
.topic-ai-answer-markdown :deep(h5),
.topic-ai-answer-markdown :deep(h6) {
  font-size: 14px;
}

.topic-ai-answer-markdown :deep(ul),
.topic-ai-answer-markdown :deep(ol) {
  margin: 5px 0 10px;
  padding-left: 22px;
}

.topic-ai-answer-markdown :deep(li + li) {
  margin-top: 4px;
}

.topic-ai-answer-markdown :deep(blockquote) {
  margin: 8px 0;
  padding-left: 10px;
  border-left: 3px solid var(--color-border);
  color: var(--color-muted);
}

.topic-ai-answer-markdown :deep(pre) {
  overflow-x: auto;
  margin: 8px 0;
  padding: 9px;
  border-radius: 7px;
  background: #e9eeee;
}

.topic-ai-answer-markdown :deep(code) {
  padding: 1px 4px;
  border-radius: 4px;
  background: #e9eeee;
  font-family: Consolas, "Courier New", monospace;
  font-size: 0.92em;
}

.topic-ai-answer-markdown :deep(pre code) {
  padding: 0;
  background: transparent;
}

.topic-ai-answer-markdown :deep(a) {
  color: var(--color-primary-dark);
  text-decoration: underline;
  text-underline-offset: 2px;
}

.topic-ai-copy-feedback {
  margin: 0;
  color: var(--color-primary-dark);
  font-size: 11px;
}

.topic-ai-model {
  justify-self: end;
  color: var(--color-muted);
  font-size: 10px;
  font-style: italic;
}

.topic-ai-cards {
  grid-template-columns: minmax(0, 1fr);
}

.topic-ai-questions {
  padding: 11px;
  border: 1px solid var(--color-border);
  border-radius: 10px;
  background: #f5f8ff;
}

.topic-ai-questions p {
  margin: 0;
  color: var(--color-muted);
  font-size: 12px;
  line-height: 1.5;
}

.topic-ai-cards h4,
.topic-ai-mindmap h4,
.topic-ai-questions h4,
.topic-ai-sources h4 {
  margin: 0;
  color: var(--color-ink);
  font-size: 12px;
}

.topic-ai-mermaid {
  max-width: 100%;
  overflow: auto;
  padding: 12px;
  border: 1px solid var(--color-border);
  border-radius: 9px;
  background: #fff;
}

.topic-ai-mermaid :deep(svg) {
  max-width: 100%;
  height: auto;
}

.topic-ai-sources ul {
  display: grid;
  gap: 5px;
  margin: 0;
  padding-left: 18px;
  font-size: 12px;
}

.topic-ai-sources a {
  color: var(--color-primary-dark);
  overflow-wrap: anywhere;
}

.topic-ai-status,
.topic-ai-error {
  align-self: flex-start;
  max-width: 95%;
  margin: 0;
  padding: 9px 11px;
  border-radius: 9px;
  font-size: 11px;
  line-height: 1.5;
}

.topic-ai-status {
  border: 1px solid #c9e8d8;
  background: #eff9f3;
  color: var(--color-primary-dark);
}

.topic-ai-error {
  border: 1px solid #efcfcb;
  background: #fff3f1;
  color: var(--color-danger);
}

@media (max-width: 640px) {
  .topic-ai-widget {
    right: 12px;
    bottom: 12px;
  }

  .topic-ai-panel {
    width: min(390px, calc(100vw - 32px));
    height: min(620px, calc(100dvh - 96px));
    min-height: min(200px, calc(100dvh - 96px));
  }
}

@media (prefers-reduced-motion: reduce) {
  .topic-ai-launcher-pulse,
  .topic-ai-neural-loader path,
  .topic-ai-neural-loader circle {
    animation: none;
  }
}
</style>
