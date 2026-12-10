import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ref } from "vue";
import {
  createMaterial,
  getContent,
  parseReviewDeck,
  serializeReviewDeck,
  updateMaterial,
  updateTopicReviewSchedule,
  type ContentSnapshot,
  type Material,
  type ReviewFlashcard,
} from "../content";
import { getQuestions, type StudyQuestion } from "../questions";
import { generateTopicFlashcards, indexTopicMaterials } from "../ai";
import ReviewView from "./ReviewView.vue";

const routeState = vi.hoisted(() => ({
  query: { topicId: "topic-1" as string | undefined },
}));

vi.mock("vue-router", async (importOriginal) => {
  const actual = await importOriginal<typeof import("vue-router")>();
  return {
    ...actual,
    useRoute: () => routeState,
    useRouter: () => ({ replace: vi.fn() }),
  };
});

vi.mock("../auth", () => ({
  currentUser: ref({ email: "student@example.com" }),
  logout: vi.fn(),
}));

vi.mock("../ai", () => ({
  generateTopicFlashcards: vi.fn(),
  indexTopicMaterials: vi.fn(),
}));

vi.mock("../questions", () => ({
  getQuestions: vi.fn(),
}));

vi.mock("../content", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../content")>();
  return {
    ...actual,
    createMaterial: vi.fn(),
    getContent: vi.fn(),
    updateMaterial: vi.fn(),
    updateTopicReviewSchedule: vi.fn(),
  };
});

const sourceMaterial: Material = {
  id: "material-1",
  subjectId: "subject-1",
  topicId: "topic-1",
  title: "Anotações de normalização",
  type: "document",
  url: "",
  text: "Conteúdo sobre formas normais.",
  professor: "",
  thumbnailUrl: "",
};

const topic = {
  id: "topic-1",
  subjectId: "subject-1",
  name: "Normalização",
  description: "",
  notes: "",
  position: 0,
  status: "review_pending" as const,
  estimatedMinutes: null,
  reviewDueAt: null,
};

let snapshot: ContentSnapshot;

function reviewMaterial(
  id: string,
  subjectId: string,
  topicId: string,
  question: string,
  stage: "new" | "learning" | "review" = "new",
  dueAt = "2000-01-01T12:00:00.000Z",
): Material {
  const card: ReviewFlashcard = {
    id: `${id}-card`,
    question,
    answer: `Resposta de ${question}`,
    repetitions: stage === "new" ? 0 : 1,
    intervalSeconds:
      stage === "new" ? 0 : stage === "learning" ? 6 * 60 : 2 * 24 * 60 * 60,
    easeFactor: 2.5,
    dueAt,
    lastReviewedAt: stage === "new" ? null : "2000-01-01T12:00:00.000Z",
    ratingCounts: { again: 0, hard: 0, good: 0, easy: 0 },
  };
  return {
    id,
    subjectId,
    topicId,
    title: `Baralho ${question}`,
    type: "document",
    url: "",
    text: serializeReviewDeck([card]),
    professor: "",
    thumbnailUrl: "",
  };
}

function answeredQuestion(
  id: string,
  isCorrect: boolean,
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
    status: "active",
    statusNote: "",
    attempts: [
      {
        selectedOption: isCorrect ? 0 : 1,
        isCorrect,
        attemptedAt: "2026-12-06T12:00:00.000Z",
      },
    ],
    createdAt: "",
    updatedAt: "",
  };
}

