import { ref } from "vue";
import { activeContestId, resetActiveContest } from "./contest-state";
import { resetStudyTimer } from "./study-timer";

export interface AuthenticatedUser {
  id: string;
  email: string;
}

interface AuthResponse {
  accessToken: string;
  user: AuthenticatedUser;
}

const apiBaseUrl = import.meta.env.VITE_API_URL || "http://localhost:3000";
const accessToken = ref<string | null>(null);
export const currentUser = ref<AuthenticatedUser | null>(null);
let hasPersistentSession = false;
let sessionRefresh: Promise<boolean> | null = null;

function apiUrl(path: string): URL {
  return new URL(path, apiBaseUrl);
}

async function getErrorMessage(response: Response): Promise<string> {
  const body: unknown = await response.json().catch(() => null);
  if (
    typeof body === "object" &&
    body !== null &&
    "error" in body &&
    typeof body.error === "string"
  ) {
    return body.error;
  }
  return "Não foi possível concluir a operação. Tente novamente.";
}

async function authenticate(
  path: string,
  payload: Record<string, string>,
): Promise<void> {
  const response = await fetch(apiUrl(path), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
    credentials: "include",
  });
  if (!response.ok) throw new Error(await getErrorMessage(response));

  const result = (await response.json()) as AuthResponse;
  accessToken.value = result.accessToken;
  resetActiveContest();
  currentUser.value = result.user;
  hasPersistentSession = true;
}

export function login(email: string, password: string): Promise<void> {
  return authenticate("/api/auth/login", { email, password });
}

export function register(
  email: string,
  password: string,
  inviteCode: string,
): Promise<void> {
  return authenticate("/api/auth/register", { email, password, inviteCode });
}

export async function logout(): Promise<void> {
  const shouldEndServerSession = hasPersistentSession;
  hasPersistentSession = false;
  accessToken.value = null;
  resetActiveContest();
  currentUser.value = null;
  resetStudyTimer();

  if (!shouldEndServerSession) return;

  const response = await fetch(apiUrl("/api/auth/logout"), {
    method: "POST",
    credentials: "include",
  });
  if (!response.ok) throw new Error(await getErrorMessage(response));
}

export async function requestApi<T>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const response = await sendApiRequest(path, init);
  if (!response.ok) throw new Error(await getErrorMessage(response));
  return (await response.json()) as T;
}

export async function requestApiStream(
  path: string,
  init: RequestInit,
  onEvent: (event: unknown) => void,
): Promise<void> {
  const response = await sendApiRequest(path, init);
  if (!response.ok) throw new Error(await getErrorMessage(response));
  if (!response.body) {
    throw new Error("A API não iniciou a transmissão da geração.");
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  const processLine = (line: string): void => {
    if (!line.trim()) return;
    let event: unknown;
    try {
      event = JSON.parse(line) as unknown;
    } catch {
      throw new Error("A API transmitiu um evento de geração inválido.");
    }
    onEvent(event);
  };

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) processLine(line);
    }
    buffer += decoder.decode();
    processLine(buffer);
  } finally {
    reader.releaseLock();
  }
}

async function sendApiRequest(
  path: string,
  init: RequestInit,
): Promise<Response> {
  const send = (): Promise<Response> => {
    const headers = new Headers(init.headers);
    if (accessToken.value) {
      headers.set("authorization", `Bearer ${accessToken.value}`);
    }
    if (activeContestId.value) {
      headers.set("x-contest-id", activeContestId.value);
    }
    if (init.body !== undefined && !headers.has("content-type")) {
      headers.set("content-type", "application/json");
    }
    return fetch(apiUrl(path), {
      ...init,
      headers,
      credentials: "include",
    });
  };

  const response = await send();
  if (response.status !== 401 || !(await refreshSessionFromCookie())) {
    return response;
  }
  return send();
}

async function refreshSessionFromCookie(): Promise<boolean> {
  if (sessionRefresh) return sessionRefresh;

  sessionRefresh = (async () => {
    try {
      const response = await fetch(apiUrl("/api/auth/session"), {
        method: "POST",
        credentials: "include",
      });
      if (response.status === 401) {
        accessToken.value = null;
        resetActiveContest();
        currentUser.value = null;
        hasPersistentSession = false;
        return false;
      }
      if (!response.ok) throw new Error(await getErrorMessage(response));

      const result = (await response.json()) as AuthResponse;
      accessToken.value = result.accessToken;
      resetActiveContest();
      currentUser.value = result.user;
      hasPersistentSession = true;
      return true;
    } catch (error) {
      accessToken.value = null;
      resetActiveContest();
      currentUser.value = null;
      hasPersistentSession = false;
      console.error("Não foi possível restaurar a sessão.", error);
      return false;
    }
  })().finally(() => {
    sessionRefresh = null;
  });
  return sessionRefresh;
}

export async function restoreSession(): Promise<boolean> {
  if (currentUser.value && accessToken.value) return true;
  return refreshSessionFromCookie();
}
