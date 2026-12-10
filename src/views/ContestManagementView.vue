<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { RouterLink, useRouter } from "vue-router";
import { currentUser, logout as logoutUser } from "../auth";
import {
  activateContest,
  createContest,
  deleteContest,
  importContestContent,
  importContestMatrix,
  importUfcMatrix,
  generateContestMatrix,
  loadContests,
  updateContest,
  type Contest,
  type ContestImportResult,
  type ContestMatrixSubject,
} from "../contests";
import { activeContestId } from "../contest-state";
import ConfirmDialog from "../components/ConfirmDialog.vue";
import { requestConfirmation } from "../confirm-dialog";

const router = useRouter();
const contests = ref<Contest[]>([]);
const selectedContestId = ref("");
const loading = ref(true);
const saving = ref(false);
const importing = ref(false);
const generatingMatrix = ref(false);
const pageError = ref("");
const successMessage = ref("");
const newContestName = ref("");
const nameDraft = ref("");
const registrationDeadlineDraft = ref("");
const examDateDraft = ref("");
const sourceContestId = ref("");
const syllabus = ref("");
const matrixPreview = ref<ContestMatrixSubject[] | null>(null);
const matrixModel = ref("");
const matrixError = ref("");

const selectedContest = computed(
  () =>
    contests.value.find((contest) => contest.id === selectedContestId.value) ??
    null,
);
const sourceContests = computed(() =>
  contests.value.filter((contest) => contest.id !== selectedContestId.value),
);
const previewTopicCount = computed(
  () =>
    matrixPreview.value?.reduce(
      (total, item) => total + item.topics.length,
      0,
    ) ?? 0,
);

onMounted(loadContestList);

async function loadContestList(): Promise<void> {
  loading.value = true;
  pageError.value = "";
  try {
    const result = await loadContests();
    contests.value = result.contests;
    selectedContestId.value = result.activeContestId;
    syncDetails(
      result.contests.find((contest) => contest.id === result.activeContestId),
    );
  } catch (error) {
    pageError.value = errorMessage(
      error,
      "Não foi possível carregar os concursos.",
    );
  } finally {
    loading.value = false;
  }
}

function syncDetails(contest: Contest | undefined | null): void {
  nameDraft.value = contest?.name ?? "";
  registrationDeadlineDraft.value = contest?.registrationDeadline ?? "";
  examDateDraft.value = contest?.examDate ?? "";
  sourceContestId.value = sourceContests.value[0]?.id ?? "";
}

function selectContest(contest: Contest): void {
  selectedContestId.value = contest.id;
  syncDetails(contest);
}

async function submitCreateContest(): Promise<void> {
  const name = newContestName.value.trim();
  if (!name) {
    pageError.value = "Informe o nome do concurso.";
    return;
  }
  saving.value = true;
  pageError.value = "";
  successMessage.value = "";
  try {
    await createContest(name);
    newContestName.value = "";
    await loadContestList();
    successMessage.value = "Concurso criado e selecionado.";
  } catch (error) {
    pageError.value = errorMessage(error, "Não foi possível criar o concurso.");
  } finally {
    saving.value = false;
  }
}

async function activateSelectedContest(): Promise<void> {
  const contest = selectedContest.value;
  if (!contest || contest.id === activeContestId.value) return;
  saving.value = true;
  pageError.value = "";
  try {
    await activateContest(contest.id);
  } catch (error) {
    pageError.value = errorMessage(
      error,
      "Não foi possível selecionar o concurso.",
    );
  } finally {
    saving.value = false;
  }
}

async function saveContestDetails(): Promise<void> {
  const contest = selectedContest.value;
  if (!contest) return;
  const name = nameDraft.value.trim();
  if (!name) {
    pageError.value = "Informe o nome do concurso.";
    return;
  }
  saving.value = true;
  pageError.value = "";
  successMessage.value = "";
  try {
    const updated = await updateContest(contest.id, {
      name,
      registrationDeadline: registrationDeadlineDraft.value || null,
      examDate: examDateDraft.value || null,
    });
    contests.value = contests.value.map((item) =>
      item.id === updated.id ? updated : item,
    );
    nameDraft.value = updated.name;
    successMessage.value = "Dados do concurso atualizados.";
  } catch (error) {
    pageError.value = errorMessage(error, "Não foi possível salvar os dados.");
  } finally {
    saving.value = false;
  }
}

