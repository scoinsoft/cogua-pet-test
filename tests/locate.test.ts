import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { locateAll, matches } from "../src/core/locate";
import { SAMPLES } from "../src/core/samples";

const found = (quote: string, recipe: string) => {
  const span = matches(quote, recipe)[0];
  return span && recipe.slice(...span);
};

it.each(SAMPLES.map((s) => [s.id, s.text] as const))("places every gold quote of %s", (id, text) => {
  const gold = JSON.parse(readFileSync(`eval/gold/${id}.json`, "utf8")) as { ingredients: { source_text: string }[] };
  expect(gold.ingredients.length).toBeGreaterThan(0);
  for (const { source_text } of gold.ingredients) expect(found(source_text, text)).toBe(source_text);
});

it.each([
  ["1 1/2 cups lentils", "Soup: 1½ cups lentils, salt", "1½ cups lentils"],
  ["2-3 carrots", "lentils, 2–3 carrots, salt", "2–3 carrots"],
  ["grandma's stock", "2 cups Grandma’s Stock.", "Grandma’s Stock"],
  ["salt and pepper", "SALT  and\npepper to taste", "SALT  and\npepper"],
  ["1 cup milk", "1\u00a0cup milk", "1\u00a0cup milk"],
  ["parmesan?? lots", "juice, parmesan?? lots. the", "parmesan?? lots"],
  ["1/2 cup butter", "Serves 4\n1/2 cup butter", "1/2 cup butter"],
  ["1/2 cup butter", "Bake at 350\n½ cup butter", "½ cup butter"],
  ["(8oz)", "spaghetti (8oz), garlic", "(8oz)"],
])("finds %j written differently", (quote, recipe, raw) => {
  expect(found(quote, recipe)).toBe(raw);
});

it.each([
  ["2 oz stock", "12 oz stock"],
  ["5 oz stock", "1.5 oz stock"],
  ["1/2 cups lentils", "1½ cups lentils"],
  ["1/2 cups lentils", "1 1/2 cups lentils"],
  ["1/2 cups lentils", "1-1/2 cups lentils"],
  ["200", "200g flour"],
  ["salt", "Salted caramel"],
  ["2 eggs", "3 eggs"],
  ["", "3 eggs"],
])("does not mark %j in %j", (quote, recipe) => {
  expect(matches(quote, recipe)).toEqual([]);
});

it("skips a bad match and takes the next one", () => {
  const recipe = "Salted caramel: salt";
  expect(matches("salt", recipe)).toEqual([[16, 20]]);
});

it("prefers words that no other entry uses, and shares them when it must", () => {
  expect(locateAll(["salt", "salt"], "salt for the pot, salt for the sauce")).toEqual([[0, 4], [18, 22]]);
  expect(locateAll(["salt", "salt"], "salt to taste")).toEqual([[0, 4], [0, 4]]);
});

it("takes the word in the list and not the one in the title", () => {
  const recipe = "Lemon garlic pasta: 200g pasta, garlic, salt";
  const spans = locateAll(["200g pasta", "garlic", "salt"], recipe);
  expect(spans[1]).toEqual([32, 38]);
});
