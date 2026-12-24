import type { Ingredient } from "./schema";

/**
 * Damages the first ingredient of the model's answer before the checker sees it,
 * to show or test the retry on demand. Only the damage is staged: the check and
 * the repair that follow are real. "always" damages every answer, so the
 * ingredient ends on the needs-a-look list.
 */
export const FAULTS = ["unit", "amount", "quote", "always"] as const;
export type Fault = (typeof FAULTS)[number];

export function injectFault(ingredients: Ingredient[], fault: Fault): Ingredient[] {
  const [first, ...rest] = ingredients;
  if (!first) return ingredients;
  if (fault === "amount") return [{ ...first, amount: 28 }, ...rest];
  if (fault === "quote") return [{ ...first, source_text: `some ${first.source_text}` }, ...rest];
  return [{ ...first, unit: "smidgen", amount: first.amount ?? 1 }, ...rest];
}
