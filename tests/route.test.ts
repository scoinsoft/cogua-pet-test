import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { POST } from "../src/app/api/parse/route";
import { ingredient, servings } from "./helpers";

// Only the network is faked, so this covers the route, the retry and the SDK call.
const asked: string[] = [];

beforeEach(() => {
  asked.length = 0;
  vi.stubEnv("ANTHROPIC_API_KEY", "test");
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.stubGlobal("fetch", async (_url: unknown, init: RequestInit) => {
    asked.push(JSON.parse(String(init.body)).model);
    const answer =
      asked.length === 1
        ? { ingredients: [ingredient({ unit: "smidgen" })], servings: servings(), not_ingredients: [] }
        : { fixes: [ingredient()], merged_away: [], servings: null };
    return Response.json({
      type: "message",
      role: "assistant",
      stop_reason: "end_turn",
      content: [{ type: "text", text: JSON.stringify(answer) }],
      usage: { input_tokens: 100, output_tokens: 100 },
    });
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const post = (body: object) =>
  POST(new Request("http://localhost/api/parse", { method: "POST", body: JSON.stringify({ recipe: "2 lbs ground beef", ...body }) }));

it.each(["claude-sonnet-5-6", "claude-haiku-5-5"])("uses %s for the first call and the retry", async (model) => {
  const result = await (await post({ model })).json();
  expect(asked).toEqual([model, model]);
  expect(result).toMatchObject({ model, needsLook: [], ingredients: [{ status: "fixed_on_retry" }] });
});

it("uses Sonnet when no model is given", async () => {
  await post({});
  expect(asked[0]).toBe("claude-sonnet-5-6");
});

it("ignores a planted error in production", async () => {
  vi.stubEnv("NODE_ENV", "production");
  const result = await (await post({ fault: "always" })).json();
  expect(asked).toHaveLength(2);
  expect(result.attempts.map((a: { faultInjected: string | null }) => a.faultInjected)).toEqual([null, null]);
  expect(result.needsLook).toEqual([]);
});

it("plants the error outside production", async () => {
  const result = await (await post({ fault: "always" })).json();
  expect(asked).toHaveLength(3);
  expect(result.needsLook).toHaveLength(1);
});

it("refuses an unknown planted error, without calling the API", async () => {
  expect((await post({ fault: "nope" })).status).toBe(400);
  expect(asked).toEqual([]);
});

it("refuses a model that is not on the list, without calling the API", async () => {
  expect((await post({ model: "claude-opus-5-6" })).status).toBe(400);
  expect(asked).toEqual([]);
});
