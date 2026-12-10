import { flushPromises, mount } from "@vue/test-utils";
import { createMemoryHistory, createRouter, RouterView } from "vue-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { activeContestId } from "../contest-state";

const contestApi = vi.hoisted(() => ({
  activateContest: vi.fn(),
  createContest: vi.fn(),
  deleteContest: vi.fn(),
  generateContestMatrix: vi.fn(),
  importContestContent: vi.fn(),
  importContestMatrix: vi.fn(),
  importUfcMatrix: vi.fn(),
  loadContests: vi.fn(),
  updateContest: vi.fn(),
}));

vi.mock("../contests", () => contestApi);
vi.mock("../confirm-dialog", () => ({
  requestConfirmation: vi.fn(async () => true),
  confirmDialogState: {
    isOpen: false,
    title: "",
    message: "",
    confirmLabel: "",
    cancelLabel: "",
    danger: false,
  },
  resolveConfirmation: vi.fn(),
}));

import ContestManagementView from "./ContestManagementView.vue";

const defaultContest = {
  id: "contest-pre",
  name: "UFC — Pré-edital",
  createdAt: "2025-01-01T00:00:00.000Z",
  registrationDeadline: null,
  examDate: null,
};
const editalContest = {
  id: "contest-edital",
  name: "Edital UFC 2026",
  createdAt: "2025-02-01T00:00:00.000Z",
  registrationDeadline: "2026-03-12",
  examDate: "2026-04-19",
};

async function mountView() {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: "/", component: ContestManagementView }],
  });
  await router.push("/");
  await router.isReady();
  const wrapper = mount(RouterView, { global: { plugins: [router] } });
  await flushPromises();
  return wrapper;
}

describe("ContestManagementView", () => {
  beforeEach(() => {
    activeContestId.value = null;
    contestApi.activateContest.mockReset();
    contestApi.createContest.mockReset();
    contestApi.deleteContest.mockReset();
    contestApi.generateContestMatrix.mockReset();
    contestApi.importContestContent.mockReset();
    contestApi.importContestMatrix.mockReset();
    contestApi.importUfcMatrix.mockReset();
    contestApi.loadContests.mockReset();
    contestApi.updateContest.mockReset();
    contestApi.loadContests.mockImplementation(async () => {
      activeContestId.value = defaultContest.id;
      return {
        contests: [defaultContest, editalContest],
        activeContestId: defaultContest.id,
      };
    });
    contestApi.updateContest.mockImplementation(
      async (id: string, input: { name: string }) => ({
        ...editalContest,
        id,
        ...input,
      }),
    );
    contestApi.importContestMatrix.mockResolvedValue({
      subjectsCreated: 1,
      topicsCreated: 1,
      materialsCreated: 0,
    });
    contestApi.generateContestMatrix.mockResolvedValue({
      model: "qwen3:8b",
      subjects: [
        {
          name: "Direito Administrativo",
          description: "",
          topics: [
            {
              name: "Atos administrativos",
              description: "",
              estimatedMinutes: 30,
            },
          ],
        },
      ],
    });
  });

  it("replaces the compact dropdown with a contest workspace and editable dates", async () => {
    const wrapper = await mountView();
    expect(wrapper.text()).toContain("Gerenciar concursos");
    expect(wrapper.find("dialog").exists()).toBe(false);
    expect(wrapper.text()).toContain("Prazo de inscrição");
    expect(wrapper.text()).toContain("Data da prova");

    await wrapper
      .get(".contest-management-card:nth-child(2) .contest-card-main")
      .trigger("click");
    await wrapper.get('input[type="date"]').setValue("2026-03-15");
    await wrapper.get(".contest-details-form").trigger("submit");
    await flushPromises();

    expect(contestApi.updateContest).toHaveBeenCalledWith(editalContest.id, {
      name: editalContest.name,
      registrationDeadline: "2026-03-15",
      examDate: editalContest.examDate,
    });
    expect(wrapper.text()).toContain("Dados do concurso atualizados.");
  });

  it("generates a syllabus preview and imports it into the selected contest", async () => {
    const wrapper = await mountView();
    await wrapper
      .get(".contest-management-card:nth-child(2) .contest-card-main")
      .trigger("click");
    await wrapper
      .get("textarea")
      .setValue(
        "Conteúdo programático completo do edital para Direito Administrativo.",
      );
    await wrapper.get(".contest-syllabus-form").trigger("submit");
    await flushPromises();

    expect(contestApi.generateContestMatrix).toHaveBeenCalledWith(
      editalContest.id,
      "Conteúdo programático completo do edital para Direito Administrativo.",
    );
    expect(wrapper.text()).toContain("Prévia da importação");
    expect(wrapper.text()).toContain("Atos administrativos");
    await wrapper.get(".contest-matrix-preview button").trigger("click");
    await flushPromises();

    expect(contestApi.importContestMatrix).toHaveBeenCalledWith(
      editalContest.id,
      [
        {
          name: "Direito Administrativo",
          description: "",
          topics: [
            {
              name: "Atos administrativos",
              description: "",
              estimatedMinutes: 30,
            },
          ],
        },
      ],
    );
    expect(wrapper.text()).toContain("Grade do edital importada");
  });
});
