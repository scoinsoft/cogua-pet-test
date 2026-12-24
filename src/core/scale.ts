import type { Ingredient } from "./schema";

export type Scaled = { amount: number | null; amountMax: number | null; alternative: number | null };

const times = (n: number | null, factor: number) => (n === null ? null : Math.round(n * factor * 100) / 100);

/** Amounts the recipe does not give stay null. Units are never converted. */
export function scaleIngredient(ing: Ingredient, base: number, target: number): Scaled {
  if (!(base > 0) || !(target > 0)) throw new RangeError("base and target must be above 0");
  const factor = target / base;
  return {
    amount: times(ing.amount, factor),
    amountMax: times(ing.amount_max, factor),
    alternative: times(ing.alternative?.amount ?? null, factor),
  };
}

const FRACTIONS: [number, string][] = [
  [1 / 8, "1/8"], [1 / 4, "1/4"], [1 / 3, "1/3"], [3 / 8, "3/8"], [1 / 2, "1/2"],
  [5 / 8, "5/8"], [2 / 3, "2/3"], [3 / 4, "3/4"], [7 / 8, "7/8"],
];

/** 1.5 -> "1 1/2", 0.33 -> "1/3", 0.4 -> "0.4". */
export function formatAmount(n: number): string {
  const whole = Math.floor(n);
  const fraction = FRACTIONS.find(([value]) => Math.abs(n - whole - value) < 0.006)?.[1];
  if (!fraction) return String(Math.round(n * 100) / 100);
  return whole > 0 ? `${whole} ${fraction}` : fraction;
}

export function formatQuantity(amount: number | null, max: number | null, unit: string | null): string {
  if (amount === null) return "";
  const range = max === null ? formatAmount(amount) : `${formatAmount(amount)} to ${formatAmount(max)}`;
  return unit ? `${range} ${unit}` : range;
}
