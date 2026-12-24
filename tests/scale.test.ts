import { describe, expect, it } from "vitest";
import { formatAmount, formatQuantity, scaleIngredient } from "../src/core/scale";
import { ingredient } from "./helpers";

describe("scaling", () => {
  it("scales the amount, the range and the alternative together", () => {
    const garlic = ingredient({ amount: 3, amount_max: 4, unit: "clove", alternative: { text: "1 1/2 tsp jarred", amount: 1.5, unit: "tsp" } });
    expect(scaleIngredient(garlic, 4, 8)).toEqual({ amount: 6, amountMax: 8, alternative: 3 });
  });
  it("leaves unknown amounts unknown", () => {
    expect(scaleIngredient(ingredient({ amount: null, unit: null }), 4, 8).amount).toBeNull();
  });
  it("refuses a missing base instead of assuming one", () => {
    for (const base of [0, NaN]) expect(() => scaleIngredient(ingredient(), base, 4)).toThrow(RangeError);
  });
  it("writes kitchen fractions", () => {
    expect([1.5, 0.33, 0.25, 2, 0.4].map(formatAmount)).toEqual(["1 1/2", "1/3", "1/4", "2", "0.4"]);
    expect(formatQuantity(6, 8, "clove")).toBe("6 to 8 clove");
  });
});
