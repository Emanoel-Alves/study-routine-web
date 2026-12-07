import { requestApi, requestApiStream } from "./auth";
import type { StudyQuestion } from "./questions";

export interface AiSource {
  id?: string;
  title: string;
  url: string;
}

export interface TopicMaterialSearchResponse {
  sources: AiSource[];
}

export interface TopicIndexResponse {
  indexedChunks: number;
  skippedMaterials: number;
  failedMaterials: { title: string; source: string; reason: string }[];
}

export interface TopicChatResponse {
  answer: string;
  model?: string;
  sources: AiSource[];
}

export interface TopicFlashcardsResponse {
  cards: { question: string; answer: string }[];
  duplicatesSkipped?: number;
  model?: string;
  sources: AiSource[];
  usage: TokenUsage;
}

export interface TopicMindmapResponse {
  mermaidCode: string;
  model?: string;
  sources: AiSource[];
  usage: TokenUsage;
}

export interface TopicQuestionsResponse {
  questions: StudyQuestion[];
  duplicatesSkipped?: number;
  model?: string;
  sources: AiSource[];
  usage: TokenUsage;
}

export interface TokenUsage {
  promptTokens: number;
  outputTokens: number;
  totalTokens: number;
}

export interface GenerationProgress {
  estimatedPromptTokens: number;
  estimatedOutputTokens: number;
  estimatedTotalTokens: number;
}

export function searchTopicMaterials(
  topicId: string,
  query: string,
): Promise<TopicMaterialSearchResponse> {
  return requestApi(`/api/topics/${encodeURIComponent(topicId)}/ai/search`, {
    method: "POST",
    body: JSON.stringify({ query }),
  });
}

export function indexTopicMaterials(
  topicId: string,
): Promise<TopicIndexResponse> {
  return requestApi(`/api/topics/${encodeURIComponent(topicId)}/ai/index`, {
    method: "POST",
  });
}

export function askTopic(
  topicId: string,
  question: string,
): Promise<TopicChatResponse> {
  return requestApi(`/api/topics/${encodeURIComponent(topicId)}/ai/chat`, {
    method: "POST",
    body: JSON.stringify({ question }),
  });
}

export function generateTopicFlashcards(
  topicId: string,
  prompt: string,
  onProgress?: (progress: GenerationProgress) => void,
): Promise<TopicFlashcardsResponse> {
  return generateTopicStudyMaterial(
    topicId,
    prompt,
    "flashcards",
    isFlashcardsResponse,
    onProgress,
  );
}

export function generateTopicMindmap(
  topicId: string,
  prompt: string,
  onProgress?: (progress: GenerationProgress) => void,
): Promise<TopicMindmapResponse> {
  return generateTopicStudyMaterial(
    topicId,
    prompt,
    "mindmap",
    isMindmapResponse,
    onProgress,
  );
}

export function generateTopicQuestions(
  topicId: string,
  prompt: string,
  onProgress?: (progress: GenerationProgress) => void,
): Promise<TopicQuestionsResponse> {
  return generateTopicStudyMaterial(
    topicId,
    prompt,
    "questions",
    isQuestionsResponse,
    onProgress,
  );
}