async function removeSelectedContest(): Promise<void> {
  const contest = selectedContest.value;
  if (!contest || contests.value.length <= 1) return;
  const confirmed = await requestConfirmation({
    title: "Excluir concurso?",
    message: `Excluir “${contest.name}” e todos os conteúdos, questões, revisões e planejamentos associados? Essa ação não pode ser desfeita.`,
    confirmLabel: "Excluir concurso",
    danger: true,
  });
  if (!confirmed) return;
  saving.value = true;
  pageError.value = "";
  try {
    await deleteContest(contest.id);
    await loadContestList();
    successMessage.value = "Concurso e dados associados excluídos.";
  } catch (error) {
    pageError.value = errorMessage(
      error,
      "Não foi possível excluir o concurso.",
    );
  } finally {
    saving.value = false;
  }
}

async function copyContent(): Promise<void> {
  const target = selectedContest.value;
  if (!target || !sourceContestId.value) return;
  const source = contests.value.find(
    (contest) => contest.id === sourceContestId.value,
  );
  const confirmed = await requestConfirmation({
    title: "Importar conteúdo?",
    message: `Copiar disciplinas, tópicos e materiais de “${source?.name ?? "outro concurso"}” para “${target.name}”? Itens existentes serão mantidos e não serão duplicados.`,
    confirmLabel: "Importar conteúdo",
  });
  if (!confirmed) return;
  importing.value = true;
  pageError.value = "";
  successMessage.value = "";
  try {
    const result = await importContestContent(target.id, sourceContestId.value);
    showImportSummary("Conteúdo importado", result);
  } catch (error) {
    pageError.value = errorMessage(
      error,
      "Não foi possível importar o conteúdo.",
    );
  } finally {
    importing.value = false;
  }
}

async function importPresetMatrix(): Promise<void> {
  const target = selectedContest.value;
  if (!target) return;
  const confirmed = await requestConfirmation({
    title: "Importar matriz UFC?",
    message: `Adicionar a matriz de estudos pré-cadastrada para UFC em “${target.name}”? O que já existir será mantido sem duplicação.`,
    confirmLabel: "Importar matriz",
  });
  if (!confirmed) return;
  importing.value = true;
  pageError.value = "";
  successMessage.value = "";
  try {
    const result = await importUfcMatrix(target.id);
    showImportSummary("Matriz UFC importada", result);
  } catch (error) {
    pageError.value = errorMessage(
      error,
      "Não foi possível importar a matriz UFC.",
    );
  } finally {
    importing.value = false;
  }
}

async function generateMatrixPreview(): Promise<void> {
  const contest = selectedContest.value;
  if (!contest) return;
  matrixError.value = "";
  matrixPreview.value = null;
  matrixModel.value = "";
  generatingMatrix.value = true;
  try {
    const result = await generateContestMatrix(contest.id, syllabus.value);
    matrixPreview.value = result.subjects;
    matrixModel.value = result.model;
  } catch (error) {
    matrixError.value = errorMessage(
      error,
      "Não foi possível interpretar a grade.",
    );
  } finally {
    generatingMatrix.value = false;
  }
}

async function importCustomMatrix(): Promise<void> {
  const target = selectedContest.value;
  if (!target || !matrixPreview.value) return;
  importing.value = true;
  pageError.value = "";
  successMessage.value = "";
  try {
    const result = await importContestMatrix(target.id, matrixPreview.value);
    showImportSummary("Grade do edital importada", result);
    matrixPreview.value = null;
    matrixModel.value = "";
    syllabus.value = "";
  } catch (error) {
    pageError.value = errorMessage(error, "Não foi possível importar a grade.");
  } finally {
    importing.value = false;
  }
}

function showImportSummary(label: string, result: ContestImportResult): void {
  successMessage.value = `${label}: ${result.subjectsCreated} disciplina(s), ${result.topicsCreated} tópico(s) e ${result.materialsCreated} material(is) adicionados.`;
}

