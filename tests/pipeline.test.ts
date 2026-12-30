import Anthropic from "@anthropic-ai/sdk";
import { describe, expect, it } from "vitest";
import type { RecipeModel, Reply } from "../src/core/claude";
import type { Fault } from "../src/core/faults";
import type { ModelId } from "../src/core/models";
import { parseRecipe } from "../src/core/pipeline";
import type { Extraction, Ingredient, Repair, Servings } from "../src/core/schema";
import { ingredient, servings } from "./helpers";

const RECIPE = "2 lbs ground beef, 1 onion diced, zest of 1 lemon plus the juice. Serves 4.";
const BEEF = ingredient();
const ONION = ingredient({ index: 1, name: "onion", amount: 1, unit: null, source_text: "1 onion diced" });
const FOUR = servings({ value: 4, source_text: "Serves 4" });

const usage = { input: 1000, output: 1000, cacheRead: 0, cacheWrite: 0 }; // $0.012
const reply = <T>(data: T | null, stopReason = "end_turn"): Reply<T> => ({ data, stopReason, usage });
const extraction = (ingredients: Ingredient[], s: Servings = FOUR) => reply<Extraction>({ ingredients, servings: s, not_ingredients: [] });
const repair = (over: Partial<Repair>) => reply<Repair>({ fixes: [], merged_away: [], servings: null, ...over });

/** Plays back replies in order and records what it was asked. */
function script(replies: (Reply<Extraction> | Reply<Repair> | Error)[], maxCost = 0.01, id: ModelId = "claude-sonnet-5-6") {
  const calls: { kind: string; input: unknown }[] = [];
  const next = (kind: string, input: unknown) => {
    calls.push({ kind, input });
    const r = replies.shift();
    if (!r) throw new Error("the script has no more replies");
    if (r instanceof Error) throw r;
    return r;
  };
  const model: RecipeModel = {
    id,
    extract: async (_, errors) => next("extract", errors) as Reply<Extraction>,
    repair: async (_, items) => next("repair", items) as Reply<Repair>,
    maxCost: { extract: () => maxCost, repair: () => maxCost },
  };
  return { model, calls };
}

const run = (model: RecipeModel, over: { fault?: Fault; maxUsd?: number } = {}) =>
  parseRecipe(RECIPE, { model, maxUsd: 1, log: () => {}, ...over });

