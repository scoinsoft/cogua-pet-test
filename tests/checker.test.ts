import { describe, expect, it } from "vitest";
import { canonicalise, checkDuplicates, checkIngredient, checkServings, isError } from "../src/core/checker";
import { SAMPLES } from "../src/core/samples";
import type { Ingredient } from "../src/core/schema";
import { ingredient, servings } from "./helpers";

const [CHILI, PANCAKES, PASTA] = SAMPLES.map((s): string => s.text);

const errors = (over: Partial<Ingredient>, recipe = CHILI) =>
  checkIngredient(ingredient(over), recipe).filter(isError).map((f) => f.rule);

describe("quoted text", () => {
  it("accepts exact quotes, ignoring case, spacing and curly quotes", () => {
    expect(errors({})).toEqual([]);
    expect(errors({ source_text: "2 LBS  Ground beef" })).toEqual([]);
  });
  it("accepts regex characters in a quote", () => {
    expect(errors({ name: "parmesan", amount: null, unit: null, source_text: "parmesan?? lots" }, PASTA)).toEqual([]);
  });
  it("rejects a paraphrase and points at the closest text", () => {
    const [failure] = checkIngredient(ingredient({ source_text: "2 pounds ground beef" }), CHILI);
    expect(failure.rule).toBe("SOURCE_NOT_FOUND");
    expect(failure.message).toContain("2 lbs ground beef");
  });
  it("rejects a space that is not in the recipe", () => {
    expect(errors({ name: "flour", amount: 200, unit: "g", source_text: "200 g flour" }, PANCAKES)).toEqual(["SOURCE_NOT_FOUND"]);
  });
  it("rejects an empty quote", () => {
    expect(errors({ source_text: "", amount: null, unit: null })).toEqual(["SOURCE_NOT_FOUND"]);
  });
});

describe("amounts", () => {
  it("rejects zero, negative and non-finite numbers", () => {
    for (const amount of [0, -1, NaN, Infinity]) expect(errors({ amount })).toContain("AMOUNT_INVALID");
  });
  it("reads fractions, mixed numbers and glued units", () => {
    expect(errors({ name: "olive oil", amount: 0.25, unit: "cup", source_text: "1/4 cup olive oil" }, PASTA)).toEqual([]);
    expect(errors({ name: "flour", amount: 200, unit: "g", source_text: "200g flour" }, PANCAKES)).toEqual([]);
    expect(errors({ name: "milk", amount: 1.5, unit: "cup", source_text: "1½ cups milk" }, "Add 1½ cups milk")).toEqual([]);
    expect(errors({ name: "milk", amount: 0.33, unit: "cup", source_text: "1/3 cup milk" }, "1/3 cup milk")).toEqual([]);
  });
  it("rejects an amount that is not in the quote", () => {
    expect(errors({ name: "crushed tomatoes", amount: 28, unit: "can", source_text: "1 can crushed tomatoes" })).toEqual(["AMOUNT_NOT_IN_TEXT"]);
    expect(errors({ name: "salt", amount: 1, unit: null, source_text: "salt to taste" })).toEqual(["AMOUNT_NOT_IN_TEXT"]);
  });
  it("lets a pinch be one pinch", () => {
    expect(errors({ name: "salt", amount: 1, unit: "pinch", source_text: "pinch of salt" }, PANCAKES)).toEqual([]);
  });
  it("rejects null when the quote has a number", () => {
    expect(errors({ name: "lemon", amount: null, unit: null, source_text: "zest of 1 lemon plus the juice" }, PASTA)).toEqual(["AMOUNT_MISSING"]);
  });
  it("does not read a percentage as a quantity", () => {
    expect(errors({ name: "2% milk", amount: null, unit: null, source_text: "2% milk" }, "some 2% milk")).toEqual([]);
  });
  it("checks ranges", () => {
    const recipe = "2-3 carrots";
    const carrots = { name: "carrots", unit: null, source_text: recipe };
    expect(errors({ ...carrots, amount: 2, amount_max: 3 }, recipe)).toEqual([]);
    expect(errors({ ...carrots, amount: 3, amount_max: 2 }, recipe)).toEqual(["AMOUNT_INVALID"]);
  });
});