function formatDate(value: string | null): string {
  if (!value) return "Não definido";
  const [year, month, day] = value.split("-").map(Number);
  return new Intl.DateTimeFormat("pt-BR", { dateStyle: "medium" }).format(
    new Date(year ?? 0, (month ?? 1) - 1, day ?? 1),
  );
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

async function logoutAndReturnToLogin(): Promise<void> {
  try {
    await logoutUser();
  } catch (error) {
    console.error("Não foi possível encerrar a sessão no servidor.", error);
  }
  await router.replace({ name: "login" });
}
</script>

<template>
  <div class="app-shell">
    <header class="topbar">
      <RouterLink class="brand" to="/" aria-label="Study Routine, visão geral">
        <span class="brand-mark" aria-hidden="true">
          <span class="material-symbols-rounded">school</span>
        </span>
        <span>Study Routine</span>
      </RouterLink>
      <nav class="content-navigation" aria-label="Navegação principal">
        <RouterLink to="/">Visão geral</RouterLink>
        <RouterLink to="/content">Conteúdo</RouterLink>
        <RouterLink to="/review">Revisão</RouterLink>
        <RouterLink to="/planning">Planejamento</RouterLink>
        <RouterLink to="/questions">Questões</RouterLink>
        <RouterLink to="/contests">Concursos</RouterLink>
      </nav>
      <div class="account-menu">
        <span class="topbar-note">{{ currentUser?.email }}</span>
        <button
          class="text-button"
          type="button"
          @click="logoutAndReturnToLogin"
        >
          Sair
        </button>
      </div>
    </header>

    <main class="main-content contest-management-page">
      <h1>Gerenciar concursos</h1>
      <p class="page-intro">
        Separe editais, prazos, conteúdos e revisões. Escolha um concurso para
        estudar ou prepare uma nova grade.
      </p>

      <p v-if="pageError" class="form-error" role="alert">{{ pageError }}</p>
      <p v-if="successMessage" class="form-success" role="status">
        {{ successMessage }}
      </p>

      <section class="contest-management-panel">
        <div class="contest-panel-heading">
          <div>
            <h2>Adicionar concurso</h2>
          </div>
        </div>
        <form class="contest-create-form" @submit.prevent="submitCreateContest">
          <label class="filter-field">
            <span>Nome do concurso</span>
            <input
              v-model="newContestName"
              maxlength="120"
              required
              placeholder="Ex.: Edital UFC 2026"
            />
          </label>
          <button class="primary-button" type="submit" :disabled="saving">
            {{ saving ? "Salvando..." : "Criar concurso" }}
          </button>
        </form>
      </section>

      <section class="contest-management-section">
        <div class="contest-panel-heading">
          <div>
            <h2>Concursos cadastrados</h2>
          </div>
          <span v-if="!loading" class="contest-count">
            {{ contests.length }}
            {{ contests.length === 1 ? "concurso" : "concursos" }}
          </span>
        </div>
        <p v-if="loading" class="empty-state">Carregando concursos…</p>
        <p v-else-if="contests.length === 0" class="empty-state">
          Nenhum concurso cadastrado.
        </p>
        <div v-else class="contest-management-grid">
          <article
            v-for="contest in contests"
            :key="contest.id"
            class="contest-management-card"
            :class="{
              'contest-management-card--selected':
                contest.id === selectedContestId,
              'contest-management-card--active': contest.id === activeContestId,
            }"
          >
            <button
              class="contest-card-main"
              type="button"
              :aria-pressed="contest.id === selectedContestId"
              @click="selectContest(contest)"
            >
              <span class="contest-card-title">{{ contest.name }}</span>
              <span class="contest-card-badge">
                {{
                  contest.id === activeContestId ? "Em uso" : "Não selecionado"
                }}
              </span>
              <span class="contest-card-dates">
                Inscrição: {{ formatDate(contest.registrationDeadline) }}
                <span aria-hidden="true">,</span>
                Prova: {{ formatDate(contest.examDate) }}
              </span>
            </button>
            <button
              v-if="contest.id !== activeContestId"
              class="secondary-button contest-activate-button"
              type="button"
              :disabled="saving"
              @click="
                selectContest(contest);
                activateSelectedContest();
              "
            >
              Usar este concurso
            </button>
          </article>
        </div>
      </section>

      <template v-if="selectedContest">
        <section class="contest-management-panel">
          <div class="contest-panel-heading">
            <div>
              <h2>{{ selectedContest.name }}</h2>
            </div>
            <span
              v-if="selectedContest.id === activeContestId"
              class="contest-current-badge"
            >
              Concurso ativo
            </span>
          </div>
          <form
            class="contest-details-form"
            @submit.prevent="saveContestDetails"
          >
            <label class="filter-field">
              <span>Nome</span>
              <input v-model="nameDraft" maxlength="120" required />
            </label>
            <label class="filter-field">
              <span>Prazo de inscrição</span>
              <input v-model="registrationDeadlineDraft" type="date" />
            </label>
            <label class="filter-field">
              <span>Data da prova</span>
              <input v-model="examDateDraft" type="date" />
            </label>
            <div class="contest-form-actions">
              <button
                v-if="selectedContest.id !== activeContestId"
                class="secondary-button"
                type="button"
                :disabled="saving"
                @click="activateSelectedContest"
              >
                Selecionar para estudar
              </button>
              <button class="primary-button" type="submit" :disabled="saving">
                Salvar alterações
              </button>
            </div>
          </form>
        </section>

        <section class="contest-management-panel">
          <div class="contest-panel-heading">
            <div>
              <h2>Importar conteúdo de outro concurso</h2>
            </div>
          </div>
          <p class="contest-panel-description">
            Copia disciplinas, tópicos e materiais. O conteúdo original não é
            alterado e itens com o mesmo nome não são duplicados.
          </p>
          <div class="contest-import-row">
            <label class="filter-field">
              <span>Concurso de origem</span>
              <select
                v-model="sourceContestId"
                :disabled="sourceContests.length === 0"
              >
                <option
                  v-for="contest in sourceContests"
                  :key="contest.id"
                  :value="contest.id"
                >
                  {{ contest.name }}
                </option>
              </select>
            </label>
            <button
              class="secondary-button"
              type="button"
              :disabled="!sourceContestId || importing"
              @click="copyContent"
            >
              Importar conteúdo
            </button>
          </div>
        </section>

        <section class="contest-management-panel">
          <div class="contest-panel-heading">
            <div>
              <h2>Montar conteúdo a partir do edital</h2>
            </div>
          </div>
          <p class="contest-panel-description">
            Cole o conteúdo programático do edital. A IA configurada no worker
            organiza a grade em disciplinas e tópicos; revise a prévia antes de
            importar.
          </p>
          <button
            class="secondary-button"
            type="button"
            :disabled="importing"
            @click="importPresetMatrix"
          >
            Importar matriz UFC
          </button>

          <form
            class="contest-syllabus-form"
            @submit.prevent="generateMatrixPreview"
          >
            <label class="filter-field">
              <span>Grade do edital</span>
              <textarea
                v-model="syllabus"
                maxlength="30000"
                rows="8"
                placeholder="Cole aqui o conteúdo programático do edital..."
              />
            </label>
            <p class="contest-format-hint">
              A geração usa o mesmo provedor configurado no worker (Ollama ou
              Gemini). Confira o resultado, pois a IA pode organizar ou resumir
              itens de forma imperfeita.
            </p>
            <p v-if="matrixError" class="form-error" role="alert">
              {{ matrixError }}
            </p>
            <button
              class="secondary-button"
              type="submit"
              :disabled="generatingMatrix || syllabus.trim().length < 20"
            >
              {{
                generatingMatrix ? "Gerando prévia..." : "Gerar prévia da grade"
              }}
            </button>
          </form>

          <div v-if="matrixPreview" class="contest-matrix-preview">
            <div class="contest-panel-heading">
              <div>
                <h3>Prévia da importação</h3>
                <p class="contest-panel-description">
                  {{ matrixPreview.length }} disciplina(s),
                  {{ previewTopicCount }} tópico(s)
                  <span v-if="matrixModel">, modelo {{ matrixModel }}</span>
                </p>
              </div>
              <button
                class="primary-button"
                type="button"
                :disabled="importing"
                @click="importCustomMatrix"
              >
                {{ importing ? "Importando..." : "Importar grade" }}
              </button>
            </div>
            <ul class="contest-matrix-preview-list">
              <li v-for="subject in matrixPreview" :key="subject.name">
                <strong>{{ subject.name }}</strong>
                <span>{{
                  subject.topics.map((topic) => topic.name).join(", ") ||
                  "Sem tópicos"
                }}</span>
              </li>
            </ul>
          </div>
        </section>

        <div class="contest-delete-row">
          <p>
            A exclusão remove também os dados e o histórico associados a este
            concurso.
          </p>
          <button
            class="danger-button"
            type="button"
            :disabled="saving || contests.length <= 1"
            @click="removeSelectedContest"
          >
            Excluir concurso
          </button>
        </div>
      </template>

    </main>
    <ConfirmDialog />
  </div>
</template>

<style scoped>
h1,
h2,
h3,
h4 {
  overflow-wrap: break-word;
  min-width: 0;
  text-wrap: balance;
}
</style>
