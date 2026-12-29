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
  const shared = (name: string, index: number, source_text = "salt and pepper to taste") =>
    ingredient({ name, index, amount: null, unit: null, source_text });

  it.each([
    ["salt and pepper to taste", "salt", "pepper"],
    ["Salt & Pepper, to taste.", "pepper", "salt"],
    ["sea salt and black pepper", "sea salt", "black pepper"],
    ["basil and mint", "basil", "mint"],
  ])("permits two named foods in %s, even across retries", (quote, left, right) => {
    const a = shared(left, 0, quote);
    const b = shared(right, 1, quote.toUpperCase());
    expect(checkDuplicates([a, b]).size).toBe(0);
    expect(checkDuplicates([b], [a]).size).toBe(0);
  });

  it("flags a second salt without implicating pepper", () => {
    const rows = [shared("salt", 0), shared("pepper", 1), shared("Salt", 2)];
    expect([...checkDuplicates(rows).keys()]).toEqual([0, 2]);
  });

  it.each(["salt or pepper", "1 tsp salt and pepper", "salt and peppercorns", "salt and thyme"])(
    "does not excuse a shared quote for salt and pepper in %s",
    (quote) => expect(checkDuplicates([shared("salt", 0, quote), shared("pepper", 1, quote)]).size).toBe(2),
  );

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

/** Every rule that speaks about one quote, warnings included. */
const check = (source_text: string, amount: number | null, unit: string | null, amount_max: number | null = null, recipe = source_text) =>
  checkIngredient(ingredient({ name: "food", source_text, amount, unit, amount_max }), recipe).filter((f) => f.rule !== "NAME_NOT_IN_TEXT");

