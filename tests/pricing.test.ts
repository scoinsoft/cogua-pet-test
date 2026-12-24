import { describe, expect, it } from "vitest";
import { claude } from "../src/core/claude";
import type { ModelId } from "../src/core/models";
import { costUsd } from "../src/core/pricing";

const million = 1_000_000;

describe("pricing", () => {
  it.each([
    ["claude-sonnet-5-6", 2 + 10 + 0.1 + 2.5],
    ["claude-haiku-5-5", 0.1 + 0.5 + 0.01 + 0.125],
  ] as const)("charges %s at its own price", (id, dollars) => {
    expect(costUsd(id, { input: million, output: million, cacheRead: million, cacheWrite: million })).toBeCloseTo(dollars, 10);
  });

  it("uses the price of the chosen model for the spend cap", () => {
    const worst = (id: ModelId) => claude(id).maxCost.extract("2 eggs", []);
    // Input, output and cache writes all differ by the same factor of 20.
    expect(worst("claude-sonnet-5-6") / worst("claude-haiku-5-5")).toBeCloseTo(20, 6);
  });
});
