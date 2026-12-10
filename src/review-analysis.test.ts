import { describe, expect, it } from "vitest";
import { createReviewFlashcards } from "./review-scheduler";
import { analyzeTopicReview } from "./review-analysis";
import type { StudyQuestion } from "./questions";

function question(
  id: string,
  attempts: StudyQuestion["attempts"],
  status: StudyQuestion["status"] = "active",
): StudyQuestion {
  return {
    id,
    subjectId: "subject-1",
    topicId: "topic-1",
    statement: `Questão ${id}`,
    options: ["A", "B"],
    correctOption: 0,
    explanation: "",
    source: {
      name: "",
      url: "",
      exam: "",
      board: "",
      role: "",
      year: null,
      number: "",
    },
    status,
    statusNote: "",
    attempts,
    createdAt: "",
    updatedAt: "",
  };
}

describe("topic review analysis", () => {
  it("combines latest active-question results with difficult card ratings", () => {
    const cards = createReviewFlashcards([
      { question: "Flashcard", answer: "Resposta" },
    ]);
    const card = cards[0];
    if (!card) return;
    card.ratingCounts.hard = 1;
    const questions = [
      question("1", [
        { selectedOption: 1, isCorrect: false, attemptedAt: "2026-01-01" },
        { selectedOption: 0, isCorrect: true, attemptedAt: "2026-01-02" },
      ]),
      question("2", [
        { selectedOption: 1, isCorrect: false, attemptedAt: "2026-01-02" },
      ]),
      question("3", [
        { selectedOption: 1, isCorrect: false, attemptedAt: "2026-01-02" },
      ]),
      question(
        "4",
        [{ selectedOption: 1, isCorrect: false, attemptedAt: "2026-01-02" }],
        "annulled",
      ),
    ];

    expect(analyzeTopicReview(questions, [card])).toMatchObject({
      answeredQuestions: 3,
      correctAnswers: 1,
      accuracy: 33,
      questionDifficulty: true,
      reviewDifficulty: true,
      needsReinforcement: true,
    });
  });

  it("does not flag question difficulty before the minimum sample", () => {
    const cards = createReviewFlashcards([
      { question: "Flashcard", answer: "Resposta" },
    ]);
    const card = cards[0];
    if (!card) return;
    card.ratingCounts.again = 1;

    expect(
      analyzeTopicReview(
        [
          question("1", [
            { selectedOption: 1, isCorrect: false, attemptedAt: "2026-01-02" },
          ]),
          question("2", [
            { selectedOption: 1, isCorrect: false, attemptedAt: "2026-01-02" },
          ]),
        ],
        [card],
      ),
    ).toMatchObject({
      answeredQuestions: 2,
      questionDifficulty: false,
      reviewDifficulty: true,
      needsReinforcement: false,
    });
  });
});
