import { afterEach, describe, expect, it, vi } from "vitest";
import {
  currentUser,
  login,
  logout,
  requestApi,
  requestApiStream,
  restoreSession,
} from "./auth";
import { activeContestId } from "./contest-state";

function response(data: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => data,
  } as Response;
}

describe("authentication", () => {
  afterEach(async () => {
    await logout();
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  it("restores a session through the HttpOnly cookie without browser storage", async () => {
    const fetchMock = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        void init;
        if (String(input).endsWith("/api/auth/session")) {
          return response({
            accessToken: "short-lived-access-token",
            user: { id: "user-1", email: "student@example.com" },
          });
        }
        return response({ data: "private" });
      },
    );
    vi.stubGlobal("fetch", fetchMock);

    await expect(restoreSession()).resolves.toBe(true);
    await expect(requestApi("/api/content")).resolves.toEqual({
      data: "private",
    });

    const sessionCall = fetchMock.mock.calls[0];
    expect(sessionCall?.[1]).toMatchObject({
      method: "POST",
      credentials: "include",
    });
    expect(fetchMock.mock.calls[1]?.[1]).toMatchObject({
      credentials: "include",
    });
    expect(
      new Headers(fetchMock.mock.calls[1]?.[1]?.headers).get("authorization"),
    ).toBe("Bearer short-lived-access-token");
    expect(localStorage.length).toBe(0);
    expect(currentUser.value?.email).toBe("student@example.com");
  });

  it("sends credentials when logging in and revokes the server session on logout", async () => {
    const fetchMock = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        void init;
        if (String(input).endsWith("/api/auth/logout")) {
          return response(null, 204);
        }
        return response({
          accessToken: "short-lived-access-token",
          user: { id: "user-1", email: "student@example.com" },
        });
      },
    );
    vi.stubGlobal("fetch", fetchMock);

    await login("student@example.com", "password");
    await logout();

    expect(fetchMock.mock.calls[0]?.[1]).toMatchObject({
      method: "POST",
      credentials: "include",
    });
    expect(String(fetchMock.mock.calls[1]?.[0])).toContain("/api/auth/logout");
    expect(fetchMock.mock.calls[1]?.[1]).toMatchObject({
      method: "POST",
      credentials: "include",
    });
    expect(currentUser.value).toBeNull();
  });

  it("adds the selected contest to authenticated API requests", async () => {
    const fetchMock = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        void input;
        void init;
        return response({ data: "scoped" });
      },
    );
    vi.stubGlobal("fetch", fetchMock);
    await login("student@example.com", "password");
    activeContestId.value = "contest-42";

    await requestApi("/api/content");

    expect(
      new Headers(fetchMock.mock.calls[1]?.[1]?.headers).get("x-contest-id"),
    ).toBe("contest-42");
  });

  it("refreshes an expired access token and retries the original request", async () => {
    const fetchMock = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.endsWith("/api/auth/login")) {
          return response({
            accessToken: "expired-access-token",
            user: { id: "user-1", email: "student@example.com" },
          });
        }
        if (url.endsWith("/api/auth/session")) {
          return response({
            accessToken: "refreshed-access-token",
            user: { id: "user-1", email: "student@example.com" },
          });
        }
        if (url.endsWith("/api/auth/logout")) return response(null, 204);
        if (
          new Headers(init?.headers).get("authorization") ===
          "Bearer expired-access-token"
        ) {
          return response({ error: "Autenticação necessária." }, 401);
        }
        return response({ created: true });
      },
    );
    vi.stubGlobal("fetch", fetchMock);
    await login("student@example.com", "password");

    await expect(
      requestApi("/api/materials", {
        method: "POST",
        body: JSON.stringify({ title: "Flashcards" }),
      }),
    ).resolves.toEqual({ created: true });

    const materialRequests = fetchMock.mock.calls.filter(([input]) =>
      String(input).endsWith("/api/materials"),
    );
    expect(materialRequests).toHaveLength(2);
    expect(
      new Headers(materialRequests[0]?.[1]?.headers).get("authorization"),
    ).toBe("Bearer expired-access-token");
    expect(
      new Headers(materialRequests[1]?.[1]?.headers).get("authorization"),
    ).toBe("Bearer refreshed-access-token");
    expect(materialRequests[1]?.[1]?.body).toBe(
      JSON.stringify({ title: "Flashcards" }),
    );
  });

  it("authenticates and parses incremental API stream events", async () => {
    const fetchMock = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        void init;
        if (String(input).endsWith("/api/auth/session")) {
          return new Response(
            JSON.stringify({
              accessToken: "short-lived-access-token",
              user: { id: "user-1", email: "student@example.com" },
            }),
          );
        }
        return new Response(
          [
            JSON.stringify({ type: "progress", estimatedOutputTokens: 6 }),
            JSON.stringify({ type: "result" }),
          ].join("\n"),
        );
      },
    );
    vi.stubGlobal("fetch", fetchMock);
    await restoreSession();
    const events: unknown[] = [];

    await requestApiStream(
      "/api/topics/topic-1/ai/study-material/stream",
      { method: "POST", body: JSON.stringify({ prompt: "decreto" }) },
      (event) => events.push(event),
    );

    expect(events).toEqual([
      { type: "progress", estimatedOutputTokens: 6 },
      { type: "result" },
    ]);
    expect(
      new Headers(fetchMock.mock.calls[1]?.[1]?.headers).get("authorization"),
    ).toBe("Bearer short-lived-access-token");
    expect(fetchMock.mock.calls[1]?.[1]).toMatchObject({
      credentials: "include",
    });
  });

  it("treats a rejected or expired session cookie as signed out", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => response({ error: "Sessão expirada." }, 401)),
    );

    await expect(restoreSession()).resolves.toBe(false);
    expect(currentUser.value).toBeNull();
  });
});