describe("ReviewView", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    routeState.query.topicId = "topic-1";
    snapshot = {
      subjects: [
        {
          id: "subject-1",
          name: "Banco de Dados",
          description: "",
          notes: "",
          position: 0,
          archived: false,
        },
      ],
      topics: [{ ...topic }],
      materials: [{ ...sourceMaterial }],
    };
    vi.mocked(getContent).mockImplementation(async () => ({
      ...snapshot,
      materials: [...snapshot.materials],
      topics: [...snapshot.topics],
    }));
    vi.mocked(getQuestions).mockResolvedValue([]);
    vi.mocked(indexTopicMaterials).mockResolvedValue({
      indexedChunks: 2,
      skippedMaterials: 0,
      failedMaterials: [],
    });
    vi.mocked(generateTopicFlashcards).mockResolvedValue({
      cards: [
        {
          question: "O que exige a primeira forma normal?",
          answer: "Atomicidade.",
        },
        {
          question: "O que elimina a segunda forma normal?",
          answer: "Dependências parciais.",
        },
      ],
      duplicatesSkipped: 0,
      sources: [],
      usage: { promptTokens: 20, outputTokens: 15, totalTokens: 35 },
    });
    vi.mocked(createMaterial).mockImplementation(async (subjectId, input) => {
      const material: Material = {
        id: "review-deck-1",
        subjectId,
        topicId: input.topicId,
        title: input.title,
        type: input.type,
        url: input.url,
        text: input.text,
        professor: input.professor,
        thumbnailUrl: input.thumbnailUrl,
      };
      snapshot.materials = [material, ...snapshot.materials];
      return material;
    });
    vi.mocked(updateMaterial).mockImplementation(async (id, input) => {
      const previous = snapshot.materials.find(
        (material) => material.id === id,
      );
      if (!previous) throw new Error("Missing deck");
      const updated: Material = {
        ...previous,
        ...input,
      };
      snapshot.materials = snapshot.materials.map((material) =>
        material.id === id ? updated : material,
      );
      return updated;
    });
    vi.mocked(updateTopicReviewSchedule).mockImplementation(
      async (_topicId, dueAt) => ({
        ...topic,
        status: "studied",
        reviewDueAt: dueAt,
      }),
    );
  });

  it("indexes attached material, generates a deck, and schedules each rating", async () => {
    const wrapper = mount(ReviewView, {
      global: {
        stubs: { RouterLink: { template: "<a><slot /></a>" } },
      },
    });
    await flushPromises();

    expect(indexTopicMaterials).toHaveBeenCalledWith("topic-1");
    expect(generateTopicFlashcards).toHaveBeenCalledWith(
      "topic-1",
      expect.stringContaining("materiais anexados"),
    );
    expect(wrapper.text()).toContain("O que exige a primeira forma normal?");
    const generatedDeckText = vi.mocked(createMaterial).mock.calls[0]?.[1].text;
    expect(parseReviewDeck(generatedDeckText ?? "")).toHaveLength(2);

    await wrapper.get(".flashcard-card").trigger("click");
    expect(wrapper.find(".review-ratings").exists()).toBe(true);
    await wrapper.get(".review-rating-button:nth-child(3)").trigger("click");
    await flushPromises();
    await wrapper.get(".flashcard-card").trigger("click");
    await wrapper.get(".review-rating-button:nth-child(3)").trigger("click");
    await flushPromises();

    expect(updateMaterial).toHaveBeenCalledTimes(2);
    expect(updateTopicReviewSchedule).toHaveBeenCalledWith(
      "topic-1",
      expect.any(String),
    );
    expect(wrapper.text()).toContain("Revisão concluída");
  });

  it("requires attached source material before generating a deck", async () => {
    snapshot.materials = [];
    vi.mocked(getContent).mockResolvedValue({ ...snapshot });
    const wrapper = mount(ReviewView, {
      global: {
        stubs: { RouterLink: { template: "<a><slot /></a>" } },
      },
    });
    await flushPromises();

    expect(generateTopicFlashcards).not.toHaveBeenCalled();
    expect(wrapper.text()).toContain("Anexe um material com texto ou link");
  });

  it("combines question errors and difficult ratings to schedule reinforcement", async () => {
    routeState.query.topicId = undefined;
    const deck = reviewMaterial(
      "normalization-deck",
      "subject-1",
      "topic-1",
      "Cartão de normalização",
    );
    const cards = parseReviewDeck(deck.text);
    expect(cards).toHaveLength(1);
    if (!cards?.[0]) return;
    cards[0].ratingCounts.hard = 1;
    deck.text = serializeReviewDeck(cards);
    snapshot.materials = [deck];
    vi.mocked(getQuestions).mockResolvedValue([
      answeredQuestion("question-1", false),
      answeredQuestion("question-2", false),
      answeredQuestion("question-3", true),
    ]);

    const wrapper = mount(ReviewView, {
      global: {
        stubs: { RouterLink: { template: "<a><slot /></a>" } },
      },
    });
    await flushPromises();

    expect(wrapper.text()).toContain("Dificuldade confirmada neste tópico");
    expect(wrapper.text()).toContain(
      "Questões: 33% de acerto (certas: 1; erradas: 2 de 3).",
    );

    await wrapper.get(".flashcard-card").trigger("click");
    const easyRating = wrapper.findAll(".review-rating-button")[3];
    expect(easyRating?.text()).toContain("1 dia");
    await easyRating?.trigger("click");
    await flushPromises();

    const savedDeck = parseReviewDeck(
      vi.mocked(updateMaterial).mock.calls[0]?.[1].text ?? "",
    );
    expect(savedDeck?.[0]?.intervalSeconds).toBe(24 * 60 * 60);
    expect(savedDeck?.[0]?.ratingCounts).toEqual({
      again: 0,
      hard: 1,
      good: 0,
      easy: 1,
    });
  });

  it("explains when one incorrect question is not enough for combined analysis", async () => {
    routeState.query.topicId = undefined;
    snapshot.materials = [
      reviewMaterial(
        "normalization-deck",
        "subject-1",
        "topic-1",
        "Cartão de normalização",
      ),
    ];
    vi.mocked(getQuestions).mockResolvedValue([
      answeredQuestion("question-1", false),
    ]);

    const wrapper = mount(ReviewView, {
      global: {
        stubs: { RouterLink: { template: "<a><slot /></a>" } },
      },
    });
    await flushPromises();

    expect(wrapper.text()).toContain("Análise combinada inconclusiva");
    expect(wrapper.text()).toContain(
      "Para combinar os sinais, responda pelo menos 3 questões e avalie flashcards.",
    );
    expect(wrapper.text()).toContain("1/3 questões e 0 ratings registrados.");
    expect(wrapper.text()).toContain(
      "Ratings anteriores a esta atualização não foram armazenados",
    );
  });

  it("filters cards by subject and then by its selected topic", async () => {
    routeState.query.topicId = undefined;
    const otherSubject = {
      id: "subject-2",
      name: "Direito",
      description: "",
      notes: "",
      position: 1,
      archived: false,
    };
    const indexesTopic = { ...topic, id: "topic-2", name: "Índices" };
    const lawTopic = {
      ...topic,
      id: "topic-3",
      subjectId: "subject-2",
      name: "Direito Administrativo",
    };
    snapshot = {
      subjects: [...snapshot.subjects, otherSubject],
      topics: [...snapshot.topics, indexesTopic, lawTopic],
      materials: [
        reviewMaterial(
          "normalization-deck",
          "subject-1",
          "topic-1",
          "Cartão de normalização",
        ),
        reviewMaterial(
          "indexes-deck",
          "subject-1",
          "topic-2",
          "Cartão de índices",
        ),
        reviewMaterial("law-deck", "subject-2", "topic-3", "Cartão de direito"),
      ],
    };

    const wrapper = mount(ReviewView, {
      global: {
        stubs: { RouterLink: { template: "<a><slot /></a>" } },
      },
    });
    await flushPromises();

    const subjectButtons = wrapper.findAll(".review-deck-item--subject");
    expect(subjectButtons).toHaveLength(2);
    expect(wrapper.findAll(".review-deck-item--topic")).toHaveLength(0);

    await subjectButtons[0]?.trigger("click");
    expect(wrapper.text()).toContain("0 / 2 revisados");
    const topicButtons = wrapper.findAll(".review-deck-item--topic");
    expect(topicButtons).toHaveLength(2);

    await topicButtons[1]?.trigger("click");
    expect(wrapper.get(".review-study-heading .eyebrow").text()).toContain(
      "Índices",
    );
    expect(wrapper.text()).toContain("0 / 1 revisados");

    await subjectButtons[0]?.trigger("click");
    expect(wrapper.get(".review-study-heading .eyebrow").text()).toContain(
      "Normalização",
    );
    expect(wrapper.text()).toContain("0 / 2 revisados");

    await wrapper.get(".review-deck-item--all").trigger("click");
    expect(wrapper.text()).toContain("0 / 3 revisados");

    await wrapper.get(".review-mobile-filter-trigger").trigger("click");
    await flushPromises();
    expect(wrapper.find('[role="dialog"]').exists()).toBe(true);
    expect(document.body.style.overflow).toBe("hidden");

    await wrapper.get(".review-deck-expand").trigger("click");
    expect(wrapper.findAll(".review-deck-item--topic")).toHaveLength(2);

    await wrapper.get(".review-deck-close").trigger("click");
    await flushPromises();
    expect(wrapper.find('[role="dialog"]').exists()).toBe(false);
    expect(document.body.style.overflow).toBe("");
  });

  it("shows due cards in separate new, learning, and review columns", async () => {
    routeState.query.topicId = undefined;
    snapshot.materials = [
      reviewMaterial("new-deck", "subject-1", "topic-1", "Novo"),
      reviewMaterial(
        "learning-deck",
        "subject-1",
        "topic-1",
        "Aprendendo",
        "learning",
      ),
      reviewMaterial(
        "review-deck",
        "subject-1",
        "topic-1",
        "Revisão",
        "review",
      ),
      reviewMaterial(
        "future-deck",
        "subject-1",
        "topic-1",
        "Agendado",
        "review",
        "2099-01-01T12:00:00.000Z",
      ),
    ];

    const wrapper = mount(ReviewView, {
      global: {
        stubs: { RouterLink: { template: "<a><slot /></a>" } },
      },
    });
    await flushPromises();

    expect(wrapper.find(".review-deck-columns").text()).toContain("Aprender");
    const counts = wrapper.findAll(".review-deck-item--all .review-deck-count");
    expect(counts.map((count) => count.text())).toEqual(["1", "1", "1"]);
    expect(counts.map((count) => count.classes())).toEqual([
      expect.arrayContaining(["review-deck-count--new"]),
      expect.arrayContaining(["review-deck-count--learning"]),
      expect.arrayContaining(["review-deck-count--review"]),
    ]);
  });
});
