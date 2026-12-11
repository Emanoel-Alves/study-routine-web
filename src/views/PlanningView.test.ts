import { flushPromises, mount } from "@vue/test-utils";
import { createMemoryHistory, createRouter, RouterView } from "vue-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Fragment, defineComponent, h } from "vue";
import { currentUser, logout } from "../auth";
import { serializeFlashcardSession, serializeReviewDeck } from "../content";
import { activeStudyTimer, resetStudyTimer } from "../study-timer";
import ActiveStudyTimer from "../components/ActiveStudyTimer.vue";
import PlanningView from "./PlanningView.vue";

vi.mock("mermaid", () => ({
  default: {
    initialize: vi.fn(),
    run: vi.fn().mockResolvedValue(undefined),
  },
}));

HTMLElement.prototype.hasPointerCapture ??= () => false;
HTMLElement.prototype.releasePointerCapture ??= () => {};

function response(data: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => data,
  } as Response;
}

async function mountPlanningView() {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: "/planning", component: PlanningView },
      {
        path: "/questions",
        name: "questions",
        component: { render: () => null },
      },
      {
        path: "/review",
        name: "review",
        component: { render: () => null },
      },
      { path: "/:pathMatch(.*)*", component: { render: () => null } },
    ],
  });
  await router.push("/planning");
  await router.isReady();
  const TestApp = defineComponent({
    setup() {
      return () => h(Fragment, [h(ActiveStudyTimer), h(RouterView)]);
    },
  });
  const wrapper = mount(TestApp, {
    global: { plugins: [router] },
  });
  await flushPromises();
  return wrapper;
}

async function confirmDialog(
  wrapper: Awaited<ReturnType<typeof mountPlanningView>>,
): Promise<void> {
  expect(wrapper.find('[role="dialog"]').exists()).toBe(true);
  await wrapper.get(".confirm-dialog-confirm").trigger("click");
  await flushPromises();
}

async function chooseSelectOption(
  wrapper: Awaited<ReturnType<typeof mountPlanningView>>,
  selector: string,
  label: string,
): Promise<void> {
  await wrapper.get(selector).trigger("pointerdown");
  await flushPromises();
  const option = Array.from(
    document.querySelectorAll<HTMLElement>(".app-select-item"),
  ).find((item) => item.textContent?.trim() === label);
  expect(option).toBeDefined();
  option!.dispatchEvent(new Event("pointerup", { bubbles: true }));
  await flushPromises();
}

