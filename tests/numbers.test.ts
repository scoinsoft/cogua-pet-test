import { describe, expect, it } from "vitest";
import { formatTokens, measures, numericTokens, startsWithQuantity } from "../src/core/numbers";

const reads = (text: string) => formatTokens(numericTokens(text));

describe("numericTokens", () => {
  it.each([
    // Sums
    ["two and a half cups", "2.5"],
    ["2-and-a-half cups", "2.5"],
    ["1 & 1/2 cups", "1.5"],
    ["one and three quarters cups", "1.75"],
    ["a pound and a quarter of beef", "1.25"],
    // Parts of one
    ["two thirds cup", "0.667"],
    ["an eighth of a teaspoon", "0.125"],
    ["a 1/2 cup sugar", "0.5"],
    ["a scant half cup", "0.5"],
    // Dozens
    ["a dozen eggs", "12"],
    ["a half dozen eggs", "6"],
    ["one and a half dozen eggs", "18"],
    ["a dozen and a half eggs", "18"],
    ["2-3 dozen cookies", "24, 36"],
    ["a dozen or two dozen", "12, 24"],
    // Tens
    ["twenty four oysters", "24"],
    ["a twenty-four-ounce jar", "1, 24"],
    ["twenty four-ounce cans", "20, 4"],
    // Sizes, where the parts may be the real numbers
    ["three quarter-pound patties", "3, 0.25, 0.75"],
    ["one and a half-pound lobster", "1, 0.5, 1.5"],
    ["a half-pint jar", "1, 0.5"],
    ["an 8 oz can", "1, 8"],
    // Not combined
    ["1 cup and a half teaspoon", "1, 0.5"],
    ["1 can and half the juice", "1, 0.5"],
    ["2, and half a lemon", "2, 0.5"],
    ["1 cup half-and-half", "1"],
    ["1 onion, cut into quarters", "1"],
    ["about half a box of spaghetti (8oz)", "0.5, 8"],
    ["three quarter cup rice", "0.75"],
    ["one and a half inch piece of ginger", "1, 0.5, 1.5"],
    ["one and a half litre bottle of cola", "1, 0.5, 1.5"],
    // Sums after a unit
    ["a cup and three quarters of sugar", "1.75"],
    ["1 tsp and three quarters of a cup", "1, 0.75"],
    ["juice of 1 and half the zest", "1, 0.5"],
    ["2 dozens eggs", "24"],
    ["dozens of clams", ""],
    // An implied one before another number
    ["juice of a lemon, about a third of a cup", "1, 0.333"],
    ["black beans, a fifteen-ounce can", "1, 15"],
    ["pinch of saffron, about twenty threads", "1, 20"],
    ["a little jar of capers", "1"],
    ["a little oil", ""],
    ["seventy percent dark chocolate", ""],
    ["00 flour for dusting", ""],
    ["1/0 cup", ""],
    // One, or nothing
    ["juice of a lemon", "1"],
    ["pinch of salt", "1"],
    ["a few sprigs", ""],
    ["a hundred grams", ""],
    ["2% milk", ""],
    ["", ""],
  ])("reads %j as %j", (text, expected) => expect(reads(text)).toBe(expected));
});

it("knows a stated quantity from an implied one", () => {
  for (const text of ["half a lemon", "a dozen eggs", "a couple of eggs", "2 eggs"]) expect(startsWithQuantity(text)).toBe(true);
  for (const text of ["a pinch of salt", "half-and-half", "juice of 1 lemon", ""]) expect(startsWithQuantity(text)).toBe(false);
});

describe("measures", () => {
  const bound = (text: string) => {
    const { numbers, loose } = measures(text);
    return [numbers.map((m) => [m.value, ...m.units].join(" ")).join(", "), loose.join(", ")];
  };
  it.each([
    ["1 (15 oz) can beans", "1, 15 oz", "can"],
    ["half a box of spaghetti (8oz)", "0.5 box, 8 oz", ""],
    ["three quarters of a cup sugar", "0.75 cup", ""],
    ["a cup and a half of flour", "1.5 cup", ""],
    ["2 large cans", "2", "can"],
    ["pinch of salt", "1 pinch", ""],
    ["one half-pint jar cream", "1, 0.5 pint, 0.5 pint", "jar"],
    ["8 fl. oz cream", "8 fl oz oz", ""],
    ["1 15 can", "1, 15", "can"],
  ])("binds %j", (text, numbers, loose) => expect(bound(text)).toEqual([numbers, loose]));
  it("lends the unit of a range and keeps the first number free", () => {
    expect(measures("2 to 3 cups").numbers[0]).toMatchObject({ value: 2, free: true, lent: ["cup"], upTo: 3 });
  });
});
