import { flushPromises, mount } from "@vue/test-utils";
import { createMemoryHistory, createRouter, RouterView } from "vue-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { currentUser, logout } from "../auth";
import QuestionsView from "./QuestionsView.vue";

const question = {
  id: "question-1",
  subjectId: "subject-1",
  topicId: "topic-1",
  statement: "Qual princípio rege a atuação administrativa conforme a lei?",
  options: ["Legalidade", "Publicidade", "Eficiência"],
  correctOption: 0,
  explanation: "A Administração Pública deve obedecer à lei.",
  source: {
    name: "Banca de exemplo",
    url: "https://example.com/prova",
    exam: "Concurso de teste",
    board: "Banca de exemplo",
    role: "Analista de TI",
    year: 2024,
    number: "12",
  },
  status: "active",
  statusNote: "",
  attempts: [],
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
};

function response(data: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => data,
  } as Response;
}

async function mountQuestionsView(path = "/questions") {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: "/questions", component: QuestionsView },
      { path: "/:pathMatch(.*)*", component: { render: () => null } },
    ],
  });
  await router.push(path);
  await router.isReady();
  const wrapper = mount(RouterView, {
    global: { plugins: [router] },
  });
  await flushPromises();
  return wrapper;
}

describe("QuestionsView", () => {
  afterEach(async () => {
    await logout();
    vi.unstubAllGlobals();
  });

  it("eliminates an alternative, checks the selected answer, and shows its explanation", async () => {
    currentUser.value = { id: "user-1", email: "student@example.com" };
    const fetchMock = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        if (String(input).endsWith("/api/content")) {
          return response({
            subjects: [
              {
                id: "subject-1",
                name: "Direito Administrativo",
                description: "",
                notes: "",
                position: 0,
                archived: false,
              },
            ],
            topics: [
              {
                id: "topic-1",
                subjectId: "subject-1",
                name: "Princípios da Administração",
                description: "",
                notes: "",
                position: 0,
                status: "not_started",
                estimatedMinutes: null,
                reviewDueAt: null,
              },
            ],
            materials: [],
          });
        }
        if (String(input).endsWith("/api/questions/question-1/attempts")) {
          expect(init?.method).toBe("POST");
          expect(JSON.parse(String(init?.body))).toEqual({ selectedOption: 0 });
          return response({
            selectedOption: 0,
            isCorrect: true,
            attemptedAt: new Date().toISOString(),
          });
        }
        return response([question]);
      },
    );
    vi.stubGlobal("fetch", fetchMock);

    const wrapper = await mountQuestionsView();
    const card = wrapper.find(".question-card");
    expect(card.text()).toContain("Banca de exemplo");

    await card
      .find('button[aria-label="Eliminar alternativa B"]')
      .trigger("click");
    expect(card.find(".question-option--eliminated").text()).toContain(
      "Publicidade",
    );

    await card.find('input[type="radio"][value="0"]').setValue();
    await card.get("button.primary-button").trigger("click");
    await flushPromises();

    expect(card.text()).toContain("Resposta correta!");
    expect(card.text()).toContain(
      "A Administração Pública deve obedecer à lei.",
    );
    expect(card.find(".question-option--correct").text()).toContain(
      "Legalidade",
    );
    expect(
      fetchMock.mock.calls.some(
        ([url, init]) =>
          String(url).endsWith("/api/questions/question-1/attempts") &&
          init?.method === "POST",
      ),
    ).toBe(true);
    expect(card.text()).toContain("Respostas registradas: 1");

    await card.get("button.secondary-button").trigger("click");
    expect(card.find(".question-feedback").exists()).toBe(false);
    expect(card.find(".question-option--eliminated").exists()).toBe(false);
  });

  it("imports the adapted UFC set without revealing answers before solving", async () => {
    currentUser.value = { id: "user-1", email: "student@example.com" };
    const importedQuestion = {
      ...question,
      statement: "Questão autoral sobre governança de TI.",
      options: [
        "Execução diária",
        "Manutenção de computadores",
        "Triagem de chamados",
        "Direcionar prioridades e acompanhar resultados",
        "Implementação de código",
      ],
      correctOption: 3,
      source: {
        ...question.source,
        name: "Questões autorais — temas da prova UFC/FCPC 2025",
        number: "Q3162160 — adaptação autoral, não transcrição",
      },
    };
    let imported = false;
    const fetchMock = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.endsWith("/api/content")) {
          return response({
            subjects: [
              {
                id: "subject-1",
                name: "Governança de TI e de Dados",
                description: "",
                notes: "",
                position: 0,
                archived: false,
              },
            ],
            topics: [
              {
                id: "topic-1",
                subjectId: "subject-1",
                name: "Governança de TI: conceitos, alinhamento e avaliação",
                description: "",
                notes: "",
                position: 0,
                status: "not_started",
                estimatedMinutes: 60,
                reviewDueAt: null,
              },
            ],
            materials: [],
          });
        }
        if (url.endsWith("/api/questions/import-ufc-governance")) {
          expect(init?.method).toBe("POST");
          imported = true;
          return response({
            createdCount: 20,
            existingCount: 10,
            totalCount: 30,
          });
        }
        return response(imported ? [importedQuestion] : []);
      },
    );
    vi.stubGlobal("fetch", fetchMock);

    const wrapper = await mountQuestionsView();
    expect(wrapper.findAll(".question-card")).toHaveLength(0);
    await wrapper.get("button.secondary-button").trigger("click");
    await flushPromises();

    expect(wrapper.findAll(".question-card")).toHaveLength(1);
    expect(wrapper.text()).toContain(
      "20 questões autorais adicionadas; 10 já estavam no banco.",
    );
    expect(wrapper.text()).toContain(
      "As respostas aparecem somente depois de responder.",
    );
    expect(wrapper.find(".question-feedback").exists()).toBe(false);
    expect(wrapper.find(".question-option--correct").exists()).toBe(false);
    expect(
      fetchMock.mock.calls.some(
        ([url, init]) =>
          String(url).endsWith("/api/questions/import-ufc-governance") &&
          init?.method === "POST",
      ),
    ).toBe(true);
  });

  it("filters questions by the topic passed from the study plan", async () => {
    currentUser.value = { id: "user-1", email: "student@example.com" };
    const anotherQuestion = {
      ...question,
      id: "question-2",
      topicId: "topic-2",
      statement: "Questão de outro assunto.",
    };
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        if (String(input).endsWith("/api/content")) {
          return response({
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
            topics: [
              {
                id: "topic-1",
                subjectId: "subject-1",
                name: "Modelagem relacional",
                description: "",
                notes: "",
                position: 0,
                status: "not_started",
                estimatedMinutes: null,
                reviewDueAt: null,
              },
              {
                id: "topic-2",
                subjectId: "subject-1",
                name: "SQL",
                description: "",
                notes: "",
                position: 1,
                status: "not_started",
                estimatedMinutes: null,
                reviewDueAt: null,
              },
            ],
            materials: [],
          });
        }
        return response([question, anotherQuestion]);
      }),
    );

    const wrapper = await mountQuestionsView("/questions?topicId=topic-1");
    expect(wrapper.findAll(".question-card")).toHaveLength(1);
    expect(wrapper.find(".question-card").text()).toContain(question.statement);
    expect(wrapper.find(".question-card").text()).not.toContain(
      anotherQuestion.statement,
    );
    const filterButtons = wrapper.findAll('[role="combobox"]');
    expect(filterButtons[0]?.text()).toContain("Banco de Dados");
    expect(filterButtons[1]?.text()).toContain("Modelagem relacional");
  });

  it("restores the latest saved answer after reloading the question bank", async () => {
    currentUser.value = { id: "user-1", email: "student@example.com" };
    const answeredQuestion = {
      ...question,
      attempts: [
        {
          selectedOption: 1,
          isCorrect: false,
          attemptedAt: new Date().toISOString(),
        },
      ],
    };
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        if (String(input).endsWith("/api/content")) {
          return response({
            subjects: [],
            topics: [],
            materials: [],
          });
        }
        return response([answeredQuestion]);
      }),
    );

    const wrapper = await mountQuestionsView();
    const card = wrapper.get(".question-card");
    expect(card.text()).toContain(
      "Resposta incorreta. Gabarito: alternativa A.",
    );
    expect(card.text()).toContain("Respostas registradas: 1");
    expect(
      (card.get('input[type="radio"][value="1"]').element as HTMLInputElement)
        .checked,
    ).toBe(true);
  });

  it("shows generated-question sources as text without inventing a link", async () => {
    currentUser.value = { id: "user-1", email: "student@example.com" };
    const generatedQuestion = {
      ...question,
      source: {
        ...question.source,
        name: "Gerada pela IA",
        url: "",
      },
    };
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        if (String(input).endsWith("/api/content")) {
          return response({
            subjects: [],
            topics: [],
            materials: [],
          });
        }
        return response([generatedQuestion]);
      }),
    );

    const wrapper = await mountQuestionsView();
    expect(wrapper.get(".question-source").text()).toContain(
      "Fonte: Gerada pela IA",
    );
    expect(wrapper.find(".question-source a").exists()).toBe(false);
  });

  it("links generated questions to their reference source when available", async () => {
    currentUser.value = { id: "user-1", email: "student@example.com" };
    const generatedQuestion = {
      ...question,
      source: {
        ...question.source,
        name: "Guia de ETL e ELT",
        url: "https://example.com/etl-elt",
      },
    };
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        if (String(input).endsWith("/api/content")) {
          return response({
            subjects: [],
            topics: [],
            materials: [],
          });
        }
        return response([generatedQuestion]);
      }),
    );

    const wrapper = await mountQuestionsView();
    const sourceLink = wrapper.get(".question-source a");

    expect(sourceLink.text()).toContain("Guia de ETL e ELT");
    expect(sourceLink.attributes("href")).toBe("https://example.com/etl-elt");
  });

  it("renders generated explanation citations as links", async () => {
    currentUser.value = { id: "user-1", email: "student@example.com" };
    const generatedQuestion = {
      ...question,
      explanation:
        "O texto [[3]](<https://example.com/material>) explica o conceito.",
      attempts: [
        {
          selectedOption: 1,
          isCorrect: false,
          attemptedAt: new Date().toISOString(),
        },
      ],
      source: {
        ...question.source,
        name: "Gerada pela IA",
        url: "",
      },
    };
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        if (String(input).endsWith("/api/content")) {
          return response({
            subjects: [],
            topics: [],
            materials: [],
          });
        }
        return response([generatedQuestion]);
      }),
    );

    const wrapper = await mountQuestionsView();
    const citation = wrapper.get(".question-explanation a");

    expect(citation.text()).toBe("[3]");
    expect(citation.attributes("href")).toBe("https://example.com/material");
  });

  it("summarizes latest answers and prioritizes topics with errors", async () => {
    currentUser.value = { id: "user-1", email: "student@example.com" };
    const secondQuestion = {
      ...question,
      id: "question-2",
      topicId: "topic-2",
      statement: "Qual característica define atomicidade?",
      attempts: [
        {
          selectedOption: 0,
          isCorrect: true,
          attemptedAt: new Date().toISOString(),
        },
      ],
    };
    const answeredQuestion = {
      ...question,
      attempts: [
        {
          selectedOption: 0,
          isCorrect: true,
          attemptedAt: new Date(Date.now() - 1000).toISOString(),
        },
        {
          selectedOption: 1,
          isCorrect: false,
          attemptedAt: new Date().toISOString(),
        },
      ],
    };
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        if (String(input).endsWith("/api/content")) {
          return response({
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
            topics: [
              {
                id: "topic-1",
                subjectId: "subject-1",
                name: "Princípios da Administração",
                description: "",
                notes: "",
                position: 0,
                status: "not_started",
                estimatedMinutes: null,
                reviewDueAt: null,
              },
              {
                id: "topic-2",
                subjectId: "subject-1",
                name: "Atomicidade",
                description: "",
                notes: "",
                position: 1,
                status: "not_started",
                estimatedMinutes: null,
                reviewDueAt: null,
              },
            ],
            materials: [],
          });
        }
        return response([answeredQuestion, secondQuestion]);
      }),
    );

    const wrapper = await mountQuestionsView();
    const metrics = wrapper.findAll(".questions-performance-metric");
    expect(metrics[0]?.text()).toContain("2");
    expect(metrics[1]?.text()).toContain("50%");
    expect(metrics[1]?.text()).toContain("1 de 2");
    expect(metrics[2]?.text()).toContain("1");

    const topicRows = wrapper.findAll(".questions-performance-topic");
    expect(topicRows).toHaveLength(2);
    expect(topicRows[0]?.text()).toContain("Princípios da Administração");
    expect(topicRows[0]?.text()).toContain("Priorizar revisão deste tópico.");
    expect(topicRows[1]?.text()).toContain("Atomicidade");
  });
});
