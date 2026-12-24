import { findQuote } from "@/core/checker";
import type { Fault } from "@/core/faults";
import { locateAll, overlaps, type Span } from "@/core/locate";
import { formatAmount, scaleIngredient } from "@/core/scale";
import { canonUnit } from "@/core/units";
import type { AttemptLog, CheckedIngredient, Ingredient, NeedsLook, ParseResult, RuleFailure, RuleId, Servings, Target, Usage } from "@/core/schema";

// What the page says about a result. Plain functions, so they can be tested
// without a browser.

/** A result together with the exact text it was read from. */
export type Reading = { id: number; sourceText: string; data: ParseResult };

/** 0 -> "A", 25 -> "Z", 26 -> "AA". */
export function letterAt(i: number): string {
  const last = String.fromCharCode(65 + (i % 26));
  return i < 26 ? last : letterAt(Math.floor(i / 26) - 1) + last;
}

type RowBase = { letter: string; index: number; name: string; quote: string };
export type PassedRow = RowBase & { kind: "passed"; ing: CheckedIngredient };
export type LookRow = RowBase & { kind: "look"; item: NeedsLook; last: Ingredient };
export type Row = PassedRow | LookRow;

const isIngredient = (last: NeedsLook["last"]): last is Ingredient => last !== null && "name" in last;

/**
 * Every ingredient in recipe order, including the ones that need a look, so
 * that none goes missing from the list. Letters follow this order and not the
 * raw index, which has gaps after a merge.
 */
export function rowsOf({ ingredients, needsLook }: ParseResult): Row[] {
  const passed = ingredients.map((ing) => ({ kind: "passed" as const, index: ing.index, name: ing.name, quote: ing.source_text, ing }));
  const look = needsLook.flatMap((item) =>
    typeof item.target === "number" && isIngredient(item.last)
      ? [{ kind: "look" as const, index: item.target, name: item.last.name, quote: item.last.source_text, item, last: item.last }]
      : [],
  );
  return [...passed, ...look].sort((a, b) => a.index - b.index).map((row, i) => ({ ...row, letter: letterAt(i) }));
}

/** The letter of an ingredient, or "servings". */
export type MarkKey = string;
export const SERVINGS_KEY = "servings";

export type Segment = { text: string; keys: MarkKey[] };

/** Cuts the recipe into marked and unmarked pieces. Quotes that overlap share one mark. */
export function segmentsOf(text: string, rows: Row[], servings: Servings): Segment[] {
  // An empty quote is never found, so a refused one gets no mark.
  const quoted = (quote: string) => (isInRecipe(quote, text) ? quote : "");
  const spans = locateAll(rows.map((row) => quoted(row.quote)), text);
  const found = rows.map((row, i) => ({ key: row.letter, span: spans[i] }));
  if (servings.source_text) found.push({ key: SERVINGS_KEY, span: locateAll([quoted(servings.source_text)], text)[0] });

  const marks: { span: Span; keys: MarkKey[] }[] = [];
  for (const { key, span } of found) {
    if (!span) continue;
    let mark = { span, keys: [key] };
    for (let i = marks.length - 1; i >= 0; i--) {
      const other = marks[i];
      if (!overlaps(other.span, mark.span)) continue;
      marks.splice(i, 1);
      mark = {
        span: [Math.min(other.span[0], mark.span[0]), Math.max(other.span[1], mark.span[1])],
        keys: [...other.keys, ...mark.keys],
      };
    }
    marks.push(mark);
  }

  const segments: Segment[] = [];
  let from = 0;
  for (const { span, keys } of marks.sort((a, b) => a.span[0] - b.span[0])) {
    if (span[0] > from) segments.push({ text: text.slice(from, span[0]), keys: [] });
    segments.push({ text: text.slice(...span), keys });
    from = span[1];
  }
  if (from < text.length) segments.push({ text: text.slice(from), keys: [] });
  return segments;
}

/** The checker's own test, so the page never vouches for a quote that it refused. */
export const isInRecipe = (quote: string, recipe: string) => findQuote(quote, recipe) === "whole";

// ---- Servings

export type ServingsMode = {
  /** unconfirmed: the AI gave an answer, and the checker did not accept it. */
  kind: "unknown" | "unconfirmed" | "range" | "known";
  title: string;
  /** What is counted: "servings", or "pancakes" for a yield. */
  noun: string;
  /** Null when only the user can say. */
  base: number | null;
  range: { min: number; max: number } | null;
};

