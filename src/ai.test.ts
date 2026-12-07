import { describe, expect, it, vi } from "vitest";
import { requestApiStream } from "./auth";
import { generateTopicQuestions } from "./ai";

vi.mock("./auth", () => ({
  requestApi: vi.fn(),
  requestApiStream: vi.fn(),
}));

describe("topic question generation", () => {
  it("accepts a result where every generated question was a duplicate", async () => {
    vi.mocked(requestApiStream).mockImplementation(
      async (_path, _init, onEvent) => {
        onEvent({
          type: "result",
          result: {
            questions: [],
            duplicatesSkipped: 3,
            sources: [],
            usage: { promptTokens: 25, outputTokens: 7, totalTokens: 32 },
          },
        });
      },
    );

    await expect(
      generateTopicQuestions("topic-1", "ETL e ELT"),
    ).resolves.toMatchObject({
      questions: [],
      duplicatesSkipped: 3,
    });
  });
});
