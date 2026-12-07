import { reactive, ref } from "vue";

interface ActiveStudyTimer {
  topicId: string | null;
  userId: string | null;
  elapsedSeconds: number;
  isRunning: boolean;
}

interface PersistedStudyTimer {
  version: 1;
  topicId: string;
  userId: string;
  elapsedMilliseconds: number;
  isRunning: boolean;
  savedAt: number;
}

const storageKey = "study-routine-active-timer-v1";
const autosaveIntervalMs = 5_000;

export const activeStudyTimer = reactive<ActiveStudyTimer>({
  topicId: null,
  userId: null,
  elapsedSeconds: 0,
  isRunning: false,
});
export const focusTimerOpen = ref(false);
export const studyTimerPersistenceError = ref("");

let accumulatedMilliseconds = 0;
let segmentStartedAt: number | null = null;
let ticker: ReturnType<typeof setInterval> | null = null;
let autosaveTicker: ReturnType<typeof setInterval> | null = null;

function updateElapsedTime(now = Date.now()): void {
  const currentSegment =
    segmentStartedAt === null ? 0 : Math.max(0, now - segmentStartedAt);
  activeStudyTimer.elapsedSeconds = Math.floor(
    (accumulatedMilliseconds + currentSegment) / 1000,
  );
}

function reportPersistenceError(error: unknown): void {
  const message =
    "Não foi possível salvar automaticamente o cronômetro neste dispositivo.";
  if (studyTimerPersistenceError.value !== message) {
    console.error(message, error);
    studyTimerPersistenceError.value = message;
  }
}

function getStorage(): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch (error) {
    reportPersistenceError(error);
    return null;
  }
}

function persistCheckpoint(now = Date.now()): void {
  const { topicId, userId } = activeStudyTimer;
  const storage = getStorage();
  if (!topicId || !userId || !storage) return;

  updateElapsedTime(now);
  const currentSegment =
    segmentStartedAt === null ? 0 : Math.max(0, now - segmentStartedAt);
  const checkpoint: PersistedStudyTimer = {
    version: 1,
    topicId,
    userId,
    elapsedMilliseconds: accumulatedMilliseconds + currentSegment,
    isRunning: activeStudyTimer.isRunning,
    savedAt: now,
  };

  try {
    storage.setItem(storageKey, JSON.stringify(checkpoint));
    studyTimerPersistenceError.value = "";
  } catch (error) {
    reportPersistenceError(error);
  }
}

function clearCheckpoint(): void {
  const storage = getStorage();
  if (!storage) return;

  try {
    storage.removeItem(storageKey);
    studyTimerPersistenceError.value = "";
  } catch (error) {
    reportPersistenceError(error);
  }
}

function stopTicker(): void {
  if (ticker !== null) {
    clearInterval(ticker);
    ticker = null;
  }
  if (autosaveTicker !== null) {
    clearInterval(autosaveTicker);
    autosaveTicker = null;
  }
}

function startTicker(): void {
  stopTicker();
  ticker = setInterval(updateElapsedTime, 1000);
  autosaveTicker = setInterval(persistCheckpoint, autosaveIntervalMs);
}

function isPersistedStudyTimer(value: unknown): value is PersistedStudyTimer {
  if (typeof value !== "object" || value === null) return false;
  const checkpoint = value as Record<string, unknown>;
  return (
    checkpoint.version === 1 &&
    typeof checkpoint.topicId === "string" &&
    checkpoint.topicId.length > 0 &&
    typeof checkpoint.userId === "string" &&
    checkpoint.userId.length > 0 &&
    typeof checkpoint.elapsedMilliseconds === "number" &&
    Number.isFinite(checkpoint.elapsedMilliseconds) &&
    checkpoint.elapsedMilliseconds >= 0 &&
    typeof checkpoint.isRunning === "boolean" &&
    typeof checkpoint.savedAt === "number" &&
    Number.isFinite(checkpoint.savedAt)
  );
}

