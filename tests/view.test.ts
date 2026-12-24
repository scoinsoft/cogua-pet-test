import { describe, expect, it } from "vitest";
import {
  checksOf, isInRecipe, letterAt, outcomeText, parseCount, pastFailures, plantedText, rowsOf, scaledText, segmentsOf, servingsMode, targetName, tokenStats, unitLabel, type PassedRow,
} from "../src/app/view";
import type { AttemptLog, CheckedIngredient, NeedsLook, ParseResult, RuleId, Target } from "../src/core/schema";
import { ingredient, servings } from "./helpers";

const passed = (index: number, over: Partial<CheckedIngredient> = {}): CheckedIngredient => ({
  ...ingredient({ index }), status: "ok", passedOn: 1, warnings: [], ...over,
});
const errors = (target: Target, rule: RuleId = "UNIT_UNKNOWN") => ({ target, failures: [{ rule, severity: "error" as const, message: rule }] });
const attempt = (n: number, errorsAfter: AttemptLog["errorsAfter"] = [], over: Partial<AttemptLog> = {}): AttemptLog => ({
  attempt: n, kind: n === 1 ? "extract" : "repair", stopReason: "end_turn", errorsSent: [], errorsAfter, notes: [],
  usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, costUsd: 0, ms: 0, faultInjected: null, ...over,
});
const look = (target: Target, last: NeedsLook["last"]): NeedsLook => ({ target, last, failures: errors(target).failures, attempts: 3, reason: "checker" });
const result = (over: Partial<ParseResult> = {}): ParseResult => ({
  model: "claude-sonnet-5-6", servings: servings(), ingredients: [], notIngredients: [], needsLook: [], attempts: [attempt(1)], totalUsd: 0, ...over,
});
const outcome = (r: ParseResult) => outcomeText(r, rowsOf(r));

it("names rows A to Z, then AA", () => {
  expect([0, 25, 26, 27, 52].map(letterAt)).toEqual(["A", "Z", "AA", "AB", "BA"]);
});

it("counts the whole prompt as tokens in, with a cold and a warm cache", () => {
  const usage = { input: 137, output: 526, cacheRead: 0, cacheWrite: 0 };
  expect(tokenStats({ ...usage, cacheWrite: 2369 })).toEqual([
    ["Tokens in", "2,506"], ["read from cache", "0"], ["written to cache", "2,369"], ["Tokens out", "526"],
  ]);
  expect(tokenStats({ ...usage, cacheRead: 2369 }).slice(0, 3)).toEqual([
    ["Tokens in", "2,506"], ["read from cache", "2,369"], ["written to cache", "0"],
  ]);
});

it("keeps an entry that needs a look in its place, and closes gaps in the letters", () => {
  const r = result({ ingredients: [passed(3), passed(0)], needsLook: [look(1, ingredient({ index: 1, name: "onion" })), look("servings", servings())] });
  const rows = rowsOf(r);
  expect(rows.map((x) => [x.letter, x.index, x.kind])).toEqual([["A", 0, "passed"], ["B", 1, "look"], ["C", 3, "passed"]]);
  expect(targetName(1, rows)).toBe("B onion");
  expect(targetName(2, rows)).toBe("An entry merged into its duplicate");
});

describe("segmentsOf", () => {
  const mark = (text: string, quotes: string[], serves: string | null = null) =>
    segmentsOf(text, rowsOf(result({ ingredients: quotes.map((q, i) => passed(i, { source_text: q })) })), servings({ source_text: serves }));

  it("gives back the exact text, with the marks in it", () => {
    const text = "Mix 2 eggs,\n200g flour. Serves 4!";
    const segments = mark(text, ["200g flour", "2 eggs"], "Serves 4");
    expect(segments.map((s) => s.text).join("")).toBe(text);
    expect(segments.filter((s) => s.keys.length > 0)).toEqual([
      { text: "2 eggs", keys: ["B"] },
      { text: "200g flour", keys: ["A"] },
      { text: "Serves 4", keys: ["servings"] },
    ]);
  });
  it("shares one mark between quotes that overlap", () => {
    expect(mark("zest of 1 lemon plus the juice", ["zest of 1 lemon", "1 lemon plus the juice"])).toEqual([
      { text: "zest of 1 lemon plus the juice", keys: ["A", "B"] },
    ]);
  });
  it("leaves out a quote that is not there", () => {
    expect(mark("2 eggs", ["3 eggs"])).toEqual([{ text: "2 eggs", keys: [] }]);
  });
  it.each([["2 oz stock", "12 oz stock"], [".5 oz stock", "1.5 oz stock"]])("does not vouch for %j in %j, which the checker refuses", (quote, recipe) => {
    expect(isInRecipe(quote, recipe)).toBe(false);
    expect(mark(recipe, [quote])).toEqual([{ text: recipe, keys: [] }]);
  });
});

describe("servingsMode", () => {
  it.each([
    [servings({ value: 4 }), "known", "Serves 4", "servings", 4],
    [servings({ value: 6, max: 8 }), "range", "Serves 6 to 8", "servings", null],
    [servings({ yield: { amount: 12, unit: "pancakes" }, approximate: true }), "known", "Makes about 12 pancakes", "pancakes", 12],
    [servings({ value: 6, max: 8, yield: { amount: 12, unit: "muffins" } }), "range", "Serves 6 to 8, makes 12 muffins", "servings", null],
    [servings(), "unknown", "How many does this serve?", "servings", null],
  ] as const)("%#", (s, kind, title, noun, base) => {
    expect(servingsMode(result({ servings: s }))).toMatchObject({ kind, title, noun, base });
  });
  it("does not say the recipe is silent when the checker turned the answer down", () => {
    expect(servingsMode(result({ needsLook: [look("servings", servings({ value: 4 }))] })).kind).toBe("unconfirmed");
  });
});

