import { describe, expect, it } from "vitest";
import { score, SUMMARY_HEAD, summaryRow, type Gold } from "../eval/score";
import { NO_SERVINGS, type Ingredient, type ParseResult } from "../src/core/schema";
import { ingredient } from "./helpers";

const GOLD: Gold = {
  servings: { value: null, max: null, yield: null },
  ingredients: [
    { name: "ground beef", amount: 2, unit: "lb", alternative: null, source_text: "2 lbs ground beef" },
    { name: "eggs", amount: 2, unit: null, alternative: null, source_text: "2 eggs" },
  ],
};
const EGG = ingredient({ index: 1, name: "egg", unit: null, source_text: "2 eggs" });

const result = (ings: Ingredient[], over: Partial<ParseResult> = {}): ParseResult => ({
  model: "claude-sonnet-5-6", servings: NO_SERVINGS, notIngredients: [], needsLook: [], attempts: [], totalUsd: 0,
  ingredients: ings.map((i) => ({ ...i, status: "ok", passedOn: 1, warnings: [] })),
  ...over,
});
const statuses = (r: ParseResult) => score(GOLD, r).lines.map((l) => l.status);

describe("eval scoring", () => {
  it("counts right answers, ignoring order and plurals", () => {
    expect(statuses(result([EGG, ingredient()]))).toEqual(["right", "right"]);
  });
  it("names the field that is wrong", () => {
    const s = score(GOLD, result([ingredient({ amount: 3 }), EGG]));
    expect(s.lines[0].mistakes).toEqual([{ field: "amount", expected: "2", got: "3" }]);
    expect(s.fields).toMatchObject({ amount: 1, unit: 2 });
  });
  it("reports missing and extra entries", () => {
    const cream = ingredient({ name: "heavy cream", source_text: "heavy cream" });
    expect(statuses(result([ingredient(), cream]))).toEqual(["right", "missing", "extra"]);
  });
  it("counts an alternative that is not in the gold answer as wrong", () => {
    const soda = ingredient({ alternative: { text: "soda", amount: null, unit: null } });
    expect(score(GOLD, result([soda, EGG])).lines[0].mistakes[0].field).toBe("alternative");
  });
  it("does not give credit for entries or servings on the needs-a-look list", () => {
    const flag = { failures: [], attempts: 3, reason: "checker" as const };
    const s = score(GOLD, result([EGG], { needsLook: [{ target: 0, last: ingredient(), ...flag }, { target: "servings", last: null, ...flag }] }));
    expect(s.lines[0].status).toBe("needs a look");
    expect(s.servings?.got).toBe("needs a look");
  });
});

describe("eval summary", () => {
  const flag = { failures: [], attempts: 3, reason: "checker" as const };
  const names = ["beef", "onion", "beans", "chili powder", "tomatoes", "salt"];
  const six = names.map((name, index) => ingredient({ index, name, source_text: `2 lbs ${name}` }));
  const gold: Gold = { servings: GOLD.servings, ingredients: six.map(({ name, source_text }) => ({ name, amount: 2, unit: "lb", alternative: null, source_text })) };
  const cream = ingredient({ index: 6, name: "cream", source_text: "heavy cream" });
  const summary = (r: ParseResult) => {
    const row = summaryRow("chili", [score(gold, r)]);
    return Object.fromEntries(SUMMARY_HEAD.map((head, i) => [head, row[i]]));
  };

  it("does not look perfect with six right and one extra", () => {
    expect(summary(result(six))).toMatchObject({ result: "ok", right: "6/6", extra: "0" });
    expect(summary(result([...six, cream]))).toMatchObject({ result: "FAIL", right: "6/6", wrong: "0", missing: "0", extra: "1", unresolved: "0" });
  });
  it("counts wrong, missing and unresolved", () => {
    const r = result([{ ...six[0], amount: 3 }, ...six.slice(1, 4)], { needsLook: [{ target: 4, last: six[4], ...flag }] });
    expect(summary(r)).toMatchObject({ result: "FAIL", right: "3/6", wrong: "1", missing: "1", extra: "0", unresolved: "1" });
  });
  it("gives a flagged entry that is not in the gold answer its own line", () => {
    const s = score(gold, result(six, { needsLook: [{ target: 6, last: cream, ...flag }] }));
    expect(s.lines.at(-1)).toMatchObject({ status: "needs a look", label: "2 lb cream" });
    expect(s).toMatchObject({ right: 6, unresolved: 1, perfect: false });
  });
  it("compares the people as well as the yield", () => {
    const makes = { value: null, max: null, yield: { amount: 12, unit: "pancakes" } };
    const s = score({ ...gold, servings: makes }, result(six, { servings: { ...NO_SERVINGS, ...makes, value: 12 } }));
    expect(s.servings).toMatchObject({ expected: "makes 12 pancakes", got: "serves 12, makes 12 pancakes" });
  });
  it("fails on wrong servings, and in the total when one recipe fails", () => {
    const bad = score(gold, result(six, { servings: { ...NO_SERVINGS, value: 4 } }));
    expect(bad.perfect).toBe(false);
    expect(summaryRow("total", [score(gold, result(six)), bad]).slice(1, 3)).toEqual(["FAIL", "12/12"]);
  });
});