describe("retry loop", () => {
  it("makes one call when everything passes", async () => {
    const { model, calls } = script([extraction([BEEF, ONION])]);
    const result = await run(model);
    expect(calls).toHaveLength(1);
    expect(result.ingredients.map((i) => i.status)).toEqual(["ok", "ok"]);
    expect(result.needsLook).toEqual([]);
    expect(result.totalUsd).toBeCloseTo(0.012);
  });

  it("accepts a worded fraction on the first try", async () => {
    const text = "two and a half cups cooked rice";
    const rice = ingredient({ name: "rice", amount: 2.5, unit: "cup", source_text: text });
    const { model, calls } = script([extraction([rice], servings())]);
    const result = await parseRecipe(text, { model, maxUsd: 1, log: () => {} });
    expect(calls).toHaveLength(1);
    expect(result.needsLook).toEqual([]);
  });

  it("sends back only the failing entry, with the checker's own words", async () => {
    const { model, calls } = script([extraction([{ ...BEEF, unit: "smidgen" }, ONION]), repair({ fixes: [BEEF] })]);
    const result = await run(model);
    expect(calls[1]).toMatchObject({ kind: "repair", input: [{ target: 0, errors: [expect.stringContaining("smidgen")] }] });
    expect(calls[1].input).toHaveLength(1);
    expect(result.ingredients.map((i) => [i.name, i.status, i.passedOn])).toEqual([
      ["ground beef", "fixed_on_retry", 2],
      ["onion", "ok", 1],
    ]);
    expect(result.attempts.map((a) => a.errorsAfter.length)).toEqual([1, 0]);
  });

  it("stops after two retries and lists the entry for a person", async () => {
    const bad = { ...BEEF, unit: "smidgen" };
    const { model, calls } = script([extraction([bad, ONION]), repair({ fixes: [bad] }), repair({ fixes: [bad] })]);
    const result = await run(model);
    expect(calls).toHaveLength(3);
    expect(result.needsLook).toMatchObject([{ target: 0, attempts: 3, reason: "checker", last: { unit: "smidgen" } }]);
    expect(result.ingredients.map((i) => i.name)).toEqual(["onion"]);
    expect(result.totalUsd).toBeCloseTo(0.036);
  });

  it("repairs a dropped upper bound without rereading the ingredients", async () => {
    const source_text = "Serves 4-6";
    const range = servings({ value: 4, max: 6, source_text });
    const { model } = script([extraction([BEEF], { ...range, max: null }), repair({ servings: range })]);
    const result = await parseRecipe("2 lbs ground beef. Serves 4-6.", { model, maxUsd: 1, log: () => {} });
    expect(result.servings).toEqual(range);
    expect(result.ingredients[0].passedOn).toBe(1);
    expect(result.attempts[1].errorsSent).toMatchObject([{ target: "servings", failures: [{ rule: "SERVINGS_SOURCE" }] }]);
    expect(result.needsLook).toEqual([]);
  });

  it("retries guessed servings, then treats them as unknown", async () => {
    const guess = servings({ value: 6, source_text: null });
    const { model } = script([extraction([BEEF], guess), repair({ servings: guess }), repair({ servings: guess })]);
    const result = await run(model);
    expect(result.needsLook).toMatchObject([{ target: "servings" }]);
    expect(result.servings.value).toBeNull();
  });

  it("ignores entries it did not ask for and notices missing ones", async () => {
    const { model } = script([
      extraction([{ ...BEEF, amount: 9 }, ONION]),
      repair({ fixes: [{ ...ONION, name: "shallot" }] }),
      repair({ fixes: [BEEF] }),
    ]);
    const result = await run(model);
    expect(result.ingredients.map((i) => i.name)).toEqual(["ground beef", "onion"]);
    expect(result.attempts[1].errorsAfter[0].failures.map((f) => f.rule)).toContain("NOT_RETURNED");
  });
});

describe("duplicates", () => {
  const source_text = "salt and pepper to taste";
  const salt = ingredient({ name: "salt", amount: null, unit: null, note: "to taste", source_text });
  const pepper = { ...salt, index: 1, name: "pepper" };

  it("accepts both seasonings on the first try and keeps the shared instruction", async () => {
    const { model, calls } = script([extraction([salt, pepper], servings())]);
    const result = await parseRecipe(source_text, { model, maxUsd: 1, log: () => {} });
    expect(calls).toHaveLength(1);
    expect(result.ingredients).toMatchObject([salt, pepper]);
    expect(result.needsLook).toEqual([]);
  });

  it("retries only parsley when the seasonings share a quote", async () => {
    const parsley = ingredient({ index: 2, name: "parsley", amount: null, unit: "handful", source_text: "a handful of parsley" });
    const { model, calls } = script([
      extraction([salt, pepper, parsley], servings()),
      repair({ fixes: [{ ...parsley, amount: 1 }] }),
    ]);
    const result = await parseRecipe(source_text + ", " + parsley.source_text, { model, maxUsd: 1, log: () => {} });
    expect(calls[1]).toMatchObject({ kind: "repair", input: [{ target: 2 }] });
    expect(result.ingredients.map((i) => [i.name, i.passedOn])).toEqual([["salt", 1], ["pepper", 1], ["parsley", 2]]);
    expect(result.needsLook).toEqual([]);
  });

  it("does not let a repair merge pepper into salt when only the amount failed", async () => {
    const { model } = script([
      extraction([salt, { ...pepper, amount: 2 }], servings()),
      repair({ merged_away: [1] }),
      repair({ fixes: [pepper] }),
    ]);
    const result = await parseRecipe(source_text, { model, maxUsd: 1, log: () => {} });
    expect(result.attempts[1].notes).toContain("refused to drop entry 1 (pepper)");
    expect(result.ingredients).toMatchObject([salt, pepper]);
  });

  const zest = ingredient({ index: 0, name: "lemon zest", amount: 1, unit: null, source_text: "zest of 1 lemon plus the juice" });
  const juice = { ...zest, index: 1, name: "lemon juice" };
  it("lets the model merge two entries into one", async () => {
    const { model } = script([extraction([zest, juice]), repair({ fixes: [{ ...zest, name: "lemon" }], merged_away: [1] })]);
    const result = await run(model);
    expect(result.ingredients.map((i) => i.name)).toEqual(["lemon"]);
    expect(result.needsLook).toEqual([]);
  });
  it("does not let the model drop an entry that has no duplicate", async () => {
    const { model } = script([extraction([{ ...BEEF, amount: 9 }]), repair({ merged_away: [0] }), repair({ merged_away: [0] })]);
    expect((await run(model)).needsLook).toHaveLength(1);
  });
});