export function restoreStudyTimer(): void {
  if (activeStudyTimer.topicId !== null) return;
  const storage = getStorage();
  if (!storage) return;

  let serialized: string | null;
  try {
    serialized = storage.getItem(storageKey);
  } catch (error) {
    reportPersistenceError(error);
    return;
  }
  if (!serialized) return;

  let parsed: unknown;
  try {
    parsed = JSON.parse(serialized) as unknown;
  } catch (error) {
    reportPersistenceError(error);
    clearCheckpoint();
    return;
  }
  if (!isPersistedStudyTimer(parsed)) {
    reportPersistenceError(new Error("O checkpoint salvo está inválido."));
    clearCheckpoint();
    return;
  }

  const now = Date.now();
  accumulatedMilliseconds =
    parsed.elapsedMilliseconds +
    (parsed.isRunning ? Math.max(0, now - parsed.savedAt) : 0);
  activeStudyTimer.topicId = parsed.topicId;
  activeStudyTimer.userId = parsed.userId;
  activeStudyTimer.isRunning = parsed.isRunning;
  segmentStartedAt = parsed.isRunning ? now : null;
  updateElapsedTime(now);

  if (activeStudyTimer.isRunning) startTicker();
  persistCheckpoint(now);
}

export function startStudyTimer(topicId: string, userId: string): void {
  if (!topicId || !userId) {
    throw new Error("É necessário identificar o tópico e o usuário.");
  }

  if (
    activeStudyTimer.topicId !== null &&
    (activeStudyTimer.topicId !== topicId || activeStudyTimer.userId !== userId)
  ) {
    throw new Error(
      "Finalize ou pause o cronômetro atual antes de iniciar outro.",
    );
  }

  if (activeStudyTimer.topicId === topicId) {
    resumeStudyTimer();
    return;
  }

  activeStudyTimer.topicId = topicId;
  activeStudyTimer.userId = userId;
  activeStudyTimer.elapsedSeconds = 0;
  activeStudyTimer.isRunning = true;
  accumulatedMilliseconds = 0;
  segmentStartedAt = Date.now();
  persistCheckpoint();
  startTicker();
}

export function pauseStudyTimer(): void {
  if (activeStudyTimer.topicId === null || !activeStudyTimer.isRunning) return;

  const now = Date.now();
  updateElapsedTime(now);
  if (segmentStartedAt !== null) {
    accumulatedMilliseconds += Math.max(0, now - segmentStartedAt);
  }
  segmentStartedAt = null;
  activeStudyTimer.isRunning = false;
  stopTicker();
  persistCheckpoint(now);
}

export function resumeStudyTimer(): void {
  if (activeStudyTimer.topicId === null || activeStudyTimer.isRunning) return;

  segmentStartedAt = Date.now();
  activeStudyTimer.isRunning = true;
  persistCheckpoint();
  startTicker();
}

export function discardStudyTimerForDifferentUser(userId: string): void {
  if (activeStudyTimer.topicId !== null && activeStudyTimer.userId !== userId) {
    resetStudyTimer();
  }
}

export function getTimedStudySession(): {
  topicId: string;
  durationMinutes: number;
  durationSeconds: number;
  elapsedSeconds: number;
} | null {
  if (activeStudyTimer.topicId === null) return null;

  if (activeStudyTimer.isRunning) updateElapsedTime();
  return {
    topicId: activeStudyTimer.topicId,
    elapsedSeconds: activeStudyTimer.elapsedSeconds,
    durationMinutes: Math.floor(activeStudyTimer.elapsedSeconds / 60),
    durationSeconds: activeStudyTimer.elapsedSeconds,
  };
}

export function resetStudyTimer(): void {
  stopTicker();
  activeStudyTimer.topicId = null;
  activeStudyTimer.userId = null;
  activeStudyTimer.elapsedSeconds = 0;
  activeStudyTimer.isRunning = false;
  focusTimerOpen.value = false;
  accumulatedMilliseconds = 0;
  segmentStartedAt = null;
  clearCheckpoint();
}

if (typeof window !== "undefined") {
  window.addEventListener("pagehide", () => persistCheckpoint());
}

restoreStudyTimer();