async function generateTopicStudyMaterial<T>(
  topicId: string,
  prompt: string,
  mode: "flashcards" | "mindmap" | "questions",
  isResult: (value: unknown) => value is T,
  onProgress?: (progress: GenerationProgress) => void,
): Promise<T> {
  let result: T | undefined;
  await requestApiStream(
    `/api/topics/${encodeURIComponent(topicId)}/ai/study-material/stream`,
    {
      method: "POST",
      body: JSON.stringify({ prompt, mode }),
    },
    (event) => {
      if (!isRecord(event) || typeof event.type !== "string") {
        throw new Error("A API transmitiu um evento de geração inválido.");
      }
      if (event.type === "progress") {
        if (
          typeof event.estimatedPromptTokens !== "number" ||
          !Number.isInteger(event.estimatedPromptTokens) ||
          typeof event.estimatedOutputTokens !== "number" ||
          !Number.isInteger(event.estimatedOutputTokens) ||
          typeof event.estimatedTotalTokens !== "number" ||
          !Number.isInteger(event.estimatedTotalTokens) ||
          event.estimatedPromptTokens < 0 ||
          event.estimatedOutputTokens < 0 ||
          event.estimatedTotalTokens !==
            event.estimatedPromptTokens + event.estimatedOutputTokens
        ) {
          throw new Error(
            "A API transmitiu uma estimativa de tokens inválida.",
          );
        }
        onProgress?.({
          estimatedPromptTokens: event.estimatedPromptTokens,
          estimatedOutputTokens: event.estimatedOutputTokens,
          estimatedTotalTokens: event.estimatedTotalTokens,
        });
        return;
      }
      if (event.type === "error") {
        if (typeof event.error !== "string") {
          throw new Error("A API retornou um erro de geração inválido.");
        }
        throw new Error(event.error);
      }
      if (event.type !== "result" || !isResult(event.result)) {
        throw new Error("A API retornou um resultado de geração inválido.");
      }
      result = event.result;
    },
  );
  if (result === undefined) {
    throw new Error("A geração terminou sem retornar o material.");
  }
  return result;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isSources(value: unknown): value is AiSource[] {
  return (
    Array.isArray(value) &&
    value.every(
      (source) =>
        isRecord(source) &&
        typeof source.title === "string" &&
        typeof source.url === "string",
    )
  );
}

function isTokenUsage(value: unknown): value is TokenUsage {
  return (
    isRecord(value) &&
    typeof value.promptTokens === "number" &&
    Number.isInteger(value.promptTokens) &&
    typeof value.outputTokens === "number" &&
    Number.isInteger(value.outputTokens) &&
    typeof value.totalTokens === "number" &&
    Number.isInteger(value.totalTokens) &&
    value.totalTokens === value.promptTokens + value.outputTokens
  );
}

function isOptionalModelName(value: unknown): boolean {
  return (
    value === undefined ||
    (typeof value === "string" &&
      value.trim().length > 0 &&
      value.length <= 100)
  );
}

function isFlashcardsResponse(
  value: unknown,
): value is TopicFlashcardsResponse {
  return (
    isRecord(value) &&
    Array.isArray(value.cards) &&
    value.cards.length <= 8 &&
    (value.duplicatesSkipped === undefined ||
      (typeof value.duplicatesSkipped === "number" &&
        Number.isInteger(value.duplicatesSkipped) &&
        value.duplicatesSkipped >= 0)) &&
    value.cards.every(
      (card) =>
        isRecord(card) &&
        typeof card.question === "string" &&
        typeof card.answer === "string",
    ) &&
    isSources(value.sources) &&
    isTokenUsage(value.usage) &&
    isOptionalModelName(value.model)
  );
}

function isMindmapResponse(value: unknown): value is TopicMindmapResponse {
  return (
    isRecord(value) &&
    typeof value.mermaidCode === "string" &&
    isSources(value.sources) &&
    isTokenUsage(value.usage) &&
    isOptionalModelName(value.model)
  );
}

function isQuestionsResponse(value: unknown): value is TopicQuestionsResponse {
  return (
    isRecord(value) &&
    Array.isArray(value.questions) &&
    value.questions.length <= 8 &&
    (value.duplicatesSkipped === undefined ||
      (typeof value.duplicatesSkipped === "number" &&
        Number.isInteger(value.duplicatesSkipped) &&
        value.duplicatesSkipped >= 0)) &&
    value.questions.every(
      (question) =>
        isRecord(question) &&
        typeof question.id === "string" &&
        typeof question.subjectId === "string" &&
        typeof question.topicId === "string" &&
        typeof question.statement === "string" &&
        Array.isArray(question.options) &&
        question.options.length === 4 &&
        question.options.every((option) => typeof option === "string") &&
        typeof question.correctOption === "number" &&
        Number.isInteger(question.correctOption) &&
        question.correctOption >= 0 &&
        question.correctOption < question.options.length &&
        typeof question.explanation === "string" &&
        isRecord(question.source) &&
        typeof question.source.name === "string" &&
        typeof question.source.url === "string" &&
        Array.isArray(question.attempts) &&
        question.attempts.every(
          (attempt) =>
            isRecord(attempt) &&
            typeof attempt.selectedOption === "number" &&
            Number.isInteger(attempt.selectedOption) &&
            typeof attempt.isCorrect === "boolean" &&
            typeof attempt.attemptedAt === "string",
        ),
    ) &&
    isSources(value.sources) &&
    isTokenUsage(value.usage) &&
    isOptionalModelName(value.model)
  );
}
