import { requestApi } from "./auth";
import { activeContestId } from "./contest-state";

export interface Contest {
  id: string;
  name: string;
  createdAt: string;
  registrationDeadline: string | null;
  examDate: string | null;
}

export interface ContestMatrixSubject {
  name: string;
  description: string;
  topics: {
    name: string;
    description: string;
    estimatedMinutes: number;
  }[];
}

export interface ContestImportResult {
  subjectsCreated: number;
  topicsCreated: number;
  materialsCreated: number;
}

export interface GeneratedContestMatrix {
  subjects: ContestMatrixSubject[];
  model: string;
}

export interface ContestList {
  contests: Contest[];
  activeContestId: string;
}

export async function loadContests(): Promise<ContestList> {
  const result = await requestApi<unknown>("/api/contests");
  if (
    typeof result !== "object" ||
    result === null ||
    !("contests" in result) ||
    !Array.isArray(result.contests) ||
    !("activeContestId" in result) ||
    typeof result.activeContestId !== "string" ||
    result.contests.some(
      (contest) =>
        typeof contest !== "object" ||
        contest === null ||
        !("id" in contest) ||
        typeof contest.id !== "string" ||
        !("name" in contest) ||
        typeof contest.name !== "string" ||
        !("createdAt" in contest) ||
        typeof contest.createdAt !== "string" ||
        !("registrationDeadline" in contest) ||
        (contest.registrationDeadline !== null &&
          typeof contest.registrationDeadline !== "string") ||
        !("examDate" in contest) ||
        (contest.examDate !== null && typeof contest.examDate !== "string"),
    )
  ) {
    throw new Error("A API retornou uma lista de concursos inválida.");
  }
  const contestList = result as ContestList;
  activeContestId.value = contestList.activeContestId;
  return contestList;
}

export async function createContest(name: string): Promise<Contest> {
  return requestApi<Contest>("/api/contests", {
    method: "POST",
    body: JSON.stringify({ name }),
  });
}

export async function updateContest(
  contestId: string,
  input: {
    name: string;
    registrationDeadline: string | null;
    examDate: string | null;
  },
): Promise<Contest> {
  return requestApi<Contest>(`/api/contests/${encodeURIComponent(contestId)}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export async function deleteContest(
  contestId: string,
): Promise<{ deleted: true }> {
  return requestApi(`/api/contests/${encodeURIComponent(contestId)}`, {
    method: "DELETE",
  });
}

export async function importContestContent(
  targetContestId: string,
  sourceContestId: string,
): Promise<ContestImportResult> {
  return requestApi(
    `/api/contests/${encodeURIComponent(targetContestId)}/import-content`,
    {
      method: "POST",
      body: JSON.stringify({ sourceContestId }),
    },
  );
}

export async function importContestMatrix(
  contestId: string,
  subjects: ContestMatrixSubject[],
): Promise<
  ContestImportResult & { subjectsInMatrix: number; topicsInMatrix: number }
> {
  return requestApi(
    `/api/contests/${encodeURIComponent(contestId)}/import-matrix`,
    {
      method: "POST",
      body: JSON.stringify({ subjects }),
    },
  );
}

export async function generateContestMatrix(
  contestId: string,
  syllabus: string,
): Promise<GeneratedContestMatrix> {
  const result = await requestApi<unknown>(
    `/api/contests/${encodeURIComponent(contestId)}/generate-matrix`,
    {
      method: "POST",
      body: JSON.stringify({ syllabus }),
    },
  );
  if (
    !isRecord(result) ||
    typeof result.model !== "string" ||
    !Array.isArray(result.subjects) ||
    result.subjects.length === 0 ||
    !result.subjects.every(isContestMatrixSubject)
  ) {
    throw new Error("A API retornou uma prévia de matriz inválida.");
  }
  return {
    model: result.model,
    subjects: result.subjects,
  };
}

export async function importUfcMatrix(
  contestId: string,
): Promise<
  ContestImportResult & { subjectsInMatrix: number; topicsInMatrix: number }
> {
  return requestApi(
    `/api/contests/${encodeURIComponent(contestId)}/import-ufc-matrix`,
    { method: "POST" },
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isContestMatrixSubject(value: unknown): value is ContestMatrixSubject {
  return (
    isRecord(value) &&
    typeof value.name === "string" &&
    typeof value.description === "string" &&
    Array.isArray(value.topics) &&
    value.topics.every(
      (topic) =>
        isRecord(topic) &&
        typeof topic.name === "string" &&
        typeof topic.description === "string" &&
        typeof topic.estimatedMinutes === "number" &&
        Number.isInteger(topic.estimatedMinutes),
    )
  );
}

export async function activateContest(contestId: string): Promise<void> {
  const result = await requestApi<{ activeContestId: string }>(
    "/api/contests/active",
    {
      method: "PATCH",
      body: JSON.stringify({ contestId }),
    },
  );
  activeContestId.value = result.activeContestId;
}
