import type { Flashcard, ReviewFlashcard } from "./content";

export type ReviewRating = "again" | "hard" | "good" | "easy";

const minute = 60;
const day = 24 * 60 * minute;

export interface ReviewScheduleOptions {
  maxIntervalSeconds?: number;
}

export function createReviewFlashcards(
  cards: Pick<Flashcard, "question" | "answer">[],
  now = new Date(),
): ReviewFlashcard[] {
  return cards.map((card, index) => ({
    ...card,
    id: `${Date.now()}-${index}-${Math.random().toString(36).slice(2)}`,
    repetitions: 0,
    intervalSeconds: 0,
    easeFactor: 2.5,
    dueAt: now.toISOString(),
    lastReviewedAt: null,
    ratingCounts: { again: 0, hard: 0, good: 0, easy: 0 },
  }));
}

export function scheduleReview(
  card: ReviewFlashcard,
  rating: ReviewRating,
  now = new Date(),
  options: ReviewScheduleOptions = {},
): ReviewFlashcard {
  let intervalSeconds: number;
  let repetitions = card.repetitions;
  let easeFactor = card.easeFactor;

  if (rating === "again") {
    intervalSeconds = 30;
    repetitions = 0;
    easeFactor = Math.max(1.3, easeFactor - 0.2);
  } else if (rating === "hard") {
    intervalSeconds =
      card.repetitions === 0
        ? 6 * minute
        : Math.max(6 * minute, card.intervalSeconds * 1.2);
    repetitions += 1;
    easeFactor = Math.max(1.3, easeFactor - 0.15);
  } else if (rating === "good") {
    intervalSeconds =
      card.repetitions === 0
        ? 10 * minute
        : Math.max(
            card.intervalSeconds < day ? 10 * minute : day,
            card.intervalSeconds *
              (card.intervalSeconds < day ? 2 : easeFactor),
          );
    repetitions += 1;
  } else {
    intervalSeconds =
      card.repetitions === 0
        ? 4 * day
        : Math.max(4 * day, card.intervalSeconds * easeFactor * 1.3);
    repetitions += 1;
    easeFactor += 0.15;
  }

  intervalSeconds = Math.min(
    intervalSeconds,
    options.maxIntervalSeconds ?? Number.POSITIVE_INFINITY,
  );

  return {
    ...card,
    repetitions,
    intervalSeconds: Math.round(intervalSeconds),
    easeFactor,
    dueAt: new Date(now.getTime() + intervalSeconds * 1000).toISOString(),
    lastReviewedAt: now.toISOString(),
    ratingCounts: {
      ...card.ratingCounts,
      [rating]: card.ratingCounts[rating] + 1,
    },
  };
}

export function isReviewDue(card: ReviewFlashcard, now = new Date()): boolean {
  return Date.parse(card.dueAt) <= now.getTime();
}

export function formatReviewInterval(seconds: number): string {
  if (seconds < 60) return "<1 min";
  if (seconds < 60 * 60) return `${Math.ceil(seconds / 60)} min`;
  if (seconds < day) return `${Math.ceil(seconds / (60 * 60))} h`;
  const days = Math.ceil(seconds / day);
  return `${days} ${days === 1 ? "dia" : "dias"}`;
}

export function previewReviewInterval(
  card: ReviewFlashcard,
  rating: ReviewRating,
  now = new Date(),
  options: ReviewScheduleOptions = {},
): string {
  const scheduled = scheduleReview(card, rating, now, options);
  return formatReviewInterval(scheduled.intervalSeconds);
}
