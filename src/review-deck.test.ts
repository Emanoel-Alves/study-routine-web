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

  it("rejects malformed or unsupported review schedule fields", () => {
    const invalid = serializeReviewDeck([
      {
        id: "card-1",
        question: "O que é RAG?",
        answer: "Resposta.",
        repetitions: -1,
        intervalSeconds: 0,
        easeFactor: 2.5,
        dueAt: "2026-12-07T12:00:00.000Z",
        lastReviewedAt: null,
      },
    ]);

    expect(parseReviewDeck(invalid)).toBeNull();
  });
});