describe("units", () => {
  it("rejects a unit that is not on the list", () => {
    expect(errors({ unit: "smidgen" })).toEqual(["UNIT_UNKNOWN"]);
    expect(errors({ unit: "hr" })).toEqual(["UNIT_UNKNOWN"]);
  });
  it("rejects a converted unit", () => {
    expect(errors({ unit: "kg" })).toEqual(["UNIT_NOT_IN_TEXT"]);
  });
  it("rejects a unit without an amount", () => {
    expect(errors({ name: "salt", amount: null, unit: "pinch", source_text: "pinch of salt" }, PANCAKES)).toEqual(["UNIT_WITHOUT_AMOUNT"]);
  });
  it("writes the standard form back", () => {
    expect(canonicalise(ingredient({ unit: "lbs" })).unit).toBe("lb");
  });
});

describe("names", () => {
  it("rejects quantities, units and blanks", () => {
    for (const name of ["15 oz kidney beans", "15oz kidney beans", "oz", " "]) expect(errors({ name })).toEqual(["NAME_INVALID"]);
  });
  it("accepts foods that look like numbers or units", () => {
    for (const name of ["2% milk", "00 flour", "7up", "cloves"]) expect(errors({ name })).toEqual([]);
  });
});

describe("alternatives", () => {
  const garlic = { name: "garlic", amount: 3, unit: "clove", source_text: "3 cloves garlic or 1 1/2 tsp jarred" };
  it("accepts a substitute with its own quantity", () => {
    expect(errors({ ...garlic, alternative: { text: "1 1/2 tsp jarred", amount: 1.5, unit: "tsp" } }, PASTA)).toEqual([]);
  });
  it("lets a second amount reuse the unit of the first", () => {
    expect(
      errors({
        name: "chili powder", amount: 1, unit: "tbsp", source_text: "1 tbsp chili powder (2 if you like it hot)",
        alternative: { text: "2 if you like it hot", amount: 2, unit: "tbsp" },
      }),
    ).toEqual([]);
  });
  it("rejects a misread quantity and a quote of the whole line", () => {
    expect(errors({ ...garlic, alternative: { text: "1 1/2 tsp jarred", amount: 5.5, unit: "tsp" } }, PASTA)).toEqual(["ALTERNATIVE_INVALID"]);
    expect(errors({ ...garlic, alternative: { text: garlic.source_text, amount: 1.5, unit: "tsp" } }, PASTA)).toEqual(["ALTERNATIVE_INVALID"]);
  });
});

describe("duplicates", () => {
  const zest = ingredient({ index: 3, name: "lemon zest", source_text: "zest of 1 lemon plus the juice" });
  const juice = { ...zest, index: 4, name: "lemon juice" };
  it("reports both entries that quote the same text", () => {
    expect([...checkDuplicates([zest, juice]).keys()]).toEqual([3, 4]);
  });
  it("compares with entries that were already accepted", () => {
    expect([...checkDuplicates([juice], [zest]).keys()]).toEqual([4]);
    expect(checkDuplicates([ingredient()], [zest]).size).toBe(0);
  });
});

describe("servings", () => {
  const rules = (s: Parameters<typeof servings>[0], recipe: string) => checkServings(servings(s), recipe).map((f) => f.rule);
  it("accepts a quoted range, a yield, and nothing when nothing is said", () => {
    expect(rules({ value: 6, max: 8, source_text: "Serves 6-8" }, CHILI)).toEqual([]);
    expect(rules({ yield: { amount: 12, unit: "pancakes" }, source_text: "Makes about 12 pancakes" }, PANCAKES)).toEqual([]);
    expect(rules({}, PASTA)).toEqual([]);
  });
  it("rejects a guess", () => {
    expect(rules({ value: 4 }, PASTA)).toEqual(["SERVINGS_SOURCE"]);
    expect(rules({ value: 4, source_text: "lemon garlic pasta" }, PASTA)).toEqual(["SERVINGS_SOURCE"]);
  });
  it("rejects null when the recipe does say", () => {
    expect(rules({}, CHILI)).toEqual(["SERVINGS_SOURCE"]);
    expect(rules({}, PANCAKES)).toEqual(["SERVINGS_SOURCE"]);
    expect(rules({}, "Soup. Serves four.")).toEqual(["SERVINGS_SOURCE"]);
  });
  it("rejects a range that is upside down", () => {
    expect(rules({ value: 8, max: 6, source_text: "Serves 6-8" }, CHILI)).toEqual(["SERVINGS_SOURCE"]);
  });
});
