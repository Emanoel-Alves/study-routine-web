import { afterEach, describe, expect, it, vi } from "vitest";
import {
  activeStudyTimer,
  discardStudyTimerForDifferentUser,
  getTimedStudySession,
  pauseStudyTimer,
  resetStudyTimer,
  restoreStudyTimer,
  resumeStudyTimer,
  startStudyTimer,
  studyTimerPersistenceError,
} from "./study-timer";

describe("study timer", () => {
  afterEach(() => {
    resetStudyTimer();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("pauses and resumes elapsed time without rounding seconds up to minutes", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-09T12:00:00Z"));
    startStudyTimer("topic-1", "user-1");

    vi.advanceTimersByTime(65_000);
    expect(getTimedStudySession()).toEqual({
      topicId: "topic-1",
      elapsedSeconds: 65,
      durationMinutes: 1,
      durationSeconds: 65,
    });

    pauseStudyTimer();
    vi.advanceTimersByTime(30_000);
    expect(activeStudyTimer.elapsedSeconds).toBe(65);

    resumeStudyTimer();
    vi.advanceTimersByTime(10_000);
    expect(getTimedStudySession()).toEqual({
      topicId: "topic-1",
      elapsedSeconds: 75,
      durationMinutes: 1,
      durationSeconds: 75,
    });
  });

  it("keeps a short session below one whole minute", () => {
    vi.useFakeTimers();
    startStudyTimer("topic-1", "user-1");

    vi.advanceTimersByTime(5_000);

    expect(getTimedStudySession()).toEqual({
      topicId: "topic-1",
      elapsedSeconds: 5,
      durationMinutes: 0,
      durationSeconds: 5,
    });
  });

  it("does not allow two topics to run at once", () => {
    vi.useFakeTimers();
    startStudyTimer("topic-1", "user-1");

    expect(() => startStudyTimer("topic-2", "user-1")).toThrow(
      "Finalize ou pause o cronômetro atual antes de iniciar outro.",
    );
    expect(activeStudyTimer.topicId).toBe("topic-1");
  });

  it("saves immediately and checkpoints every five seconds", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-09T12:00:00Z"));
    startStudyTimer("topic-1", "user-1");

    const key = "study-routine-active-timer-v1";
    const initial = JSON.parse(localStorage.getItem(key) ?? "null");
    expect(initial).toMatchObject({
      topicId: "topic-1",
      userId: "user-1",
      elapsedMilliseconds: 0,
      isRunning: true,
    });

    vi.advanceTimersByTime(4_999);
    expect(JSON.parse(localStorage.getItem(key) ?? "null").savedAt).toBe(
      initial.savedAt,
    );

    vi.advanceTimersByTime(1);
    expect(JSON.parse(localStorage.getItem(key) ?? "null")).toMatchObject({
      elapsedMilliseconds: 5_000,
      savedAt: Date.now(),
    });
  });

  it("restores a running timer and includes time since its last checkpoint", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-09T12:00:00Z"));
    startStudyTimer("topic-1", "user-1");
    vi.advanceTimersByTime(5_000);

    activeStudyTimer.topicId = null;
    activeStudyTimer.userId = null;
    activeStudyTimer.elapsedSeconds = 0;
    activeStudyTimer.isRunning = false;
    vi.advanceTimersByTime(3_000);

    restoreStudyTimer();

    expect(activeStudyTimer).toMatchObject({
      topicId: "topic-1",
      userId: "user-1",
      elapsedSeconds: 8,
      isRunning: true,
    });
  });

  it("discards the saved timer when another user signs in", () => {
    vi.useFakeTimers();
    startStudyTimer("topic-1", "user-1");

    discardStudyTimerForDifferentUser("user-2");

    expect(activeStudyTimer.topicId).toBeNull();
    expect(localStorage.getItem("study-routine-active-timer-v1")).toBeNull();
  });

  it("reports when local checkpoint storage fails", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("storage unavailable");
    });
    vi.spyOn(console, "error").mockImplementation(() => {});

    startStudyTimer("topic-1", "user-1");

    expect(studyTimerPersistenceError.value).toBe(
      "Não foi possível salvar automaticamente o cronômetro neste dispositivo.",
    );
  });
});
