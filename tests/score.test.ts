import { describe, expect, it } from "vitest";
import { score, type Gold } from "../eval/score";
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
