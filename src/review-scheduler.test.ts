import { describe, expect, it } from "vitest";
import type { ReviewFlashcard } from "./content";
import {
  createReviewFlashcards,
  formatReviewInterval,
  previewReviewInterval,
  scheduleReview,
} from "./review-scheduler";

const newCard: ReviewFlashcard = {
  id: "card-1",
  question: "Pergunta",
  answer: "Resposta",
  repetitions: 0,
  intervalSeconds: 0,
  easeFactor: 2.5,
  dueAt: "2026-12-06T12:00:00.000Z",
  lastReviewedAt: null,
  ratingCounts: { again: 0, hard: 0, good: 0, easy: 0 },
};

describe("spaced review scheduler", () => {
  it("uses Anki-style learning steps for a new card", () => {
    const now = new Date("2026-12-06T12:00:00.000Z");

    expect(previewReviewInterval(newCard, "again", now)).toBe("<1 min");
    expect(previewReviewInterval(newCard, "hard", now)).toBe("6 min");
    expect(previewReviewInterval(newCard, "good", now)).toBe("10 min");
    expect(previewReviewInterval(newCard, "easy", now)).toBe("4 dias");
  });

  it("persists a future due time and resets the learning step after again", () => {
    const now = new Date("2026-12-06T12:00:00.000Z");
    const card = createReviewFlashcards(
      [{ question: "Pergunta", answer: "Resposta" }],
      now,
    )[0];
    expect(card).toBeDefined();
    if (!card) return;

    const again = scheduleReview(card, "again", now);
    expect(Date.parse(again.dueAt) - now.getTime()).toBe(30_000);
    expect(again.repetitions).toBe(0);
    expect(again.lastReviewedAt).toBe(now.toISOString());
    expect(again.ratingCounts.again).toBe(1);

    const hard = scheduleReview(card, "hard", now);
    expect(Date.parse(hard.dueAt) - now.getTime()).toBe(6 * 60_000);
    expect(hard.repetitions).toBe(1);
    expect(hard.ratingCounts.hard).toBe(1);
  });

  it("limits intervals when combined performance indicates a topic needs reinforcement", () => {
    const now = new Date("2026-12-06T12:00:00.000Z");
    const scheduled = scheduleReview(newCard, "easy", now, {
      maxIntervalSeconds: 24 * 60 * 60,
    });

    expect(scheduled.intervalSeconds).toBe(24 * 60 * 60);
    expect(Date.parse(scheduled.dueAt) - now.getTime()).toBe(
      24 * 60 * 60 * 1000,
    );
    expect(
      previewReviewInterval(newCard, "easy", now, {
        maxIntervalSeconds: 24 * 60 * 60,
      }),
    ).toBe("1 dia");
  });

  it("formats learned intervals in minutes, hours, and days", () => {
    expect(formatReviewInterval(90 * 60)).toBe("2 h");
    expect(formatReviewInterval(5 * 24 * 60 * 60)).toBe("5 dias");
  });
});