describe("unusable replies", () => {
  it("reads the whole recipe again after a cut-off or empty answer", async () => {
    const { model, calls } = script([reply<Extraction>(null, "max_tokens"), extraction([]), extraction([BEEF])]);
    const result = await run(model);
    expect(calls.map((c) => c.kind)).toEqual(["extract", "extract", "extract"]);
    expect(result.ingredients).toHaveLength(1);
    expect(result.attempts.map((a) => a.stopReason)).toEqual(["max_tokens", "end_turn", "end_turn"]);
  });
  it("does not retry a refusal", async () => {
    const { model, calls } = script([reply<Extraction>(null, "refusal")]);
    expect((await run(model)).needsLook).toMatchObject([{ target: "recipe", reason: "refusal" }]);
    expect(calls).toHaveLength(1);
  });
  it("keeps what passed when a retry cannot reach the API", async () => {
    const { model } = script([extraction([{ ...BEEF, unit: "smidgen" }, ONION]), new Anthropic.APIConnectionError({ message: "offline" })]);
    const result = await run(model);
    expect(result.ingredients.map((i) => i.name)).toEqual(["onion"]);
    expect(result.needsLook).toMatchObject([{ target: 0, reason: "api_error" }]);
  });
  it("reports an API error on the first call to the caller", async () => {
    const { model } = script([new Anthropic.APIConnectionError({ message: "offline" })]);
    await expect(run(model)).rejects.toThrow("offline");
  });
});

describe("spend cap", () => {
  it("does not start a call that could pass the cap", async () => {
    const { model, calls } = script([extraction([{ ...BEEF, unit: "smidgen" }])], 0.02);
    const result = await run(model, { maxUsd: 0.03 });
    expect(calls).toHaveLength(1);
    expect(result.needsLook).toMatchObject([{ target: 0, reason: "budget" }]);
  });
  it("makes no call at all when the cap is below one call", async () => {
    const { model, calls } = script([], 0.02);
    expect((await run(model, { maxUsd: 0.001 })).needsLook).toMatchObject([{ target: "recipe", reason: "budget" }]);
    expect(calls).toHaveLength(0);
  });
});

describe("choice of model", () => {
  it("charges the price of the model that ran, and names it in the result", async () => {
    const { model } = script([extraction([BEEF, ONION])], 0.01, "claude-haiku-5-5");
    const result = await run(model);
    expect(result.model).toBe("claude-haiku-5-5");
    expect(result.totalUsd).toBeCloseTo(0.0006, 10);
  });
});

describe("injected faults", () => {
  it("damages only the first answer, and says so in the log", async () => {
    for (const fault of ["unit", "amount", "quote"] as const) {
      const { model } = script([extraction([BEEF, ONION]), repair({ fixes: [BEEF] })]);
      const result = await run(model, { fault });
      expect(result.ingredients[0].status).toBe("fixed_on_retry");
      expect(result.attempts.map((a) => a.faultInjected)).toEqual([fault, null]);
    }
  });
  it("can damage every answer", async () => {
    const { model } = script([extraction([BEEF]), repair({ fixes: [BEEF] }), repair({ fixes: [BEEF] })]);
    expect((await run(model, { fault: "always" })).needsLook).toHaveLength(1);
  });
});