it.each([
  ["6", 6], [" 1.5 ", 1.5], ["1,5", 1.5], ["1,200", 1200], ["", null], ["0", null], ["-2", null], ["abc", null], ["1e3", null], ["10001", null],
])("reads %j as %j", (text, value) => {
  expect(parseCount(text).value).toBe(value);
});
it("says what to type instead", () => {
  expect(parseCount("").error).toBeNull();
  expect(parseCount("0").error).toBe("Enter a number above 0.");
  expect(parseCount("99999").error).toBe("Enter 10,000 or less.");
  expect(parseCount("9", 10, 30).error).toBe("Enter a number from 10 to 30.");
});

it("never prints a scaled amount as 0", () => {
  const tsp = (amount: number, amount_max: number | null = null) => ingredient({ amount, amount_max, unit: "tsp" });
  expect(scaledText(tsp(1 / 8), { from: 40, to: 1 }).amount).toBe("under 1/8");
  expect(scaledText(tsp(1), { from: 12, to: 1 }).amount).toBe("under 1/8");
  expect(scaledText(tsp(1), { from: 8, to: 1 }).amount).toBe("1/8");
  expect(scaledText(tsp(2, 3), { from: 2, to: 4 }).amount).toBe("4 to 6");
  expect(scaledText(ingredient({ amount: null }), { from: 1, to: 2 }).amount).toBeNull();
});

describe("outcomeText", () => {
  it("says first try only when there was one try", () => {
    expect(outcome(result({ ingredients: [passed(0), passed(1)] }))).toBe("2 ingredients. All passed on the first try.");
    expect(outcome(result({ ingredients: [passed(0)], attempts: [attempt(1, [errors("servings", "SERVINGS_SOURCE")]), attempt(2)] }))).toBe(
      "1 ingredient. All passed. Servings fixed on try 2.",
    );
  });
  it("counts every ingredient once", () => {
    const r = result({
      ingredients: [passed(0), passed(1, { passedOn: 2 }), passed(2, { warnings: errors(2, "NAME_NOT_IN_TEXT").failures })],
      needsLook: [look(3, ingredient({ index: 3 }))],
      attempts: [attempt(1, [errors(1), errors(3)]), attempt(2, [errors(3)]), attempt(3, [errors(3)])],
    });
    expect(outcome(r)).toBe("4 ingredients. 2 passed, 1 fixed on try 2, 1 needs a look. 1 name to check.");
    expect(pastFailures(r, rowsOf(r)[1] as PassedRow)).toEqual([{ attempt: 1, text: "The unit is not a real unit." }]);
  });
  it("counts amounts and units to check", () => {
    const warned = (index: number, rule: RuleId) => passed(index, { warnings: errors(index, rule).failures });
    const r = result({ ingredients: [warned(0, "AMOUNT_UNIT_UNSURE"), warned(1, "UNIT_UNCLEAR"), warned(2, "UNIT_UNCLEAR"), warned(3, "WILL_NOT_SCALE")] });
    expect(outcome(r)).toBe("4 ingredients. All passed on the first try. 1 amount to check. 2 units to check.");
    expect(r.ingredients.map((ing) => checksOf(ing).map((c) => c.what))).toEqual([["amount"], ["unit"], ["unit"], []]);
  });
  it("does not repeat an old failure for a try whose answer could not be used", () => {
    const attempts = [attempt(1, [errors(0)]), attempt(2, [errors(0)], { stopReason: "max_tokens" }), attempt(3)];
    const r = result({ ingredients: [passed(0, { passedOn: 3 })], attempts });
    expect(pastFailures(r, rowsOf(r)[0] as PassedRow).map((p) => p.text)).toEqual(["The unit is not a real unit.", "The AI’s answer could not be used."]);
  });
  it("does not call entries fixed when the whole first answer was unusable", () => {
    const attempts = [attempt(1, [errors("recipe", "NO_USABLE_OUTPUT")]), attempt(2)];
    expect(outcome(result({ ingredients: [passed(0, { passedOn: 2 })], attempts }))).toBe(
      "1 ingredient. The first answer could not be used. All passed on try 2.",
    );
  });
  it("has words for a recipe that could not be read", () => {
    expect(outcome(result({ needsLook: [look("recipe", null)], attempts: [] }))).toBe("We could not read this recipe.");
  });
});

it("says when an error was planted", () => {
  expect(plantedText(result())).toBeNull();
  expect(plantedText(result({ attempts: [attempt(1, [], { faultInjected: "unit" })] }))).toBe(
    "Test mode: an error was planted in the first ingredient (a fake unit).",
  );
});

it("shows a tablespoon with a capital, however it was written", () => {
  for (const unit of ["tbsp", "T", "tablespoons", "TBSP"]) expect(unitLabel(unit)).toBe("Tbsp");
  expect(["t", "tsp", "lbs", "smidgen", null].map(unitLabel)).toEqual(["tsp", "tsp", "lb", "smidgen", null]);
});
