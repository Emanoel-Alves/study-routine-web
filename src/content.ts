import { requestApi } from "./auth";

export type StudyStatus =
  "not_started" | "in_progress" | "studied" | "review_pending";

export type MaterialType =
  "video" | "law" | "book" | "article" | "questions" | "document" | "other";

export interface Subject {
  id: string;
  name: string;
  description: string;
  notes: string;
  position: number;
  archived: boolean;
}

export interface Topic {
  id: string;
  subjectId: string;
  name: string;
  description: string;
  notes: string;
  position: number;
  status: StudyStatus;
  estimatedMinutes: number | null;
  reviewDueAt: string | null;
}

export interface Material {
  id: string;
  subjectId: string;
  topicId: string | null;
  title: string;
  type: MaterialType;
  url: string;
  text: string;
  professor?: string;
  thumbnailUrl?: string;
  origin?: "user" | "web";
}

export interface Flashcard {
  id: string;
  question: string;
  answer: string;
}

export interface ReviewRatingCounts {
  again: number;
  hard: number;
  good: number;
  easy: number;
}

export interface ReviewFlashcard extends Flashcard {
  repetitions: number;
  intervalSeconds: number;
  easeFactor: number;
  dueAt: string;
  lastReviewedAt: string | null;
  ratingCounts: ReviewRatingCounts;
}

const flashcardSessionPrefix = "study-routine-flashcards:v1\n";
const reviewDeckPrefix = "study-routine-review:v1\n";

export function serializeFlashcardSession(cards: Flashcard[]): string {
  return `${flashcardSessionPrefix}${JSON.stringify({ version: 1, cards })}`;
}

export function parseFlashcardSession(value: string): Flashcard[] | null {
  const prefix = value.startsWith(flashcardSessionPrefix)
    ? flashcardSessionPrefix
    : value.startsWith(reviewDeckPrefix)
      ? reviewDeckPrefix
      : null;
  if (!prefix) return null;

  try {
    const parsed: unknown = JSON.parse(value.slice(prefix.length));
    if (
      !isRecord(parsed) ||
      parsed.version !== 1 ||
      !Array.isArray(parsed.cards) ||
      parsed.cards.length === 0
    ) {
      return null;
    }

    const cards: Flashcard[] = [];
    for (const card of parsed.cards) {
      if (
        !isRecord(card) ||
        typeof card.id !== "string" ||
        !card.id ||
        typeof card.question !== "string" ||
        !card.question.trim() ||
        typeof card.answer !== "string" ||
        !card.answer.trim()
      ) {
        return null;
      }
      cards.push({
        id: card.id,
        question: card.question,
        answer: card.answer,
      });
    }
    return cards;
  } catch {
    return null;
  }
}

export function isFlashcardSessionMaterial(
  material: Pick<Material, "type" | "text">,
): boolean {
  return (
    material.type === "document" &&
    (material.text.startsWith(flashcardSessionPrefix) ||
      material.text.startsWith(reviewDeckPrefix))
  );
}

export function serializeReviewDeck(cards: ReviewFlashcard[]): string {
  return `${reviewDeckPrefix}${JSON.stringify({ version: 1, cards })}`;
}

export function parseReviewDeck(value: string): ReviewFlashcard[] | null {
  if (!value.startsWith(reviewDeckPrefix)) return null;

  try {
    const parsed: unknown = JSON.parse(value.slice(reviewDeckPrefix.length));
    if (
      !isRecord(parsed) ||
      parsed.version !== 1 ||
      !Array.isArray(parsed.cards) ||
      parsed.cards.length === 0
    ) {
      return null;
    }

    const cards: ReviewFlashcard[] = [];
    for (const card of parsed.cards) {
      if (
        !isRecord(card) ||
        typeof card.id !== "string" ||
        !card.id ||
        typeof card.question !== "string" ||
        !card.question.trim() ||
        typeof card.answer !== "string" ||
        !card.answer.trim() ||
        typeof card.repetitions !== "number" ||
        !Number.isInteger(card.repetitions) ||
        card.repetitions < 0 ||
        typeof card.intervalSeconds !== "number" ||
        !Number.isFinite(card.intervalSeconds) ||
        card.intervalSeconds < 0 ||
        typeof card.easeFactor !== "number" ||
        !Number.isFinite(card.easeFactor) ||
        card.easeFactor < 1.3 ||
        typeof card.dueAt !== "string" ||
        Number.isNaN(Date.parse(card.dueAt)) ||
        (card.lastReviewedAt !== null &&
          (typeof card.lastReviewedAt !== "string" ||
            Number.isNaN(Date.parse(card.lastReviewedAt)))) ||
        (card.ratingCounts !== undefined &&
          !isReviewRatingCounts(card.ratingCounts))
      ) {
        return null;
      }
      cards.push({
        id: card.id,
        question: card.question,
        answer: card.answer,
        repetitions: card.repetitions,
        intervalSeconds: card.intervalSeconds,
        easeFactor: card.easeFactor,
        dueAt: card.dueAt,
        lastReviewedAt: card.lastReviewedAt,
        ratingCounts:
          card.ratingCounts === undefined
            ? { again: 0, hard: 0, good: 0, easy: 0 }
            : card.ratingCounts,
      });
    }
    return cards;
  } catch {
    return null;
  }
}

