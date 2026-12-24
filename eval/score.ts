import { norm } from "../src/core/normalize";
import { formatQuantity } from "../src/core/scale";
import type { Ingredient, ParseResult, Servings } from "../src/core/schema";

type Quantity = { amount: number | null; unit: string | null };
type GoldIngredient = Quantity & { name: string; also?: string[]; amount_max?: number; alternative: Quantity | null; source_text: string };
export type Gold = { servings: Pick<Servings, "value" | "max" | "yield">; ingredients: GoldIngredient[] };

export const FIELDS = ["name", "amount", "unit", "alternative", "quote"] as const;
export type Field = (typeof FIELDS)[number];

export type Mistake = { field: Field | "servings"; expected: string; got: string };
export type Line = { label: string; status: "right" | "wrong" | "missing" | "extra" | "needs a look"; mistakes: Mistake[] };
export type Score = {
  lines: Line[];
  servings: Mistake | null;
  right: number;
  expected: number;
  fields: Record<Field, number>;
  /** Expected ingredients with a wrong field. */
  wrong: number;
  /** Expected ingredients that are in no answer, not even on the needs-a-look list. */
  missing: number;
  /** Answers that match no expected ingredient. */
  extra: number;
  /** Everything on the needs-a-look list: ingredients, servings, or the whole recipe. */
  unresolved: number;
  /** Nothing is wrong, missing, extra or unresolved, and the servings are right. */
  perfect: boolean;
};

const nameKey = (name: string) => norm(name).split(/[^a-z0-9]+/).map((w) => w.replace(/s$/, "")).join(" ").trim();
const sameName = (gold: GoldIngredient, got: Ingredient) => [gold.name, ...(gold.also ?? [])].some((n) => nameKey(n) === nameKey(got.name));
const sameNumber = (a: number | null, b: number | null) => a === b || (a !== null && b !== null && Math.abs(a - b) < 1e-6);
const quantity = (q: Quantity | null) => (q ? formatQuantity(q.amount, null, q.unit) || "no amount" : "none");

const SAME: Record<Field, (gold: GoldIngredient, got: Ingredient) => boolean> = {
  name: sameName,
  amount: (g, i) => sameNumber(g.amount, i.amount) && sameNumber(g.amount_max ?? null, i.amount_max),
  unit: (g, i) => g.unit === i.unit,
  alternative: (g, i) =>
    g.alternative === null || i.alternative === null
      ? g.alternative === i.alternative
      : sameNumber(g.alternative.amount, i.alternative.amount) && g.alternative.unit === i.alternative.unit,
  quote: (g, i) => norm(g.source_text).includes(norm(i.source_text)) || norm(i.source_text).includes(norm(g.source_text)),
};
const SHOW: Record<Field, (x: GoldIngredient | Ingredient) => string> = {
  name: (x) => x.name,
  amount: (x) => formatQuantity(x.amount, x.amount_max ?? null, null) || "none",
  unit: (x) => x.unit ?? "none",
  alternative: (x) => quantity(x.alternative),
  quote: (x) => x.source_text,
};

/** Pairs by exact quote, then by name, then by overlapping quote. Each answer is used once. */
function pair(gold: GoldIngredient[], got: Ingredient[]): Map<GoldIngredient, Ingredient> {
  const pairs = new Map<GoldIngredient, Ingredient>();
  const left = new Set(got);
  const tests = [(g: GoldIngredient, i: Ingredient) => norm(g.source_text) === norm(i.source_text), sameName, SAME.quote];
  for (const matches of tests) {
    for (const g of gold) {
      if (pairs.has(g)) continue;
      const found = [...left].find((i) => matches(g, i));
      if (found) {
        pairs.set(g, found);
        left.delete(found);
      }
    }
  }
  return pairs;
}

const describe = (s: Gold["servings"]) =>
  [
    ...(s.value === null ? [] : [`serves ${s.value}${s.max === null ? "" : `-${s.max}`}`]),
    ...(s.yield ? [`makes ${s.yield.amount} ${s.yield.unit}`] : []),
  ].join(", ") || "not stated";

export function score(gold: Gold, result: ParseResult): Score {
  const pairs = pair(gold.ingredients, result.ingredients);
  const flagged = result.needsLook.flatMap((n) => (n.last && "name" in n.last ? [n.last] : []));
  const flaggedPairs = pair(gold.ingredients.filter((g) => !pairs.has(g)), flagged);
  const fields = Object.fromEntries(FIELDS.map((f) => [f, 0])) as Record<Field, number>;

  const lines = gold.ingredients.map((g): Line => {
    const got = pairs.get(g);
    const label = [quantity(g), g.name].join(" ");
    if (!got) return { label, status: flaggedPairs.has(g) ? "needs a look" : "missing", mistakes: [] };
    const mistakes: Mistake[] = [];
    for (const field of FIELDS) {
      if (SAME[field](g, got)) fields[field]++;
      else mistakes.push({ field, expected: SHOW[field](g), got: SHOW[field](got) });
    }
    return { label, status: mistakes.length === 0 ? "right" : "wrong", mistakes };
  });

  const used = new Set(pairs.values());
  for (const i of result.ingredients) {
    if (!used.has(i)) lines.push({ label: [quantity(i), i.name].join(" "), status: "extra", mistakes: [] });
  }
  const usedFlagged = new Set(flaggedPairs.values());
  for (const i of flagged) {
    if (!usedFlagged.has(i)) lines.push({ label: [quantity(i), i.name].join(" "), status: "needs a look", mistakes: [] });
  }

  const [want, have] = [describe(gold.servings), describe(result.servings)];
  // "Not stated" is only right if the checker agreed. A rejected guess is not a right answer.
  const servingsFlagged = result.needsLook.some((n) => n.target === "servings");
  const servings = want === have && !servingsFlagged ? null : { field: "servings" as const, expected: want, got: servingsFlagged ? "needs a look" : have };

  const count = (status: Line["status"]) => lines.filter((l) => l.status === status).length;
  const unresolved = result.needsLook.length;
  return {
    lines,
    servings,
    right: count("right"),
    expected: gold.ingredients.length,
    fields,
    wrong: count("wrong"),
    missing: count("missing"),
    extra: count("extra"),
    unresolved,
    perfect: servings === null && unresolved === 0 && lines.every((l) => l.status === "right"),
  };
}

export const SUMMARY_HEAD = ["recipe", "result", "right", "wrong", "missing", "extra", "unresolved", "servings", ...FIELDS];

/** One row of the summary, for one recipe or for all of them. "6/6" alone would hide an extra ingredient. */
export function summaryRow(name: string, scores: Score[]): string[] {
  const sum = (f: (s: Score) => number) => scores.reduce((total, s) => total + f(s), 0);
  const expected = sum((s) => s.expected);
  return [
    name,
    scores.every((s) => s.perfect) ? "ok" : "FAIL",
    `${sum((s) => s.right)}/${expected}`,
    ...[sum((s) => s.wrong), sum((s) => s.missing), sum((s) => s.extra), sum((s) => s.unresolved)].map(String),
    `${sum((s) => (s.servings ? 0 : 1))}/${scores.length}`,
    ...FIELDS.map((f) => `${sum((s) => s.fields[f])}/${expected}`),
  ];
}