describe("PlanningView timer", () => {
  afterEach(() => {
    resetStudyTimer();
    logout();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("starts, pauses, resumes, and saves the measured study session", async () => {
    currentUser.value = { id: "user-1", email: "student@example.com" };
    vi.useFakeTimers();
    const today = new Date().toISOString().slice(0, 10);
    const weekday = (new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7;
    vi.setSystemTime(new Date(`${today}T12:00:00`));
    let visibleSessions: {
      id: string;
      topicId: string;
      date: string;
      durationMinutes: number;
      durationSeconds: number;
      notes: string;
      kind: string;
      createdAt: string;
    }[] = [];
    let registeredSession:
      | {
          kind: string;
          durationMinutes?: number;
          durationSeconds?: number;
          date: string;
        }
      | undefined;
    let topicHasQuestions = true;
    let topicStatus = "not_started";
    let plannedOverrideDate: string | null = null;
    const topicStatusChanges: string[] = [];
    const session = {
      id: "session-1",
      topicId: "topic-1",
      date: today,
      durationMinutes: 1,
      durationSeconds: 75,
      notes: "",
      kind: "study",
      createdAt: new Date().toISOString(),
    };
    const anotherSession = { ...session, id: "session-2" };
    const thirdSession = { ...session, id: "session-3" };

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (
          url.endsWith("/api/planning/items/topic-1") &&
          init?.method === "PATCH"
        ) {
          plannedOverrideDate = (
            JSON.parse(String(init.body)) as { plannedDate: string }
          ).plannedDate;
          return response({
            topicId: "topic-1",
            plannedDate: plannedOverrideDate,
            weekStart: today,
          });
        }
        if (
          url.endsWith("/api/planning/sessions/session-1") &&
          init?.method === "DELETE"
        ) {
          visibleSessions = visibleSessions.filter(
            (item) => item.id !== "session-1",
          );
          return response({ deleted: true });
        }
        if (
          url.endsWith("/api/planning/sessions") &&
          init?.method === "DELETE"
        ) {
          const deletion = JSON.parse(String(init.body)) as
            { all: true } | { sessionIds: string[] };
          const previousCount = visibleSessions.length;
          if ("all" in deletion) visibleSessions = [];
          else {
            visibleSessions = visibleSessions.filter(
              (item) => !deletion.sessionIds.includes(item.id),
            );
          }
          return response({
            deletedCount: previousCount - visibleSessions.length,
          });
        }
        if (url.endsWith("/api/topics/topic-1/sessions")) {
          visibleSessions = [session, anotherSession, thirdSession];
          topicHasQuestions = false;
          topicStatus = "in_progress";
          registeredSession = JSON.parse(String(init?.body)) as {
            kind: string;
            durationMinutes?: number;
            durationSeconds?: number;
            date: string;
          };
          return response(
            {
              session,
              topic: {
                id: "topic-1",
                status: "in_progress",
                reviewDueAt: null,
              },
            },
            201,
          );
        }
        if (url.endsWith("/api/topics/topic-1") && init?.method === "PATCH") {
          const update = JSON.parse(String(init.body)) as {
            status: string;
          };
          topicStatus = update.status;
          topicStatusChanges.push(update.status);
          return response({
            id: "topic-1",
            status: topicStatus,
            reviewDueAt: null,
          });
        }
        if (url.endsWith("/api/questions")) {
          return response(
            topicHasQuestions ? [{ topicId: "topic-1", status: "active" }] : [],
          );
        }
        if (url.endsWith("/api/content")) {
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
                status: topicStatus,
                estimatedMinutes: 45,
                reviewDueAt: null,
              },
            ],
            materials: [
              {
                id: "material-1",
                subjectId: "subject-1",
                topicId: "topic-1",
                title: "Aula de modelagem",
                type: "video",
                url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
                text: "Exemplo prático.",
                professor: "Prof. Dados",
                thumbnailUrl: "",
              },
              {
                id: "material-2",
                subjectId: "subject-1",
                topicId: "topic-1",
                title: "Resumo em PDF",
                type: "document",
                url: "https://example.com/resumo.pdf",
                text: "",
                professor: "",
                thumbnailUrl: "",
              },
              {
                id: "material-3",
                subjectId: "subject-1",
                topicId: "topic-1",
                title: "Constituição Federal",
                type: "law",
                url: "https://www.planalto.gov.br/",
                text: "",
                professor: "",
                thumbnailUrl: "",
              },
              {
                id: "review-deck-1",
                subjectId: "subject-1",
                topicId: "topic-1",
                title: "Revisão espaçada: Modelagem relacional",
                type: "document",
                url: "",
                text: serializeReviewDeck([
                  {
                    id: "card-1",
                    question: "O que é uma relação?",
                    answer: "Uma tabela.",
                    repetitions: 0,
                    intervalSeconds: 0,
                    easeFactor: 2.5,
                    dueAt: "2026-12-10T12:00:00.000Z",
                    lastReviewedAt: null,
                    ratingCounts: { again: 0, hard: 0, good: 0, easy: 0 },
                  },
                ]),
                professor: "",
                thumbnailUrl: "",
              },
              {
                id: "flashcard-session-1",
                subjectId: "subject-1",
                topicId: "topic-1",
                title: "Flashcards: Modelagem relacional",
                type: "document",
                url: "",
                text: serializeFlashcardSession([
                  {
                    id: "flashcard-1",
                    question: "O que representa uma relação?",
                    answer: "Uma tabela de tuplas.",
                  },
                ]),
                professor: "",
                thumbnailUrl: "",
              },
              {
                id: "mindmap-1",
                subjectId: "subject-1",
                topicId: "topic-1",
                title: "Mapa mental: Modelagem relacional",
                type: "document",
                url: "",
                text: "mindmap\n  root((Modelagem))",
                professor: "",
                thumbnailUrl: "",
              },
            ],
          });
        }
        return response({
          plans: [
            {
              id: "default",
              name: "Meu planejamento",
              active: true,
              createdAt: new Date().toISOString(),
            },
          ],
          activePlan: {
            id: "default",
            name: "Meu planejamento",
            selectedTopicIds: null,
          },
          preferences: {
            studyDays: [weekday],
            minutesPerDay: 60,
            targetDate: null,
          },
          plan: {
            weekStart: today,
            weekEnd: today,
            days: [
              {
                date: today,
                weekday,
                available: true,
                capacityMinutes: 60,
                plannedMinutes: 45,
                topics: [
                  {
                    topicId: "topic-1",
                    subjectId: "subject-1",
                    subjectName: "Banco de Dados",
                    topicName: "Modelagem relacional",
                    status: topicStatus,
                    estimatedMinutes: 45,
                    usesDefaultEstimate: false,
                    manuallyScheduled: false,
                  },
                ],
                overCapacity: false,
                studiedMinutes: registeredSession ? 1 : 0,
              },
            ],
            unscheduledTopics: Array.from({ length: 6 }, (_, index) => ({
              topicId: `unscheduled-${index + 1}`,
              subjectId: "subject-1",
              subjectName: "Banco de Dados",
              topicName: `Tópico pendente ${index + 1}`,
              estimatedMinutes: 45,
              usesDefaultEstimate: false,
            })),
            totalAvailableMinutes: 60,
            plannedMinutes: registeredSession ? 0 : 45,
            workloadMinutes: registeredSession ? 0 : 45,
            weeklyStudiedMinutes: registeredSession ? 1 : 0,
            weeklySessionCount: registeredSession ? 1 : 0,
            deadline: null,
          },
          sessions: visibleSessions,
        });
      }),
    );

    const wrapper = await mountPlanningView();
    const expectedCompletionDate = new Date(`${today}T12:00:00.000Z`);
    expectedCompletionDate.setUTCDate(expectedCompletionDate.getUTCDate() + 7);
    const expectedCompletionLabel = new Intl.DateTimeFormat("pt-BR", {
      weekday: "long",
      day: "2-digit",
      month: "long",
      timeZone: "UTC",
    }).format(expectedCompletionDate);
    expect(wrapper.get(".planning-summary").text()).toContain("45 min");
    expect(wrapper.get(".planning-summary").text()).toContain("1 h/dia");
    expect(wrapper.get(".planning-summary").text()).toContain(
      "1 h/semana em 1 dia",
    );
    expect(wrapper.get(".planning-summary").text()).toContain(
      expectedCompletionLabel,
    );
    expect(wrapper.findAll(".unscheduled-section .planned-topic")).toHaveLength(
      4,
    );
    const unscheduledToggle = wrapper.get(".unscheduled-toggle");
    expect(unscheduledToggle.text()).toBe("Ver mais 2 tópicos");
    expect(unscheduledToggle.attributes("aria-expanded")).toBe("false");
    await unscheduledToggle.trigger("click");
    expect(wrapper.findAll(".unscheduled-section .planned-topic")).toHaveLength(
      6,
    );
    expect(wrapper.get(".unscheduled-toggle").text()).toBe("Mostrar menos");
    expect(wrapper.get(".unscheduled-toggle").attributes("aria-expanded")).toBe(
      "true",
    );
    await wrapper.get(".unscheduled-toggle").trigger("click");
    expect(wrapper.findAll(".unscheduled-section .planned-topic")).toHaveLength(
      4,
    );

    const topicMaterials = wrapper.get(".planned-topic-materials");
    expect((topicMaterials.element as HTMLDetailsElement).open).toBe(false);
    expect(topicMaterials.text()).toContain("Materiais (6)");
    await topicMaterials.get("summary").trigger("click");
    expect(topicMaterials.text()).toContain("Aula de modelagem");
    expect(topicMaterials.text()).toContain("Prof. Dados");
    expect(topicMaterials.text()).toContain("Resumo em PDF");
    expect(topicMaterials.text()).toContain(
      "Revisão espaçada: Modelagem relacional",
    );
    expect(topicMaterials.text()).toContain("1 cartão para revisar");
    expect(topicMaterials.text()).not.toContain("study-routine-review:v1");
    expect(topicMaterials.get(".planned-review-link").attributes("href")).toBe(
      "/review?topicId=topic-1",
    );
    expect(topicMaterials.text()).toContain("Sessão de flashcards");
    expect(topicMaterials.text()).toContain("Flashcards: Modelagem relacional");
    expect(topicMaterials.text()).not.toContain("study-routine-flashcards:v1");
    await topicMaterials
      .get(".planned-flashcard-session summary")
      .trigger("click");
    expect(topicMaterials.get(".flashcard-session").text()).toContain(
      "O que representa uma relação?",
    );
    expect(topicMaterials.get(".flashcard-session").text()).toContain(
      "Cartão 1 de 1",
    );
    expect(topicMaterials.text()).toContain(
      "Mapa mental: Modelagem relacional",
    );
    expect(topicMaterials.text()).toContain("Visualizar mapa mental");
    expect(topicMaterials.get(".material-preview--document").text()).toBe(
      "description",
    );
    expect(
      topicMaterials.get(".material-preview--law img").attributes("src"),
    ).toBe("/brazil-coat-of-arms.svg");
    expect(
      topicMaterials.get(".material-preview--video img").attributes("src"),
    ).toBe("https://img.youtube.com/vi/dQw4w9WgXcQ/0.jpg");
    expect(topicMaterials.get("a").attributes("href")).toBe(
      "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
    );
    expect(
      wrapper
        .get('a[aria-label="Ver questões de Modelagem relacional"]')
        .attributes("href"),
    ).toBe("/questions?topicId=topic-1");
    const qconcursosLink = wrapper.get(
      'a[aria-label="Buscar Modelagem relacional em concursos no QConcursos"]',
    );
    expect(qconcursosLink.attributes("href")).toBe(
      "https://www.qconcursos.com/questoes-de-concursos/questoes?exclude_nullified=false&exclude_outdated=false&q=Modelagem+relacional",
    );
    expect(qconcursosLink.attributes("target")).toBe("_blank");
    expect(qconcursosLink.attributes("rel")).toBe("noopener noreferrer");
    expect(qconcursosLink.get("img").attributes("src")).toBe(
      "/qconcursos-icon.png",
    );
    await wrapper.get("#target-date-trigger").trigger("click");
    expect(wrapper.find("#target-date-calendar").exists()).toBe(true);
    expect(wrapper.find('input[type="date"]').exists()).toBe(false);
    await wrapper.get(".date-picker-footer button:last-child").trigger("click");
    expect(wrapper.find("#target-date-calendar").exists()).toBe(false);
    expect(wrapper.get("#target-date-trigger").text()).toContain(
      new Intl.DateTimeFormat("pt-BR", {
        weekday: "long",
        day: "2-digit",
        month: "long",
        timeZone: "UTC",
      }).format(new Date(`${today}T12:00:00.000Z`)),
    );
    expect(wrapper.text()).toContain("Registrar manualmente");
    expect(wrapper.get(".timer-start").classes()).toContain("secondary-button");
    expect(wrapper.get(".timer-start").classes()).not.toContain("text-button");
    await wrapper.get(".timer-start").trigger("click");
    await flushPromises();
    expect(topicStatusChanges).toEqual(["in_progress"]);
    expect(wrapper.text()).toContain(
      "Cronômetro iniciado; tópico em andamento.",
    );
    expect(wrapper.text()).not.toContain("Registrar manualmente");
    expect(wrapper.find(".active-study-timer").exists()).toBe(true);
    await vi.advanceTimersByTimeAsync(65_000);
    await flushPromises();

    expect(wrapper.get(".timer-display").text()).toBe("00:01:05");
    const timerActions = wrapper.get(".timer-action-group");
    expect(timerActions.find(".timer-focus-trigger").exists()).toBe(true);
    expect(timerActions.find(".timer-focus-trigger").text()).toContain(
      "Expandir",
    );
    expect(timerActions.findAll(".timer-control-button")).toHaveLength(2);
    await wrapper.get(".timer-focus-trigger").trigger("click");
    expect(wrapper.find(".active-study-timer").exists()).toBe(false);
    expect(wrapper.get('[role="dialog"]').text()).toContain(
      "Modelagem relacional",
    );
    expect(wrapper.get(".timer-focus-display").text()).toBe("00:01:05");
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    await flushPromises();
    expect(wrapper.find('[role="dialog"]').exists()).toBe(false);
    expect(wrapper.find(".active-study-timer").exists()).toBe(true);

    await wrapper.get('a[href="/questions"]').trigger("click");
    await flushPromises();
    expect(wrapper.find(".active-study-timer").exists()).toBe(true);
    await wrapper.get(".active-study-timer-topic").trigger("click");
    await flushPromises();

    await wrapper.get(".timer-focus-trigger").trigger("click");
    await wrapper
      .get('button[aria-label="Pausar cronômetro"]')
      .trigger("click");
    await vi.advanceTimersByTimeAsync(30_000);
    await flushPromises();
    expect(wrapper.get(".timer-display").text()).toBe("00:01:05");

    await wrapper
      .get('button[aria-label="Continuar cronômetro"]')
      .trigger("click");
    await vi.advanceTimersByTimeAsync(10_000);
    await flushPromises();
    expect(wrapper.get(".timer-display").text()).toBe("00:01:15");

    await wrapper.get('button[aria-label="Finalizar sessão"]').trigger("click");
    await flushPromises();

    expect(registeredSession).toEqual({
      kind: "study",
      date: today,
      durationSeconds: 75,
    });
    expect(activeStudyTimer.topicId).toBeNull();
    expect(wrapper.text()).toContain("Sessão de 00:01:15 registrada.");
    expect(
      wrapper
        .get('button[aria-label="Sem questões para Modelagem relacional"]')
        .attributes("disabled"),
    ).toBeDefined();
    expect(wrapper.text()).toContain("Registrar manualmente");
    expect(wrapper.text()).toContain("Sessões desta semana");
    const sessionDuration = wrapper.get(".session-duration");
    expect(sessionDuration.text()).toContain("1 min 15 s");
    expect(sessionDuration.get(".material-symbols-rounded").text()).toBe(
      "timer",
    );
    expect(wrapper.get(".planned-topic-complete").text()).toContain(
      "Concluir tópico",
    );
    await wrapper.get(".planned-topic-complete").trigger("click");
    await flushPromises();
    expect(topicStatusChanges).toEqual(["in_progress", "studied"]);
    expect(plannedOverrideDate).toBe(today);
    expect(wrapper.text()).toContain(
      'Tópico "Modelagem relacional" concluído. A revisão será lembrada em 7 dias.',
    );
    expect(wrapper.get(".planned-topic").classes()).toContain(
      "planned-topic--studied",
    );
    expect(wrapper.get(".planned-topic").text()).toContain(
      "Modelagem relacional",
    );
    expect(wrapper.get(".planned-topic-completed").text()).toContain(
      "Concluído",
    );
    expect(wrapper.get(".planning-summary").text()).toContain(
      "Todos os tópicos selecionados já foram estudados.",
    );
    await wrapper.get(".session-delete-button").trigger("click");
    await flushPromises();
    await confirmDialog(wrapper);
    expect(wrapper.findAll(".session-history > li")).toHaveLength(2);
    await wrapper.get('.session-history input[type="checkbox"]').setValue(true);
    await wrapper.get(".session-bulk-actions .danger-button").trigger("click");
    await flushPromises();
    await confirmDialog(wrapper);
    expect(wrapper.findAll(".session-history > li")).toHaveLength(1);
    await wrapper
      .get(".session-bulk-actions .danger-button:last-child")
      .trigger("click");
    await flushPromises();
    await confirmDialog(wrapper);
    expect(wrapper.text()).toContain(
      "Todas as sessões desta semana foram apagadas deste planejamento.",
    );
    expect(wrapper.text()).toContain("Nenhuma sessão registrada nesta semana.");
  });

  it("creates a named plan and switches back to the previous one", async () => {
    currentUser.value = { id: "user-1", email: "student@example.com" };
    const today = new Date().toISOString().slice(0, 10);
    const weekday = (new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7;
    const plans = [
      {
        id: "default",
        name: "Meu planejamento",
        active: true,
        createdAt: new Date().toISOString(),
      },
    ];
    const subjects = [
      {
        id: "subject-1",
        name: "Banco de Dados",
        description: "",
        notes: "",
        position: 0,
        archived: false,
      },
    ];
    const topics = ["topic-1", "topic-2"].map((id, position) => ({
      id,
      subjectId: "subject-1",
      name: `Tópico ${position + 1}`,
      description: "",
      notes: "",
      position,
      status: "not_started",
      estimatedMinutes: 45,
      reviewDueAt: null,
    }));
    const topicSelections: Record<string, string[] | null> = {
      default: null,
    };
    let activePlanId = "default";
    let nextPlanId = 1;
    vi.stubGlobal(
      "confirm",
      vi.fn(() => true),
    );

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (
          url.endsWith("/api/planning/plans/plan-1") &&
          init?.method === "DELETE"
        ) {
          plans.splice(
            plans.findIndex((plan) => plan.id === "plan-1"),
            1,
          );
          delete topicSelections["plan-1"];
          activePlanId = "default";
          for (const plan of plans) plan.active = plan.id === activePlanId;
          return response({ deleted: true });
        }
        if (url.endsWith("/api/content")) {
          return response({ subjects, topics, materials: [] });
        }
        if (url.endsWith("/api/questions")) return response([]);
        if (url.endsWith("/api/planning/plans") && init?.method === "POST") {
          const { name, topicIds } = JSON.parse(String(init.body)) as {
            name: string;
            topicIds: string[];
          };
          const plan = {
            id: `plan-${nextPlanId++}`,
            name,
            active: true,
            createdAt: new Date().toISOString(),
            selectedTopicIds: topicIds,
          };
          for (const item of plans) item.active = false;
          plans.push(plan);
          topicSelections[plan.id] = topicIds;
          activePlanId = plan.id;
          return response(plan, 201);
        }
        if (url.endsWith("/api/planning/topics") && init?.method === "PATCH") {
          const { topicIds } = JSON.parse(String(init.body)) as {
            topicIds: string[];
          };
          topicSelections[activePlanId] = topicIds;
          return response({ selectedTopicIds: topicIds });
        }
        if (url.includes("/api/planning/plans/") && url.endsWith("/activate")) {
          const planId = url.split("/").at(-2);
          for (const item of plans) item.active = item.id === planId;
          activePlanId = planId ?? "default";
          return response(plans.find((item) => item.id === activePlanId));
        }
        return response({
          plans,
          activePlan: {
            id: activePlanId,
            name: plans.find((item) => item.id === activePlanId)?.name ?? "",
            selectedTopicIds: topicSelections[activePlanId] ?? null,
          },
          preferences: {
            studyDays: [weekday],
            minutesPerDay: activePlanId === "default" ? 90 : 60,
            targetDate: null,
          },
          plan: {
            weekStart: today,
            weekEnd: today,
            days: [],
            unscheduledTopics: [],
            totalAvailableMinutes: 0,
            plannedMinutes: 0,
            workloadMinutes: 0,
            weeklyStudiedMinutes: 0,
            weeklySessionCount: 0,
            deadline: null,
          },
          sessions: [],
        });
      }),
    );

    const wrapper = await mountPlanningView();
    expect(wrapper.find(".planning-topics-panel").exists()).toBe(false);
    const newPlanButton = wrapper
      .findAll(".planning-profile-actions button")
      .find((button) => button.text().includes("Novo planejamento"));
    expect(newPlanButton).toBeDefined();
    await newPlanButton!.trigger("click");
    expect(wrapper.find(".planning-topics-panel").exists()).toBe(true);
    await wrapper.get("#planning-profile-name").setValue("Concurso UFC 2027");
    const creationTopicCheckboxes = wrapper.findAll(
      ".planning-topic-choice input[type=checkbox]",
    );
    expect(creationTopicCheckboxes).toHaveLength(2);
    await creationTopicCheckboxes[0].setValue(true);
    await wrapper.get(".planning-profile-form").trigger("submit");
    await flushPromises();

    expect(wrapper.text()).toContain(
      'Planejamento "Concurso UFC 2027" criado e selecionado.',
    );
    expect(topicSelections["plan-1"]).toEqual(["topic-1"]);
    expect(wrapper.find(".planning-topics-panel").exists()).toBe(false);
    expect(wrapper.text()).toContain("0 de 1 tópicos · 0%");
    expect(
      wrapper.get(".planning-profile-select .app-select-trigger").text(),
    ).toContain("Concurso UFC 2027");
    await wrapper.get(".planning-profile-actions button").trigger("click");
    const topicCheckboxes = wrapper.findAll(
      ".planning-topic-choice input[type=checkbox]",
    );
    expect((topicCheckboxes[0].element as HTMLInputElement).checked).toBe(true);
    expect((topicCheckboxes[1].element as HTMLInputElement).checked).toBe(
      false,
    );
    await topicCheckboxes[1].setValue(true);
    await wrapper.get(".planning-topic-footer button").trigger("click");
    await flushPromises();
    expect(topicSelections["plan-1"]).toEqual(["topic-1", "topic-2"]);
    expect(wrapper.find(".planning-topics-panel").exists()).toBe(false);
    expect(wrapper.text()).toContain("0 de 2 tópicos · 0%");

    await chooseSelectOption(
      wrapper,
      ".planning-profile-select .app-select-trigger",
      "Meu planejamento",
    );
    expect(wrapper.text()).toContain(
      'Planejamento "Meu planejamento" selecionado.',
    );
    expect(wrapper.get('input[type="number"]').element).toHaveProperty(
      "value",
      "90",
    );
    expect(wrapper.find(".planning-topics-panel").exists()).toBe(false);
    expect(wrapper.text()).toContain("0 de 2 tópicos · 0%");
    await chooseSelectOption(
      wrapper,
      ".planning-profile-select .app-select-trigger",
      "Concurso UFC 2027",
    );
    await wrapper.get(".planning-profile-actions button").trigger("click");
    const planTopicCheckboxes = wrapper.findAll(
      ".planning-topic-choice input[type=checkbox]",
    );
    expect((planTopicCheckboxes[0].element as HTMLInputElement).checked).toBe(
      true,
    );
    expect((planTopicCheckboxes[1].element as HTMLInputElement).checked).toBe(
      true,
    );
    await wrapper
      .get(".planning-topic-footer .secondary-button")
      .trigger("click");
    await wrapper
      .get(".planning-profile-actions .danger-button")
      .trigger("click");
    await flushPromises();
    await confirmDialog(wrapper);
    expect(plans.map((plan) => plan.id)).toEqual(["default"]);
    expect(wrapper.text()).toContain(
      'Planejamento "Concurso UFC 2027" apagado.',
    );
    expect(
      wrapper.get(".planning-profile-select .app-select-trigger").text(),
    ).toContain("Meu planejamento");
    expect(
      wrapper.find(".planning-profile-actions .danger-button").exists(),
    ).toBe(false);
  });
});
