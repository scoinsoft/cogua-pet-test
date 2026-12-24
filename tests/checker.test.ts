import { readFileSync } from "node:fs";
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

describe("quotes cut out of a word or number", () => {
  const rules = (source_text: string, recipe: string) =>
    checkIngredient(ingredient({ source_text }), recipe).map((f) => f.rule).filter((r) => r === "SOURCE_NOT_FOUND");

  it.each([
    ["2 oz stock", "12 oz stock"],
    ["5 oz stock", "1.5 oz stock"],
    [".5 oz stock", "1.5 oz stock"],
    ["5 oz stock", ".5 oz stock"],
    ["000 g flour", "1,000 g flour"],
    ["2 cup milk", "1/2 cup milk"],
    ["2 cup milk", "1 / 2 cup milk"],
    ["2 cup milk", "½ cup milk"],
    ["1/2 cups milk", "1 1/2 cups milk"],
    ["1/2 cups milk", "1  1/2 cups milk"],
    ["1/2 cups milk", "1-1/2 cups milk"],
    ["1/2 cups milk", "1½ cups milk"],
    ["milk 1", "milk 1/2 cup"],
    ["milk 1", "milk 1 1/2 cups"],
    ["milk 1", "milk 1.5 cups"],
    ["200", "200g flour"],
    ["2 egg", "2 eggs"],
    ["salt", "Salted caramel, unsalted butter"],
    ["baker", "baker's yeast"],
  ])("rejects %j in %j", (quote, recipe) => {
    expect(rules(quote, recipe)).toEqual(["SOURCE_NOT_FOUND"]);
  });

  it.each([
    ["1/2 cup butter", "Serves 4\n1/2 cup butter"],
    ["1/2 cup butter", "Serves 4\r\n½ cup butter"],
    ["1/2 cup butter", "Serves 4, 1/2 cup butter"],
    ["2 oz stock", "12 oz stock, then 2 oz stock"],
    ["salt", "Salted caramel: salt"],
    ["8oz", "spaghetti (8oz), garlic"],
    ["2 eggs", "well...2 eggs."],
    ["1/2 cup milk", "1/4-1/2 cup milk"],
    ["7oz flour", "200g/7oz flour"],
    ["salt and pepper", "salt and\npepper"],
    // Accents typed as separate characters, as in text copied on a Mac.
    ["tomato pur\u00e9e", "tomato pure\u0301e"],
    ["2 tbsp rapé", "2 tbsp rape\u0301, salt"],
  ])("accepts %j in %j", (quote, recipe) => {
    expect(rules(quote, recipe)).toEqual([]);
  });

  it("says that the quote is cut, and shows the whole text", () => {
    const [failure] = checkIngredient(ingredient({ source_text: "000 g flour" }), "2 eggs, 1,000 g flour");
    expect(failure.message).toContain("middle of a word or number");
    expect(failure.message).toContain('"1,000 g flour"');
  });

  it("checks the quote of an alternative too", () => {
    const alternative = { text: "1/2 tsp jarred", amount: 0.5, unit: "tsp" };
    const garlic = { name: "garlic", amount: 3, unit: "clove", source_text: "3 cloves garlic or 1 1/2 tsp jarred" };
    expect(errors({ ...garlic, alternative }, PASTA)).toEqual(["ALTERNATIVE_INVALID"]);
  });

  it.each(SAMPLES.map((s) => [s.id, s.text] as const))("accepts every gold quote of %s", (id, text) => {
    const gold = JSON.parse(readFileSync(`eval/gold/${id}.json`, "utf8")) as { ingredients: { source_text: string }[] };
    expect(gold.ingredients.length).toBeGreaterThan(0);
    for (const { source_text } of gold.ingredients) expect(rules(source_text, text)).toEqual([]);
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

  const quoted = (source_text: string, amount: number | null, unit: string | null = null, amount_max: number | null = null) =>
    errors({ name: "food", source_text, amount, unit, amount_max }, source_text);

  it.each([
    ["two and a half cups cooked rice", 2.5, "cup"],
    ["one and a quarter cups milk", 1.25, "cup"],
    ["half a dozen eggs", 6, null],
    ["three quarters of a cup sugar", 0.75, "cup"],
    ["two-thirds cup milk", 0.67, "cup"],
    ["a third of a cup oil", 0.33, "cup"],
    ["a cup and a half of flour", 1.5, "cup"],
    ["1 and 1/2 cups sugar", 1.5, "cup"],
    ["two dozen eggs", 24, null],
    ["2 1/2 dozen oysters", 30, null],
    ["twenty-four oysters", 24, null],
    ["thirteen olives", 13, null],
    ["a couple of eggs", 2, null],
    ["a 14-oz can tomatoes", 1, "can"],
    ["three quarter-pound patties", 3, null],
    ["one half-pint jar cream", 1, "jar"],
    ["one and a half-pound lobster", 1, null],
    ["twenty four-ounce cans tomato sauce", 20, "can"],
    ["2 chicken breast halves", 2, null],
    ["1 can and half the juice", 1, "can"],
    ["half-and-half to taste", null, null],
  ])("accepts %j as %j %j", (text, amount, unit) => {
    expect(quoted(text, amount, unit)).toEqual([]);
  });
  it("accepts worded ranges", () => {
    expect(quoted("2 to 3 dozen clams", 24, null, 36)).toEqual([]);
    expect(quoted("one to one and a half cups stock", 1, "cup", 1.5)).toEqual([]);
  });
  it.each([
    ["two and a half cups cooked rice", 2, "cup"],
    ["two and a half cups cooked rice", 0.5, "cup"],
    ["half a dozen eggs", 12, null],
    ["two dozen eggs", 2, null],
    ["three quarters of a cup sugar", 3, "cup"],
    ["twenty-four oysters", 4, null],
    ["a few sprigs thyme", 1, "sprig"],
    ["1 can and half the juice", 1.5, "can"],
    ["2 eggs and half a lemon", 2.5, null],
    ["1 cup flour and 1/2 cup sugar", 1.5, "cup"],
    ["2, and half a lemon", 2.5, null],
    ["a carrot and a half onion", 1.5, null],
  ])("rejects %j as %j %j", (text, amount, unit) => {
    expect(quoted(text, amount, unit)).toEqual(["AMOUNT_NOT_IN_TEXT"]);
  });
  it.each(["a dozen eggs", "a third of a cup oil", "half a lemon", "thirteen olives"])("rejects null for %j", (text) => {
    expect(quoted(text, null)).toEqual(["AMOUNT_MISSING"]);
  });
  it("lists the combined numbers, rounded", () => {
    const message = (source_text: string, amount: number) =>
      checkIngredient(ingredient({ source_text, amount, unit: "cup" }), source_text)[0].message;
    expect(message("two and a half cups cooked rice", 2)).toContain("The numbers there are: 2.5.");
    expect(message("1/3 cup milk", 3)).toContain("The numbers there are: 0.333.");
  });

  // The free stand-in for the eval: a right answer must never be sent back.
  it.each(SAMPLES.map((s) => [s.id, s.text] as const))("accepts the gold answers of %s", (id, text) => {
    const gold = JSON.parse(readFileSync(`eval/gold/${id}.json`, "utf8")) as {
      ingredients: (Partial<Ingredient> & { source_text: string })[];
    };
    const altText: Record<string, string> = { "chili powder": "2 if you like it hot", garlic: "1 1/2 tsp jarred" };
    for (const { name, amount, amount_max, unit, alternative, source_text } of gold.ingredients) {
      const alt = alternative ? { ...alternative, text: altText[name!] } : null;
      expect(errors({ name, amount, amount_max: amount_max ?? null, unit, source_text, alternative: alt }, text)).toEqual([]);
    }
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
  it("offers only answers that pass", () => {
    const message = (source_text: string, unit: string) =>
      checkIngredient(ingredient({ source_text, amount: null, unit }), source_text).find((f) => f.rule === "UNIT_WITHOUT_AMOUNT")?.message;
    expect(message("2 tbsp oil", "tbsp")).toBe('unit is "tbsp" but amount is null. Set amount to the number in "2 tbsp oil" (2).');
    expect(message("pinch of salt", "pinch")).toContain("Set amount to 1, or set unit to null");
    expect(message("salt to taste", "pinch")).toContain("Set unit to null too.");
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

  // The model used to swap one of these mistakes for the other until its tries ran out.
  describe("a substitute without a quantity", () => {
    const source_text = "2 tbsp cornflour (cornstarch for the americans)";
    const messages = (amount: number | null, unit: string | null) =>
      checkIngredient(
        ingredient({ name: "cornflour", unit: "tbsp", source_text, alternative: { text: "cornstarch for the americans", amount, unit } }),
        source_text,
      ).filter(isError).map((f) => f.message);

    it("passes with both null", () => expect(messages(null, null)).toEqual([]));
    it("is told so from either wrong answer", () => {
      const both = "alternative.amount and alternative.unit must both be null.";
      expect(messages(1, null)).toEqual([expect.stringContaining(both)]);
      expect(messages(2, "tbsp")).toEqual([expect.stringContaining(both)]);
      expect(messages(null, "tbsp")).toEqual([expect.stringContaining("Set alternative.unit to null too.")]);
    });
  });
  it("asks for a longer quote when the number was left out of it", () => {
    const source_text = "1 tbsp chili powder (2 if you like it hot)";
    const alternative = { text: "if you like it hot", amount: 2, unit: "tbsp" };
    const [failure] = checkIngredient(ingredient({ name: "chili powder", amount: 1, unit: "tbsp", source_text, alternative }), CHILI);
    expect(failure.message).toContain("alternative.text must include it");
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
  it("rejects a quote cut out of a number or word", () => {
    expect(rules({ value: 2, source_text: "2 servings" }, "12 servings")).toEqual(["SERVINGS_SOURCE"]);
    expect(rules({ value: 1, source_text: "Serves 1" }, "Serves 12")).toEqual(["SERVINGS_SOURCE"]);
    expect(rules({ value: 4, source_text: "Serves 4" }, "Serves 4.5")).toEqual(["SERVINGS_SOURCE"]);
    expect(rules({ value: 4, source_text: "Serves 4" }, "Serves 4\n1/2 cup butter")).toEqual([]);
    expect(rules({ value: 4, source_text: "Serves 4" }, "Soup. Serves 4.")).toEqual([]);
  });
  it("reads worded numbers", () => {
    const makes = (amount: number, unit: string, source_text = "Makes two dozen cookies") => rules({ yield: { amount, unit }, source_text }, source_text);
    expect(makes(24, "cookies")).toEqual([]);
    expect(makes(2, "dozen cookies")).toEqual([]);
    expect(makes(2, "cookies")).toEqual(["SERVINGS_SOURCE"]);
    expect(makes(2, "dozens")).toEqual([]);
    expect(makes(24, "dozen cookies")).toEqual(["SERVINGS_SOURCE"]);
    expect(makes(24, "dozens")).toEqual(["SERVINGS_SOURCE"]);
    expect(makes(18, "rolls", "Makes a dozen and a half")).toEqual([]);
    expect(rules({ value: 6, source_text: "Feeds half a dozen" }, "Feeds half a dozen.")).toEqual([]);
    expect(rules({}, "Soup. Serves twenty.")).toEqual(["SERVINGS_SOURCE"]);
  });
  it("does not take a serving suggestion for a number of servings", () => {
    expect(rules({}, "2 eggs. Serve with a third of the sauce.")).toEqual([]);
    expect(rules({}, "2 eggs. Serve with half a lemon.")).toEqual([]);
  });
  it("does not take a time for a number of servings", () => {
    for (const text of ["Serve within thirty minutes.", "Serve within 30 minutes.", "Serve in 5 to 10 minutes.", "Makes great leftovers after 2 days."]) {
      expect(rules({}, text)).toEqual([]);
    }
    for (const text of ["Makes 12 mini muffins.", "Ready in 30 minutes, serves 4.", "Serves 4 after 10 minutes of resting.", "Serves 12"]) {
      expect(rules({}, text)).toEqual(["SERVINGS_SOURCE"]);
    }
  });
  it("tells the model which amount goes with a dozen", () => {
    const source_text = "Makes two dozen cookies";
    const [failure] = checkServings(servings({ yield: { amount: 24, unit: "dozen cookies" }, source_text }), source_text);
    expect(failure.message).toContain("The unit already says dozen, so the amount must be: 2.");
  });
  it("rejects a range that is upside down", () => {
    expect(rules({ value: 8, max: 6, source_text: "Serves 6-8" }, CHILI)).toEqual(["SERVINGS_SOURCE"]);
  });
});