describe("the amount and the unit belong together", () => {
  it.each([
    ["1 (15 oz) can kidney beans", 1, "can"],
    ["1 (15 oz) can kidney beans", 15, "oz"],
    ["half a box of spaghetti (8oz)", 0.5, "box"],
    ["half a box of spaghetti (8oz)", 8, "oz"],
    ["1-15 oz. can beans", 1, "can"],
    ["2-15 oz. cans beans", 2, "can"],
    ["2 x 400g tins tomatoes", 2, "can"],
    ["2-6 oz salmon fillets", 2, null],
    ["1 pound cake, cubed", 1, null],
    ["1 liter bottle soda", 1, "bottle"],
    ["1 lb. bag peas", 1, "bag"],
    ["1 lb. bag peas", 1, "lb"],
    ["1 2-inch piece ginger", 1, "piece"],
    ["2 large bunches kale (about 20 leaves)", 2, "bunch"],
    ["8 fl oz cream", 8, "fl oz"],
    ["2 - 3 cups flour", 2, "cup", 3],
    ["2 – 3 tbsp oil", 2, "tbsp", 3],
    ["between 2 and 3 cups stock", 2, "cup", 3],
    ["2 cups to 3", 2, "cup", 3],
    ["2 (or 3) cups flour", 2, "cup", 3],
    ["2 to 3 large cans", 2, "can", 3],
    ["3- to 4-pound chicken", 3, "lb", 4],
    ["4 (6- to 8-ounce) salmon fillets", 6, "oz", 8],
    ["2-to-3-pound roast", 2, "lb", 3],
    ["4- or 5-pound chicken", 4, "lb", 5],
    ["14-16 oz package tofu", 14, "oz", 16],
    ["14-16 oz package tofu", 14, "oz"],
    ["2 quart-size jars pickles", 2, "jar"],
    ["1-lb piece of salmon", 1, "piece"],
    ["1-pound bunch asparagus", 1, "bunch"],
    ["1 #10 can tomatoes", 1, "can"],
    ["1 No. 2 can peaches", 1, "can"],
    ["4 1/2-inch-thick slices bread", 4, "slice"],
    ["1 1/2-inch piece ginger", 1, "piece"],
    ["2 1-pound boxes spaghetti", 2, "box"],
    ["2~3 cups water", 2, "cup", 3],
    ["2, 3 cloves garlic", 2, "clove", 3],
    ["2 tsp. to 3 tsp. salt", 2, "tsp", 3],
    ["1 14-16 oz package tofu", 1, "package"],
    ["1 1/4-ounce package dry yeast", 1, "package"],
    ["4 1/4-lb beef patties", 4, null],
    ["1 1/2-pound flank steak", 1.5, "lb"],
    ["3 pkgs cream cheese", 3, "package"],
  ] as [string, number, string | null, number?][])("accepts %j as %j %j", (text, amount, unit, max) => {
    expect(check(text, amount, unit, max)).toEqual([]);
  });
  it.each([
    ["1 (15 oz) can kidney beans", 15, "can"],
    ["1 (15 oz) can kidney beans", 1, "oz"],
    ["1 (15 oz) can kidney beans", 15, null],
    ["half a box of spaghetti (8oz)", 8, "box"],
    ["half a box of spaghetti (8oz)", 0.5, "oz"],
    ["1 28-oz can tomatoes", 28, "can"],
    ["2 cans (14.5 oz each) tomatoes", 14.5, "can"],
    ["1-15 oz. can beans", 1, "oz"],
    ["1 2-inch piece ginger", 2, "piece"],
    ["1 tsp cloves", 1, "clove"],
    ["2 cups to 3 oz", 2, "cup", 3],
    ["2 1-pound boxes spaghetti", 1, "box"],
    ["2 15-oz cans beans", 15, "can"],
    ["1 9-inch pie crust", 9, null],
    ["4 (6 oz) salmon fillets", 4, null, 6],
    ["4 1/2-inch-thick slices bread", 4.5, "slice"],
  ] as [string, number, string | null, number?][])("rejects %j as %j %j", (text, amount, unit, max) => {
    expect(check(text, amount, unit, max).map((f) => f.rule)).toEqual(["AMOUNT_UNIT_MISMATCH"]);
  });
  it("offers both answers that pass", () => {
    expect(check("1 (15 oz) can kidney beans", 15, "can")[0].message).toBe(
      'amount 15 goes with "oz" in "1 (15 oz) can kidney beans", not with "can". Set unit to "oz", or set amount to 1, which goes with "can".',
    );
  });
  it("accepts, with a warning, when it cannot tell", () => {
    for (const amount of [1, 15]) expect(check("1 15 can beans", amount, "can")).toMatchObject([{ rule: "AMOUNT_UNIT_UNSURE", severity: "warning" }]);
  });
  it("warns when the number may be a size, or not the end of a range", () => {
    const warned = [["2 quart jars pickles", 2, "jar"], ["1 pound chicken breasts (about 2 large)", 1, "lb", 2], ["1 15 can beans", 15, null],
      ["1 1/4-ounce package dry yeast", 1.25, "oz"], ["1 pound shrimp (21-25 count)", 1, "lb", 25]] as const;
    for (const [text, amount, unit, max] of warned) expect(check(text, amount, unit, max)).toMatchObject([{ rule: "AMOUNT_UNIT_UNSURE" }]);
  });
  it("names everything that must change", () => {
    expect(check("1 (15 oz) can beans", 1, "oz", 15)[0].message).toContain("Set amount_max to null too.");
    expect(check("1 (15 oz) can beans", 15, null)[0].message).toContain('or set amount to 1 and unit to "can".');
  });
  it("does not lend the main unit to an alternative with its own", () => {
    const source_text = "4 cups (or one 32-oz carton) stock";
    const stock = (amount: number, unit: string | null) =>
      errors({ name: "stock", amount: 4, unit: "cup", source_text, alternative: { text: "one 32-oz carton", amount, unit } }, source_text);
    expect([stock(1, "cup"), stock(32, "oz"), stock(1, null)]).toEqual([["ALTERNATIVE_INVALID"], [], []]);
  });
  it("lets an alternative borrow only the unit of the main amount", () => {
    const beans = { name: "beans", amount: 1, unit: "can", source_text: "1 (15 oz) can beans (2 if hungry)" };
    const alternative = (unit: string) => ({ text: "2 if hungry", amount: 2, unit });
    expect(errors({ ...beans, alternative: alternative("can") }, beans.source_text)).toEqual([]);
    expect(errors({ ...beans, alternative: alternative("oz") }, beans.source_text)).toEqual(["ALTERNATIVE_INVALID"]);
  });
});

describe("t is a teaspoon and T is a tablespoon", () => {
  it.each([
    ["1 t salt", "tsp"], ["1 T salt", "tbsp"], ["1T salt", "tbsp"], ["1 T. salt", "T"], ["1½ T oil", "tbsp"], ["1 heaping T sugar", "tbsp"],
    ["1 TBSP oil", "tbsp"], ["1 Tb oil", "tbsp"], ["1 T—plus more—oil", "tbsp"], ["1 Tsp salt", "tsp"],
  ])("accepts %j as %j", (text, unit) => {
    expect(check(text, text.includes("½") ? 1.5 : 1, unit).filter(isError)).toEqual([]);
  });
  it.each([["1 t salt", "tbsp"], ["1 T salt", "tsp"], ["1 T salt", "t"], ["1 lb T-bone, don't trim", "tbsp"], ["1 lb T-bone, don't trim", "tsp"]])(
    "rejects %j as %j",
    (text, unit) => expect(check(text, 1, unit).map((f) => f.rule)).toEqual(["UNIT_NOT_IN_TEXT"]),
  );
  it("tells two spoons in one quote apart", () => {
    expect(check("1 T butter or 2 t oil", 1, "tbsp")).toEqual([]);
    expect(check("1 T butter or 2 t oil", 1, "tsp").map((f) => f.rule)).toEqual(["AMOUNT_UNIT_MISMATCH"]);
  });
  it("goes by the recipe when the quote changes the case", () => {
    const recipe = "Soup\n1 T salt\nWater";
    expect(check("1 t salt", 1, "tbsp", null, recipe)).toEqual([]);
    const [failure] = check("1 t salt", 1, "tsp", null, recipe);
    expect(failure.message).toBe('unit "tsp" is not in "1 T salt". Do not convert or assume units. A capital "T" means "tbsp".');
  });
  it("warns when the whole recipe is in capitals", () => {
    expect(check("2 T SUGAR", 2, "tbsp").map((f) => f.rule)).toEqual(["UNIT_UNCLEAR"]);
    expect(check("2 T MSG", 2, "tbsp", null, "Add 2 T MSG")).toEqual([]);
  });
});