export function servingsMode({ servings, needsLook }: ParseResult): ServingsMode {
  const { value, max, yield: made, approximate } = servings;
  const about = approximate ? "about " : "";
  if (value !== null) {
    const makes = made ? `, makes ${made.amount} ${made.unit}` : "";
    const people = max === null ? value : `${value} to ${max}`;
    const title = `Serves ${about}${people}${makes}`;
    // A range has two honest answers, so neither is chosen in advance.
    if (max !== null) return { kind: "range", title, noun: "servings", base: null, range: { min: value, max } };
    return { kind: "known", title, noun: "servings", base: value, range: null };
  }
  if (made) {
    return { kind: "known", title: `Makes ${about}${made.amount} ${made.unit}`, noun: made.unit, base: made.amount, range: null };
  }
  const rejected = needsLook.some((item) => item.target === "servings");
  return {
    kind: rejected ? "unconfirmed" : "unknown",
    title: rejected ? "We could not confirm how many this serves" : "How many does this serve?",
    noun: "servings",
    base: null,
    range: null,
  };
}

export type Count = { value: number | null; error: string | null };

/** Reads what a person types: "6", "1,5", "1.5" or "1,200". Empty is not an error. */
export function parseCount(text: string, min = 0, max = 10_000): Count {
  const typed = text.trim();
  if (typed === "") return { value: null, error: null };
  const plain = /^\d{1,3}(,\d{3})+(\.\d+)?$/.test(typed) ? typed.replaceAll(",", "") : typed.replace(",", ".");
  const value = /^\d*\.?\d+$|^\d+\.$/.test(plain) ? Number(plain) : NaN;
  if (value > 0 && value >= min && value <= max) return { value, error: null };
  const error = min > 0 ? `Enter a number from ${min} to ${max}.` : value > max ? `Enter ${max.toLocaleString("en-US")} or less.` : "Enter a number above 0.";
  return { value: null, error };
}

export type Scale = { from: number; to: number };

/** Scaled amounts as text. A tiny amount is never printed as 0. */
export function scaledText(ing: Ingredient, { from, to }: Scale): { amount: string | null; alternative: string | null } {
  const scaled = scaleIngredient(ing, from, to);
  const show = (original: number | null, rounded: number | null) => {
    if (original === null || rounded === null) return null;
    return (original * to) / from < 0.12 ? "under 1/8" : formatAmount(rounded);
  };
  const low = show(ing.amount, scaled.amount);
  const high = show(ing.amount_max, scaled.amountMax);
  return {
    amount: low !== null && high !== null && high !== low ? `${low} to ${high}` : low,
    alternative: show(ing.alternative?.amount ?? null, scaled.alternative),
  };
}

// ---- What happened

/** What each rule means to a cook. The exact message to the AI is in the log. */
const PLAIN: Record<RuleId, string> = {
  SOURCE_NOT_FOUND: "The quoted words are not in the recipe, or are cut off in the middle of a word or number.",
  SOURCE_DUPLICATE: "The same words were used for two ingredients.",
  AMOUNT_INVALID: "The amount is not a usable number.",
  AMOUNT_NOT_IN_TEXT: "The amount is not in the quoted words.",
  AMOUNT_MISSING: "The quoted words have an amount, but the answer left it out.",
  UNIT_UNKNOWN: "The unit is not a real unit.",
  UNIT_NOT_IN_TEXT: "The unit is not in the quoted words.",
  UNIT_WITHOUT_AMOUNT: "There is a unit but no amount.",
  AMOUNT_UNIT_MISMATCH: "The amount and the unit do not belong together in the quoted words.",
  NAME_INVALID: "The name is more than just the food.",
  ALTERNATIVE_INVALID: "The alternative does not match the recipe.",
  SERVINGS_SOURCE: "The servings do not match the recipe.",
  NO_INGREDIENTS: "The AI returned no ingredients.",
  NOT_RETURNED: "The AI did not send back a corrected entry.",
  NO_USABLE_OUTPUT: "The AI’s answer could not be used.",
  NAME_NOT_IN_TEXT: "The name is not in the quoted words.",
  AMOUNT_UNIT_UNSURE: "More than one number in the quoted words could go with the unit.",
  UNIT_UNCLEAR: "The recipe is in capitals, so “T” was read as a tablespoon. It could be a teaspoon.",
  WILL_NOT_SCALE: "No amount in the recipe, so this will not scale.",
};

export const plainFailures = (failures: RuleFailure[]): string[] => [...new Set(failures.map((f) => PLAIN[f.rule]))];

/** Warnings that ask the cook to look. An amount that is not given already says so in its row. */
const TO_CHECK = { AMOUNT_UNIT_UNSURE: "amount", UNIT_UNCLEAR: "unit", NAME_NOT_IN_TEXT: "name" } as const;
type ToCheck = keyof typeof TO_CHECK;
const isToCheck = (rule: RuleId): rule is ToCheck => Object.hasOwn(TO_CHECK, rule);

/** What to check in an entry that passed: "amount", "unit" or "name", and why. */
export const checksOf = (ing: CheckedIngredient): { what: string; why: string }[] =>
  ing.warnings.flatMap(({ rule }) =>
    isToCheck(rule) ? [{ what: TO_CHECK[rule], why: rule === "NAME_NOT_IN_TEXT" ? `The name “${ing.name}” is not in the quoted words.` : PLAIN[rule] }] : [],
  );

