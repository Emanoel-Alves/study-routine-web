import { describe, expect, it } from "vitest";
import {
  isFlashcardSessionMaterial,
  isReviewDeckMaterial,
  parseFlashcardSession,
  parseReviewDeck,
  serializeReviewDeck,
} from "./content";

describe("review deck persistence", () => {
  it("round-trips scheduling data and remains readable as a flashcard session", () => {
    const cards = [
      {
        id: "card-1",
        question: "O que é RAG?",
        answer: "Geração aumentada por recuperação.",
        repetitions: 2,
        intervalSeconds: 86400,
        easeFactor: 2.5,
        dueAt: "2026-12-07T12:00:00.000Z",
        lastReviewedAt: "2026-12-06T12:00:00.000Z",
        ratingCounts: { again: 1, hard: 2, good: 3, easy: 4 },
      },
    ];
    const text = serializeReviewDeck(cards);

    expect(parseReviewDeck(text)).toEqual(cards);
    expect(parseFlashcardSession(text)).toEqual([
      {
        id: "card-1",
        question: "O que é RAG?",
        answer: "Geração aumentada por recuperação.",
      },
    ]);
    expect(isReviewDeckMaterial({ type: "document", text })).toBe(true);
    expect(isFlashcardSessionMaterial({ type: "document", text })).toBe(true);
  });

  it("adds empty rating counts when reading decks saved before rating history", () => {
    const legacyText = `study-routine-review:v1\n${JSON.stringify({
      version: 1,
      cards: [
        {
          id: "card-1",
          question: "O que é RAG?",
          answer: "Geração aumentada por recuperação.",
          repetitions: 2,
          intervalSeconds: 86400,
          easeFactor: 2.5,
          dueAt: "2026-12-07T12:00:00.000Z",
          lastReviewedAt: "2026-12-06T12:00:00.000Z",
        },
      ],
    })}`;

    expect(parseReviewDeck(legacyText)?.[0]?.ratingCounts).toEqual({
      again: 0,
      hard: 0,
      good: 0,
      easy: 0,
    });
  });

  it("rejects malformed or unsupported review schedule fields", () => {
    const invalidSchedule = serializeReviewDeck([
      {
        id: "card-1",
        question: "O que é RAG?",
        answer: "Resposta.",
        repetitions: -1,
        intervalSeconds: 0,
        easeFactor: 2.5,
        dueAt: "2026-12-07T12:00:00.000Z",
        lastReviewedAt: null,
        ratingCounts: { again: 0, hard: 0, good: 0, easy: 0 },
      },
    ]);
    const invalidRatings = serializeReviewDeck([
      {
        id: "card-2",
        question: "O que é RAG?",
        answer: "Resposta.",
        repetitions: 0,
        intervalSeconds: 0,
        easeFactor: 2.5,
        dueAt: "2026-12-07T12:00:00.000Z",
        lastReviewedAt: null,
        ratingCounts: { again: 0, hard: -1, good: 0, easy: 0 },
      },
    ]);

    expect(parseReviewDeck(invalidSchedule)).toBeNull();
    expect(parseReviewDeck(invalidRatings)).toBeNull();
  });
});