describe("servings need words that say so", () => {
  const rules = (s: Parameters<typeof servings>[0], recipe: string) => checkServings(servings(s), recipe).map((f) => f.rule);
  it("does not take an ingredient count for servings", () => {
    const [failure] = checkServings(servings({ value: 4, source_text: "4 eggs" }), "4 eggs, 1 cup milk");
    expect(failure.message).toContain("return null for every field");
    expect(failure.message).toContain("approximate");
    expect(failure.message).toContain("false");
    expect(rules({}, "4 eggs, 1 cup milk")).toEqual([]);
  });
  it.each([
    ["Serve 4 eggs on toast.", "Serve 4", 4],
    ["Serve 4 eggs on toast. Serves 4.", "Serve 4", 4],
    ["Makes 12 pancakes.", "Makes 12", 12],
    ["Makes 12 pancakes. Serves 12.", "Makes 12", 12],
    ["Serves 6-8.", "Serves 6", 6],
    ["6 to 8 servings", "8 servings", 8],
  ] as const)("rejects a quote that changes the meaning of %j", (recipe, source_text, value) => {
    expect(rules({ value, source_text }, recipe)).toEqual(["SERVINGS_SOURCE"]);
  });
  it("accepts short quotes that keep the meaning of the original", () => {
    expect(rules({ value: 4, source_text: "Serve 4" }, "Serve 4 people with rice.")).toEqual([]);
    expect(rules({ value: 12, source_text: "Makes 12" }, "Makes 12 servings.")).toEqual([]);
    expect(rules({ value: 6, max: 8, source_text: "Serves 6-8" }, "Soup. SERVES 6–8 people.")).toEqual([]);
  });
  it.each(["Serves 6-8", "6 to 8 servings", "Serves between 6 and 8"])("requires both ends of %j", (source_text) => {
    expect(rules({ value: 6, source_text }, source_text)).toEqual(["SERVINGS_SOURCE"]);
    expect(rules({ value: 6, max: 8, source_text }, source_text)).toEqual([]);
  });
  it("does not let a single yield replace a range of servings", () => {
    const source_text = "Serves 6-8";
    expect(rules({ yield: { amount: 6, unit: "servings" }, source_text }, source_text)).toEqual(["SERVINGS_SOURCE"]);
  });
  it("keeps a serving range even when the answer only quotes the yield", () => {
    const recipe = "Makes 12 pancakes. Serves 6-8";
    const made = { amount: 12, unit: "pancakes" };
    expect(rules({ yield: made, source_text: "Makes 12 pancakes" }, recipe)).toEqual(["SERVINGS_SOURCE"]);
    expect(rules({ yield: made, value: 6, max: 8, source_text: recipe }, recipe)).toEqual([]);
  });
  it("rejects an upper bound without a serving count", () => {
    expect(rules({ max: 8 }, "4 eggs")).toEqual(["SERVINGS_SOURCE"]);
  });
  it("points at the words that do say so", () => {
    expect(checkServings(servings({ value: 6, max: 8, source_text: "6-8" }), CHILI)[0].message).toContain('The recipe says "serves 6-8".');
  });
  it.each([
    "To serve 4", "Enough to serve 4 people", "Serves (4)", "Serves a family of 4", "Makes enough for 4", "4 servings", "Servings: 4", "Yield: 4 servings",
    "4 main-course servings", "Makes 2 loaves (4 servings)", "Makes 24 cookies, serves 4", "Makes approx. 4", "Serves 4 with 2 eggs each",
    "Servings\n4", "Yield:\n4 servings", "4\nservings", "Total time: 30 minutes. 4 servings.", "Servings Per Recipe: 4", "Serving(s): 4", "Serve: 4",
    "Serves 4 - 30 minutes", "4 dinner servings", "4 (1-cup) servings", "4 half-cup servings", "4+ servings", "4 or more servings", "Yield: 4",
    "Servings: 4 Calories: 320", "Calories: 320 Servings: 4", "Will serve 4 hungry people", "Will serve a family of 4", "This should feed 4 easily",
    "Makes 4 1-cup servings", "4 1-cup servings", "Makes 4 dinner portions", "Yield: 4 servings (2 tacos each)", "4 portions", "Serving 4", "Makes 4 (3-oz) portions", "Yield: 4 | Serving Size: 1",
  ])("reads 4 in %j", (text) => {
    expect(rules({ value: 4, source_text: text }, text)).toEqual([]);
    expect(rules({}, text)).toEqual(["SERVINGS_SOURCE"]);
  });
  it.each([
    "Serve with 4 eggs", "To serve, 4 eggs", "Serve 4 eggs on toast", "Divide into 4 oz portions", "Serving size: 4 cups", "Lemon, for serving\n4 tbsp butter", "for 4 people",
    "Calories per serving: 4", "1 serving = 4 calories", "Divide the dough into 4 large portions", "4 salmon portions", "4 (6 oz) portions halibut", "Form 4 large portions.", "Serve half, freeze half",
  ])("finds no servings in %j", (text) => {
    expect(rules({}, text)).toEqual([]);
    expect(rules({ value: 4, source_text: text }, text)).toEqual(["SERVINGS_SOURCE"]);
  });
  it("takes only the number that is served or made", () => {
    expect(rules({ value: 2, source_text: "Serves 4 with 2 eggs each" }, "Serves 4 with 2 eggs each")).toEqual(["SERVINGS_SOURCE"]);
    expect(rules({ value: 4, max: 6, source_text: "Serves 4, with 6 eggs" }, "Serves 4, with 6 eggs")).toEqual(["SERVINGS_SOURCE"]);
    const pies = (amount: number) => rules({ yield: { amount, unit: "pie" }, source_text: "Makes one 9-inch pie" }, "Makes one 9-inch pie");
    expect([pies(1), pies(9)]).toEqual([[], ["SERVINGS_SOURCE"]]);
  });
  it("does not take items for people", () => {
    const text = "Makes 24 cookies. Serves 12.";
    expect(rules({ value: 24, source_text: "Makes 24 cookies" }, text)).toEqual(["SERVINGS_SOURCE"]);
    expect(checkServings(servings({ value: 24, source_text: "Makes 24 cookies" }), text)[0].message).toContain('quote "serves 12" instead');
    expect(rules({ value: 12, yield: { amount: 24, unit: "cookies" }, source_text: "Makes 24 cookies. Serves 12" }, text)).toEqual([]);
  });
  it("reads a single serving", () => {
    expect(rules({}, "Makes one loaf")).toEqual(["SERVINGS_SOURCE"]);
    expect(rules({}, "Makes a loaf")).toEqual([]);
    expect(rules({ value: 1, source_text: "Makes a single serving" }, "Makes a single serving")).toEqual([]);
    for (const text of ["Makes 1 serving", "Yield: 1 serving"]) {
      expect(rules({ value: 1, source_text: text }, text)).toEqual([]);
      expect(rules({}, text)).toEqual(["SERVINGS_SOURCE"]);
    }
  });
  it("reads the pieces in a pan or a batch", () => {
    for (const text of ["Makes one pan (16 brownies)", "Makes a 9x13 pan of 16 brownies", "Makes 1 batch, 16 brownies", "Makes a big batch, about 16 brownies", "This will make 16 brownies"]) {
      expect(rules({ yield: { amount: 16, unit: "brownies" }, source_text: text }, text)).toEqual([]);
      expect(rules({}, text)).toEqual(["SERVINGS_SOURCE"]);
    }
  });
  it("does not take a number from the next label", () => {
    for (const [text, value] of [["Servings: 4 Calories: 320", 320], ["Calories: 320 Servings: 4", 320], ["Yield: 4 servings (2 tacos each)", 2]] as const) {
      expect(rules({ value, source_text: text }, text)).toEqual(["SERVINGS_SOURCE"]);
    }
  });
  it("shows words that can be quoted", () => {
    const [failure] = checkServings(servings(), "Makes approx. 12 cookies");
    expect(failure.message).toContain('"makes approx. 12 cookies"');
  });
  it("reads ranges", () => {
    for (const text of ["4—6 servings", "Serves between 4 and 6", "Serves 4 to 6", "Serves 4, maybe 6"]) expect(rules({ value: 4, max: 6, source_text: text }, text)).toEqual([]);
    expect(rules({ value: 6, source_text: "Half a dozen servings" }, "Half a dozen servings")).toEqual([]);
  });
});