/** Units as a cook writes them. The capital sets a tablespoon apart from a teaspoon. */
export function unitLabel(unit: string | null): string | null {
  const standard = unit === null ? null : (canonUnit(unit) ?? unit);
  return standard === "tbsp" ? "Tbsp" : standard;
}

/**
 * What failed on a try, in plain words. When the answer could not be used,
 * nothing in it was checked, and the log still lists the failures from before.
 */
export const failuresOn = (attempt: AttemptLog, failures: RuleFailure[]): string =>
  attempt.stopReason === "end_turn" ? plainFailures(failures).join(" ") : PLAIN.NO_USABLE_OUTPUT;

const failedOn = ({ attempts }: ParseResult, target: Target) =>
  attempts.filter((a) => a.errorsAfter.some((e) => e.target === target)).map((a) => a.attempt);

/** What was wrong with an entry before it passed, one line per try. */
export function pastFailures(result: ParseResult, row: PassedRow): { attempt: number; text: string }[] {
  return result.attempts
    .filter((a) => a.attempt < row.ing.passedOn)
    .flatMap((a) => {
      const own = a.errorsAfter.find((e) => e.target === row.index);
      return own ? [{ attempt: a.attempt, text: failuresOn(a, own.failures) }] : [];
    });
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** One sentence or two that add up: every ingredient is counted exactly once. */
export function outcomeText(result: ParseResult, rows: Row[]): string {
  if (rows.length === 0) return "We could not read this recipe.";
  const passed = rows.filter((r): r is PassedRow => r.kind === "passed");
  const look = rows.length - passed.length;
  const sentences = [`${count(rows.length, "ingredient", "ingredients")}.`];
  const rereads = failedOn(result, "recipe");
  // When a whole answer was unusable, nothing in it was "fixed".
  const start = rereads.length === 0 ? 1 : Math.max(...rereads) + 1;
  if (rereads.length > 0) sentences.push(rereads.length === 1 ? "The first answer could not be used." : "The first two answers could not be used.");

  const tries = [...new Set(passed.map((r) => r.ing.passedOn))].sort();
  const servingsLook = result.needsLook.some((item) => item.target === "servings");
  if (look === 0 && tries.length === 1 && tries[0] === start) {
    const first = start === 1 && result.attempts.length === 1 && !servingsLook;
    sentences.push(first ? "All passed on the first try." : start > 1 ? `All passed on try ${start}.` : "All passed.");
  } else {
    const parts = tries.map((t) => `${passed.filter((r) => r.ing.passedOn === t).length} ${t === start ? "passed" : `fixed on try ${t}`}`);
    if (look > 0) parts.push(count(look, "needs a look", "need a look"));
    sentences.push(`${parts.join(", ")}.`);
  }

  if (servingsLook) sentences.push("The servings need a look.");
  else if (failedOn(result, "servings").length > 0) sentences.push(`Servings fixed on try ${Math.max(...failedOn(result, "servings")) + 1}.`);
  for (const what of Object.values(TO_CHECK)) {
    const n = passed.filter((r) => checksOf(r.ing).some((c) => c.what === what)).length;
    if (n > 0) sentences.push(`${count(n, what, `${what}s`)} to check.`);
  }
  return sentences.join(" ");
}

const PLANTED: Record<Fault, string> = {
  unit: "a fake unit",
  amount: "a wrong amount",
  quote: "a wrong quote",
  always: "a fake unit, on every try",
};
export const plantedName = (fault: string) => PLANTED[fault as Fault] ?? fault;

/** The page must not blame the AI for an error that was planted. */
export function plantedText({ attempts }: ParseResult): string | null {
  const fault = attempts.find((a) => a.faultInjected)?.faultInjected;
  return fault ? `Test mode: an error was planted in the first ingredient (${plantedName(fault)}).` : null;
}

export const targetName = (target: Target, rows: Row[]): string => {
  if (target === "recipe") return "The whole recipe";
  if (target === "servings") return "Servings";
  const row = rows.find((r) => r.index === target);
  return row ? `${row.letter} ${row.name}` : "An entry merged into its duplicate";
};

export const usd = (n: number) => `$${n.toFixed(4)}`;

/** "Tokens in" is the whole prompt, so it reads the same with a cold and a warm cache. */
export function tokenStats({ input, output, cacheRead, cacheWrite }: Usage): [label: string, value: string][] {
  const count = (n: number) => n.toLocaleString("en-US");
  return [
    ["Tokens in", count(input + cacheWrite + cacheRead)],
    ["read from cache", count(cacheRead)],
    ["written to cache", count(cacheWrite)],
    ["Tokens out", count(output)],
  ];
}
