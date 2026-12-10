import type { ReviewFlashcard } from "./content";
import type { StudyQuestion } from "./questions";

export const reinforcementQuestionSampleSize = 3;
export const reinforcementAccuracyThreshold = 60;
export const reinforcementMaxIntervalSeconds = 24 * 60 * 60;

export interface TopicReviewAnalysis {
  answeredQuestions: number;
  correctAnswers: number;
  accuracy: number | null;
  againAndHardRatings: number;
  goodAndEasyRatings: number;
  totalRatings: number;
  questionSampleSufficient: boolean;
  hasReviewRatings: boolean;
  combinedAnalysisAvailable: boolean;
  questionDifficulty: boolean;
  reviewDifficulty: boolean;
  needsReinforcement: boolean;
}

export function analyzeTopicReview(
  questions: StudyQuestion[],
  cards: ReviewFlashcard[],
): TopicReviewAnalysis {
  let answeredQuestions = 0;
  let correctAnswers = 0;

  for (const question of questions) {
    if (question.status !== "active") continue;
    const latestAttempt = question.attempts?.at(-1);
    if (!latestAttempt) continue;

    answeredQuestions += 1;
    if (latestAttempt.isCorrect) correctAnswers += 1;
  }

  const againAndHardRatings = cards.reduce(
    (total, card) => total + card.ratingCounts.again + card.ratingCounts.hard,
    0,
  );
  const goodAndEasyRatings = cards.reduce(
    (total, card) => total + card.ratingCounts.good + card.ratingCounts.easy,
    0,
  );
  const accuracy = answeredQuestions
    ? Math.round((correctAnswers / answeredQuestions) * 100)
    : null;
  const questionSampleSufficient =
    answeredQuestions >= reinforcementQuestionSampleSize;
  const totalRatings = againAndHardRatings + goodAndEasyRatings;
  const hasReviewRatings = totalRatings > 0;
  const combinedAnalysisAvailable =
    questionSampleSufficient && hasReviewRatings;
  const questionDifficulty =
    questionSampleSufficient &&
    accuracy !== null &&
    accuracy < reinforcementAccuracyThreshold;
  const reviewDifficulty =
    againAndHardRatings > 0 && againAndHardRatings >= goodAndEasyRatings;

  return {
    answeredQuestions,
    correctAnswers,
    accuracy,
    againAndHardRatings,
    goodAndEasyRatings,
    totalRatings,
    questionSampleSufficient,
    hasReviewRatings,
    combinedAnalysisAvailable,
    questionDifficulty,
    reviewDifficulty,
    needsReinforcement: questionDifficulty && reviewDifficulty,
  };
}