export function isReviewDeckMaterial(
  material: Pick<Material, "type" | "text">,
): boolean {
  return (
    material.type === "document" && material.text.startsWith(reviewDeckPrefix)
  );
}

export function isMindmapMaterial(
  material: Pick<Material, "type" | "text">,
): boolean {
  return (
    material.type === "document" &&
    material.text.trimStart().startsWith("mindmap")
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isReviewRatingCounts(value: unknown): value is ReviewRatingCounts {
  if (!isRecord(value)) return false;
  return (["again", "hard", "good", "easy"] as const).every((rating) => {
    const count = value[rating];
    return (
      typeof count === "number" && Number.isInteger(count) && count >= 0
    );
  });
}

export interface ContentSnapshot {
  subjects: Subject[];
  topics: Topic[];
  materials: Material[];
}

export interface SubjectInput {
  name: string;
  description: string;
}

export interface TopicInput {
  name: string;
  description: string;
  status: StudyStatus;
  estimatedMinutes?: number | null;
}

export interface MaterialInput {
  topicId: string | null;
  title: string;
  type: MaterialType;
  url: string;
  text: string;
  professor: string;
  thumbnailUrl: string;
}

function jsonBody(value: unknown): string {
  return JSON.stringify(value);
}

export function getContent(): Promise<ContentSnapshot> {
  return requestApi("/api/content");
}

export function importStudyMatrix(): Promise<{
  subjectsCreated: number;
  topicsCreated: number;
  materialsCreated: number;
  subjectsInMatrix: number;
  topicsInMatrix: number;
}> {
  return requestApi("/api/content/import-matrix", { method: "POST" });
}

export function createSubject(input: SubjectInput): Promise<Subject> {
  return requestApi("/api/subjects", {
    method: "POST",
    body: jsonBody(input),
  });
}

export function updateSubject(
  subjectId: string,
  input: Partial<SubjectInput> & { archived?: boolean; notes?: string },
): Promise<Subject> {
  return requestApi(`/api/subjects/${encodeURIComponent(subjectId)}`, {
    method: "PATCH",
    body: jsonBody(input),
  });
}

export function deleteSubject(
  subjectId: string,
): Promise<{ deleted: true; topics: number; materials: number }> {
  return requestApi(`/api/subjects/${encodeURIComponent(subjectId)}`, {
    method: "DELETE",
  });
}

export function createTopic(
  subjectId: string,
  input: TopicInput,
): Promise<Topic> {
  return requestApi(`/api/subjects/${encodeURIComponent(subjectId)}/topics`, {
    method: "POST",
    body: jsonBody(input),
  });
}

export function updateTopic(
  topicId: string,
  input: Partial<TopicInput> & { position?: number; notes?: string },
): Promise<Topic> {
  return requestApi(`/api/topics/${encodeURIComponent(topicId)}`, {
    method: "PATCH",
    body: jsonBody(input),
  });
}

export function updateTopicReviewSchedule(
  topicId: string,
  dueAt: string | null,
): Promise<Topic> {
  return requestApi(
    `/api/topics/${encodeURIComponent(topicId)}/review-schedule`,
    {
      method: "POST",
      body: jsonBody({ dueAt }),
    },
  );
}

export function deleteTopic(
  topicId: string,
): Promise<{ deleted: true; materials: number }> {
  return requestApi(`/api/topics/${encodeURIComponent(topicId)}`, {
    method: "DELETE",
  });
}

export function createMaterial(
  subjectId: string,
  input: MaterialInput,
): Promise<Material> {
  return requestApi(
    `/api/subjects/${encodeURIComponent(subjectId)}/materials`,
    {
      method: "POST",
      body: jsonBody(input),
    },
  );
}

export function updateMaterial(
  materialId: string,
  input: MaterialInput,
): Promise<Material> {
  return requestApi(`/api/materials/${encodeURIComponent(materialId)}`, {
    method: "PATCH",
    body: jsonBody(input),
  });
}

export function deleteMaterial(materialId: string): Promise<{ deleted: true }> {
  return requestApi(`/api/materials/${encodeURIComponent(materialId)}`, {
    method: "DELETE",
  });
}
