import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  createMaterial,
  parseReviewDeck,
  updateTopicReviewSchedule,
} from "../content";
import {
  askTopic,
  generateTopicFlashcards,
  generateTopicMindmap,
  generateTopicQuestions,
  indexTopicMaterials,
  searchTopicMaterials,
  type TopicMindmapResponse,
} from "../ai";
import MermaidPreview from "./MermaidPreview.vue";
import TopicAiPanel from "./TopicAiPanel.vue";

vi.mock("../ai", () => ({
  askTopic: vi.fn(),
  generateTopicFlashcards: vi.fn(),
  generateTopicMindmap: vi.fn(),
  generateTopicQuestions: vi.fn(),
  indexTopicMaterials: vi.fn(),
  searchTopicMaterials: vi.fn(),
}));

vi.mock("../content", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../content")>();
  return {
    ...actual,
    createMaterial: vi.fn(),
    updateTopicReviewSchedule: vi.fn(),
  };
});

vi.mock("mermaid", () => ({
  default: {
    initialize: vi.fn(),
    run: vi.fn().mockResolvedValue(undefined),
  },
}));

describe("TopicAiPanel", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("searches and indexes the selected topic, then refreshes its materials", async () => {
    vi.mocked(searchTopicMaterials).mockResolvedValue({
      sources: [
        { id: "material-1", title: "Normalização", url: "https://example.com" },
      ],
    });
    vi.mocked(indexTopicMaterials).mockResolvedValue({
      indexedChunks: 4,
      skippedMaterials: 0,
      failedMaterials: [
        {
          title: "Decreto",
          source: "example.com/decreto",
          reason: "O link respondeu com HTTP 403.",
        },
      ],
    });
    const wrapper = mount(TopicAiPanel, {
      props: {
        subjectId: "subject-1",
        topicId: "topic-1",
        topicName: "Normalização",
      },
    });

    await wrapper.get(".topic-ai-launcher").trigger("click");
    await wrapper.get(".topic-ai-menu-button").trigger("click");
    expect(wrapper.findAll('[role="menuitem"]')).toHaveLength(2);
    expect(wrapper.get('[role="menuitem"]:first-child').text()).toContain(
      "Buscar, baixar e indexar materiais",
    );
    expect(wrapper.get('[role="menuitem"]:nth-child(2)').text()).toContain(
      "Reindexar materiais existentes",
    );
    await wrapper.get('[role="menuitem"]:first-child').trigger("click");
    await flushPromises();

    expect(searchTopicMaterials).toHaveBeenCalledWith(
      "topic-1",
      "Normalização",
    );
    expect(indexTopicMaterials).toHaveBeenCalledWith("topic-1");
    expect(wrapper.text()).toContain("4 trecho(s) indexado(s)");
    expect(wrapper.text()).toContain(
      "Decreto (example.com/decreto): O link respondeu com HTTP 403.",
    );
    expect(wrapper.emitted("materialsUpdated")).toHaveLength(1);
  });

  it("offers reindexing existing materials in the overflow menu", async () => {
    vi.mocked(indexTopicMaterials).mockResolvedValue({
      indexedChunks: 3,
      skippedMaterials: 0,
      failedMaterials: [],
    });
    const wrapper = mount(TopicAiPanel, {
      props: {
        subjectId: "subject-1",
        topicId: "topic-1",
        topicName: "Normalização",
      },
    });

    await wrapper.get(".topic-ai-launcher").trigger("click");
    await wrapper.get(".topic-ai-menu-button").trigger("click");
    await wrapper.get('[role="menuitem"]:nth-child(2)').trigger("click");
    await flushPromises();

    expect(searchTopicMaterials).not.toHaveBeenCalled();
    expect(indexTopicMaterials).toHaveBeenCalledWith("topic-1");
    expect(wrapper.text()).toContain("3 trecho(s) indexado(s)");
  });

  it("renders a topic answer with source links", async () => {
    const markdownAnswer =
      "## Resumo\n\n**A normalização** reduz redundâncias.\n\n- Evita dados repetidos.";
    vi.mocked(askTopic).mockResolvedValue({
      answer: markdownAnswer,
      model: "gemini-3.8-flash",
      sources: [
        {
          title: "Guia de banco de dados",
          url: "https://example.com/database",
        },
        { title: "Anotações do tópico", url: "" },
      ],
    });
    const wrapper = mount(TopicAiPanel, {
      props: {
        subjectId: "subject-1",
        topicId: "topic-1",
        topicName: "Normalização",
      },
    });
    await wrapper.get(".topic-ai-launcher").trigger("click");
    await wrapper.get("#topic-ai-prompt").setValue("O que é normalização?");
    await wrapper.get(".topic-ai-form").trigger("submit");
    await flushPromises();

    expect(askTopic).toHaveBeenCalledWith("topic-1", "O que é normalização?");
    expect(generateTopicFlashcards).not.toHaveBeenCalled();
    expect(wrapper.text()).toContain("A normalização reduz redundâncias.");
    expect(wrapper.get(".topic-ai-answer-markdown h2").text()).toBe("Resumo");
    expect(wrapper.get(".topic-ai-answer-markdown strong").text()).toBe(
      "A normalização",
    );
    expect(wrapper.findAll(".topic-ai-answer-markdown li")).toHaveLength(1);
    expect(wrapper.get(".topic-ai-sources a").attributes("href")).toBe(
      "https://example.com/database",
    );
    expect(wrapper.findAll(".topic-ai-sources a")).toHaveLength(1);
    expect(wrapper.text()).toContain("Material anexado: Anotações do tópico");
    expect(wrapper.get(".topic-ai-model").text()).toBe(
      "Modelo: Gemini 3.8 Flash",
    );

    const originalClipboard = Object.getOwnPropertyDescriptor(
      navigator,
      "clipboard",
    );
    const originalClipboardItem = Object.getOwnPropertyDescriptor(
      globalThis,
      "ClipboardItem",
    );
    class MockClipboardItem {
      readonly data: Record<string, Blob>;

      constructor(data: Record<string, Blob>) {
        this.data = data;
      }
    }
    const write = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(globalThis, "ClipboardItem", {
      configurable: true,
      value: MockClipboardItem,
    });
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { write },
    });
    try {
      await wrapper.get(".topic-ai-copy").trigger("click");
      const clipboardItem = write.mock.calls[0]?.[0]?.[0] as
        MockClipboardItem | undefined;
      expect(clipboardItem).toBeDefined();
      expect(await clipboardItem?.data["text/html"]?.text()).toContain(
        "<strong>A normalização</strong>",
      );
      const plainText = await clipboardItem?.data["text/plain"]?.text();
      expect(plainText).toContain("Resumo");
      expect(plainText).not.toContain("**");
      expect(plainText).not.toContain("#");
      expect(wrapper.get(".topic-ai-copy").attributes("aria-label")).toBe(
        "Resposta copiada",
      );
      expect(wrapper.text()).toContain(
        "Resposta copiada com formatação para Word e Google Docs.",
      );
    } finally {
      if (originalClipboard) {
        Object.defineProperty(navigator, "clipboard", originalClipboard);
      } else {
        Reflect.deleteProperty(navigator, "clipboard");
      }
      if (originalClipboardItem) {
        Object.defineProperty(
          globalThis,
          "ClipboardItem",
          originalClipboardItem,
        );
      } else {
        Reflect.deleteProperty(globalThis, "ClipboardItem");
      }
    }
  });

  it("sends on Enter but preserves Shift+Enter and IME composition", async () => {
    vi.mocked(askTopic).mockResolvedValue({
      answer: "Resposta.",
      sources: [],
    });
    const wrapper = mount(TopicAiPanel, {
      props: {
        subjectId: "subject-1",
        topicId: "topic-1",
        topicName: "Normalização",
      },
    });
    await wrapper.get(".topic-ai-launcher").trigger("click");
    const prompt = wrapper.get("#topic-ai-prompt");
    await prompt.setValue("O que é normalização?");

    const shiftEnter = new KeyboardEvent("keydown", {
      key: "Enter",
      shiftKey: true,
      bubbles: true,
      cancelable: true,
    });
    prompt.element.dispatchEvent(shiftEnter);
    const composingEnter = new KeyboardEvent("keydown", {
      key: "Enter",
      isComposing: true,
      bubbles: true,
      cancelable: true,
    });
    prompt.element.dispatchEvent(composingEnter);

    expect(shiftEnter.defaultPrevented).toBe(false);
    expect(composingEnter.defaultPrevented).toBe(false);
    expect(askTopic).not.toHaveBeenCalled();

    const enter = new KeyboardEvent("keydown", {
      key: "Enter",
      bubbles: true,
      cancelable: true,
    });
    prompt.element.dispatchEvent(enter);
    await flushPromises();

    expect(enter.defaultPrevented).toBe(true);
    expect(askTopic).toHaveBeenCalledWith("topic-1", "O que é normalização?");
  });

  it("reveals generated flashcard answers when a card is selected", async () => {
    vi.mocked(generateTopicFlashcards).mockResolvedValue({
      cards: [{ question: "O que é 1FN?", answer: "Atomicidade dos valores." }],
      sources: [],
      usage: { promptTokens: 25, outputTokens: 7, totalTokens: 32 },
    });
    const wrapper = mount(TopicAiPanel, {
      props: {
        subjectId: "subject-1",
        topicId: "topic-1",
        topicName: "Normalização",
      },
    });
    await wrapper.get(".topic-ai-launcher").trigger("click");
    await wrapper.get('button[aria-pressed="false"]').trigger("click");
    await wrapper.get("#topic-ai-prompt").setValue("Primeira forma normal");
    await wrapper.get(".topic-ai-form").trigger("submit");
    await flushPromises();

    const card = wrapper.get(".flashcard-card");
    expect(card.text()).toContain("O que é 1FN?");
    expect(card.attributes("aria-expanded")).toBe("false");
    await card.trigger("click");
    expect(card.text()).toContain("Atomicidade dos valores.");
    expect(card.attributes("aria-expanded")).toBe("true");
    expect(card.classes()).toContain("flashcard-card--flipped");

    await wrapper.get('button[aria-pressed="false"]').trigger("click");
    expect(wrapper.find(".flashcard-card").exists()).toBe(false);
  });

  it("routes chat flashcard requests into a saved, topic-linked review deck", async () => {
    vi.mocked(indexTopicMaterials).mockResolvedValue({
      indexedChunks: 2,
      skippedMaterials: 0,
      failedMaterials: [],
    });
    vi.mocked(generateTopicFlashcards).mockResolvedValue({
      cards: [
        { question: "O que é 1FN?", answer: "Atomicidade dos valores." },
        { question: "O que é 2FN?", answer: "Dependência funcional total." },
      ],
      sources: [],
      usage: { promptTokens: 25, outputTokens: 7, totalTokens: 32 },
    });
    vi.mocked(updateTopicReviewSchedule).mockResolvedValue({
      id: "topic-1",
      subjectId: "subject-1",
      name: "Normalização",
      description: "",
      notes: "",
      position: 0,
      status: "review_pending",
      estimatedMinutes: null,
      reviewDueAt: new Date().toISOString(),
    });

    const wrapper = mount(TopicAiPanel, {
      props: {
        subjectId: "subject-1",
        topicId: "topic-1",
        topicName: "Normalização",
      },
    });
    await wrapper.get(".topic-ai-launcher").trigger("click");
    await wrapper.get("#topic-ai-prompt").setValue("Crie flashcards sobre 1FN");
    await wrapper.get(".topic-ai-form").trigger("submit");
    await flushPromises();

    expect(askTopic).not.toHaveBeenCalled();
    expect(indexTopicMaterials).toHaveBeenCalledWith("topic-1");
    expect(createMaterial).not.toHaveBeenCalled();
    expect(updateTopicReviewSchedule).not.toHaveBeenCalled();
    await wrapper.get(".topic-ai-cards .secondary-button").trigger("click");
    await flushPromises();

    expect(generateTopicFlashcards).toHaveBeenCalledWith(
      "topic-1",
      "Crie flashcards sobre 1FN",
      expect.any(Function),
    );
    expect(createMaterial).toHaveBeenCalledWith(
      "subject-1",
      expect.objectContaining({
        topicId: "topic-1",
        title: "Revisão espaçada: Normalização",
        type: "document",
      }),
    );
    const savedInput = vi.mocked(createMaterial).mock.calls[0]?.[1];
    const savedCards = parseReviewDeck(savedInput?.text ?? "");
    expect(savedCards).toHaveLength(2);
    expect(savedCards?.every((card) => card.dueAt.length > 0)).toBe(true);
    expect(updateTopicReviewSchedule).toHaveBeenCalledWith(
      "topic-1",
      expect.any(String),
    );
    expect(wrapper.text()).toContain(
      "Baralho salvo no conteúdo, associado ao tópico e incluído na revisão.",
    );
    expect(wrapper.emitted("materialsUpdated")).toHaveLength(1);
  });

  it("saves manually generated flashcards as a review deck", async () => {
    vi.mocked(generateTopicFlashcards).mockResolvedValue({
      cards: [
        { question: "O que é 1FN?", answer: "Atomicidade dos valores." },
        { question: "O que é 2FN?", answer: "Dependência funcional total." },
      ],
      sources: [],
      usage: { promptTokens: 25, outputTokens: 7, totalTokens: 32 },
    });

    const wrapper = mount(TopicAiPanel, {
      props: {
        subjectId: "subject-1",
        topicId: "topic-1",
        topicName: "Normalização",
      },
    });
    await wrapper.get(".topic-ai-launcher").trigger("click");
    await wrapper.get('button[aria-pressed="false"]').trigger("click");
    await wrapper.get("#topic-ai-prompt").setValue("Primeira forma normal");
    await wrapper.get(".topic-ai-form").trigger("submit");
    await flushPromises();
    await wrapper.get(".topic-ai-cards .secondary-button").trigger("click");
    await flushPromises();

    expect(createMaterial).toHaveBeenCalledWith(
      "subject-1",
      expect.objectContaining({
        topicId: "topic-1",
        title: "Revisão espaçada: Normalização",
        type: "document",
      }),
    );
    const savedInput = vi.mocked(createMaterial).mock.calls[0]?.[1];
    expect(savedInput).toBeDefined();
    const savedCards = parseReviewDeck(savedInput?.text ?? "");
    expect(
      savedCards?.map(({ question, answer }) => ({ question, answer })),
    ).toEqual([
      { question: "O que é 1FN?", answer: "Atomicidade dos valores." },
      { question: "O que é 2FN?", answer: "Dependência funcional total." },
    ]);
    expect(updateTopicReviewSchedule).toHaveBeenCalledWith(
      "topic-1",
      expect.any(String),
    );
    expect(wrapper.text()).toContain("incluído na revisão.");
    expect(wrapper.emitted("materialsUpdated")).toHaveLength(1);
    expect(wrapper.find(".topic-ai-cards .secondary-button").exists()).toBe(
      false,
    );
  });

  it("generates questions and links to the topic-filtered question bank", async () => {
    const now = new Date().toISOString();
    vi.mocked(generateTopicQuestions).mockResolvedValue({
      questions: ["Enunciado 1?", "Enunciado 2?", "Enunciado 3?"].map(
        (statement, index) => ({
          id: `question-${index}`,
          subjectId: "subject-1",
          topicId: "topic-1",
          statement,
          options: ["A", "B", "C", "D"],
          correctOption: 0,
          explanation: "Explicação.",
          source: {
            name: "Gerada pela IA",
            url: "",
            exam: "",
            board: "",
            role: "",
            year: null,
            number: "",
          },
          status: "active",
          statusNote: "",
          attempts: [],
          createdAt: now,
          updatedAt: now,
        }),
      ),
      duplicatesSkipped: 0,
      sources: [],
      usage: { promptTokens: 25, outputTokens: 7, totalTokens: 32 },
      model: "gemini-3.8-flash",
    });
    const wrapper = mount(TopicAiPanel, {
      props: {
        subjectId: "subject-1",
        topicId: "topic-1",
        topicName: "Normalização",
      },
    });

    await wrapper.get(".topic-ai-launcher").trigger("click");
    const questionsTab = wrapper
      .findAll(".topic-ai-tab")
      .find((tab) => tab.text() === "Questões");
    expect(questionsTab).toBeDefined();
    await questionsTab?.trigger("click");
    await wrapper.get("#topic-ai-prompt").setValue("Formas normais");
    await wrapper.get(".topic-ai-form").trigger("submit");
    await flushPromises();

    expect(generateTopicQuestions).toHaveBeenCalledWith(
      "topic-1",
      "Formas normais",
      expect.any(Function),
    );
    expect(wrapper.text()).toContain("3 questões novas adicionadas ao banco");
    expect(wrapper.get(".topic-ai-questions a").attributes("href")).toBe(
      "/#/questions?topicId=topic-1",
    );
    expect(wrapper.text()).toContain("Modelo: Gemini 3.8 Flash");
  });

  it("explains when generated questions already exist and adds no duplicates", async () => {
    vi.mocked(generateTopicQuestions).mockResolvedValue({
      questions: [],
      duplicatesSkipped: 3,
      sources: [],
      usage: { promptTokens: 25, outputTokens: 7, totalTokens: 32 },
    });
    const wrapper = mount(TopicAiPanel, {
      props: {
        subjectId: "subject-1",
        topicId: "topic-1",
        topicName: "Normalização",
      },
    });

    await wrapper.get(".topic-ai-launcher").trigger("click");
    const questionsTab = wrapper
      .findAll(".topic-ai-tab")
      .find((tab) => tab.text() === "Questões");
    await questionsTab?.trigger("click");
    await wrapper.get("#topic-ai-prompt").setValue("Formas normais");
    await wrapper.get(".topic-ai-form").trigger("submit");
    await flushPromises();

    expect(wrapper.text()).toContain(
      "As questões geradas já existiam neste tópico",
    );
    expect(wrapper.find(".topic-ai-questions a").exists()).toBe(false);
  });

  it("shows token usage and only saves a generated mindmap after confirmation", async () => {
    const mermaidCode = "mindmap\n  root((COBIT))\n    Governança";
    let finishGeneration!: (result: TopicMindmapResponse) => void;
    vi.mocked(generateTopicMindmap).mockImplementation(
      (_topicId, _prompt, onProgress) => {
        onProgress?.({
          estimatedPromptTokens: 80,
          estimatedOutputTokens: 14,
          estimatedTotalTokens: 94,
        });
        return new Promise((resolve) => {
          finishGeneration = resolve;
        });
      },
    );
    const usage = { promptTokens: 120, outputTokens: 28, totalTokens: 148 };
    vi.mocked(createMaterial).mockResolvedValue({
      id: "document-1",
      subjectId: "subject-1",
      topicId: "topic-1",
      title: "Mapa mental: Origem do COBIT",
      type: "document",
      url: "",
      text: mermaidCode,
    });
    const wrapper = mount(TopicAiPanel, {
      props: {
        subjectId: "subject-1",
        topicId: "topic-1",
        topicName: "COBIT",
      },
    });
    await wrapper.get(".topic-ai-launcher").trigger("click");
    await wrapper.get(".topic-ai-tab:nth-child(3)").trigger("click");
    await wrapper.get("#topic-ai-prompt").setValue("Origem do COBIT");
    await wrapper.get(".topic-ai-form").trigger("submit");
    await flushPromises();

    expect(wrapper.text()).toContain(
      "Tokens estimados: ~80 no prompt + ~14 na resposta = ~94 no total.",
    );
    finishGeneration({ mermaidCode, sources: [], usage });
    await flushPromises();

    expect(createMaterial).not.toHaveBeenCalled();
    expect(wrapper.findComponent(MermaidPreview).exists()).toBe(true);
    expect(wrapper.text()).toContain("Salvar mapa mental");
    expect(wrapper.text()).toContain(
      "Tokens exatos: 120 no prompt + 28 na resposta = 148 no total.",
    );
    expect(wrapper.emitted("materialsUpdated")).toBeUndefined();

    const saveButton = wrapper
      .findAll(".topic-ai-mindmap button")
      .find((button) => button.text().includes("Salvar mapa mental"));
    expect(saveButton).toBeDefined();
    await saveButton!.trigger("click");
    await flushPromises();

    expect(createMaterial).toHaveBeenCalledWith("subject-1", {
      topicId: "topic-1",
      title: "Mapa mental: Origem do COBIT",
      type: "document",
      url: "",
      text: mermaidCode,
      professor: "",
      thumbnailUrl: "",
    });
    expect(wrapper.text()).toContain(
      "Mapa mental salvo nos materiais do tópico.",
    );
    expect(wrapper.emitted("materialsUpdated")).toHaveLength(1);
  });

  it("shows a clear error if the local worker is unavailable", async () => {
    vi.mocked(generateTopicMindmap).mockRejectedValue(
      new Error("O serviço local de IA está indisponível."),
    );
    const wrapper = mount(TopicAiPanel, {
      props: {
        subjectId: "subject-1",
        topicId: "topic-1",
        topicName: "Normalização",
      },
    });
    await wrapper.get(".topic-ai-launcher").trigger("click");
    await wrapper.get(".topic-ai-tab:nth-child(3)").trigger("click");
    await wrapper.get("#topic-ai-prompt").setValue("Formas normais");
    await wrapper.get(".topic-ai-form").trigger("submit");
    await flushPromises();

    expect(wrapper.get('[role="alert"]').text()).toContain(
      "O serviço local de IA está indisponível.",
    );
  });

  it("shows a neural loading animation and keeps the response when closed", async () => {
    let resolveAnswer:
      | ((value: {
          answer: string;
          sources: { title: string; url: string }[];
        }) => void)
      | undefined;
    vi.mocked(askTopic).mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveAnswer = resolve;
        }),
    );
    const wrapper = mount(TopicAiPanel, {
      props: {
        subjectId: "subject-1",
        topicId: "topic-1",
        topicName: "Normalização",
      },
    });

    await wrapper.get(".topic-ai-launcher").trigger("click");
    await wrapper.get("#topic-ai-prompt").setValue("O que é normalização?");
    await wrapper.get(".topic-ai-form").trigger("submit");
    await flushPromises();

    expect(wrapper.get(".topic-ai-thinking").text()).toContain(
      "A IA está trabalhando",
    );
    expect(wrapper.get(".topic-ai-neural-loader").attributes("viewBox")).toBe(
      "0 0 56 56",
    );

    resolveAnswer?.({
      answer: "A normalização reduz redundâncias.",
      sources: [],
    });
    await flushPromises();
    await wrapper.get(".topic-ai-close").trigger("click");
    expect(wrapper.get(".topic-ai-launcher").attributes("aria-expanded")).toBe(
      "false",
    );

    await wrapper.get(".topic-ai-launcher").trigger("click");
    expect(wrapper.text()).toContain("A normalização reduz redundâncias.");
  });
});
