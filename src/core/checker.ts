import { norm } from "./normalize";
import { digitTokens, includesNumber, numericTokens, NUMBER_WORDS } from "./numbers";
import type { Ingredient, RuleFailure, RuleId, Servings } from "./schema";
import { canonUnit, isMeasureWord, unitAppearsIn, UNIT_NAMES } from "./units";

// Pure functions, no AI. Error messages are sent to the model word for word, so
// each one says what is wrong and what would be right.
//
// Text from the model is only ever compared with String.includes. Building a
// RegExp from it would break on quotes such as "parmesan?? lots".

const error = (rule: RuleId, message: string): RuleFailure => ({ rule, severity: "error", message });
const warning = (rule: RuleId, message: string): RuleFailure => ({ rule, severity: "warning", message });
const show = (value: unknown) => JSON.stringify(value);

const isQuoted = (quote: string, recipe: string) =>
  norm(quote).length >= 2 && norm(recipe).includes(norm(quote));

const isPositive = (n: number) => Number.isFinite(n) && n > 0;

const wordsOf = (text: string) => norm(text).split(/[^a-z0-9]+/).filter(Boolean);

/** The part of the recipe that shares most words with a quote that was not found. */
function nearestClause(quote: string, recipe: string): string | null {
  const wanted = new Set(wordsOf(quote));
  let best: string | null = null;
  let bestScore = 0;
  for (const clause of recipe.split(/[,;\n]|\.(?=\s|$)/)) {
    const score = wordsOf(clause).filter((w) => wanted.has(w)).length;
    if (score > bestScore) [best, bestScore] = [clause.trim(), score];
  }
  return best;
}

function checkSource(field: string, quote: string, recipe: string): RuleFailure[] {
  if (isQuoted(quote, recipe)) return [];
  const near = nearestClause(quote, recipe);
  return [
    error(
      "SOURCE_NOT_FOUND",
      `${field} ${show(quote)} is not in the recipe. Copy the characters exactly.` +
        (near ? ` The closest text in the recipe is ${show(near)}.` : ""),
    ),
  ];
}

function checkQuantity(
  q: { amount: number | null; amount_max: number | null; unit: string | null },
  amountText: string,
  unitText: string,
): RuleFailure[] {
  const failures: RuleFailure[] = [];
  const tokens = numericTokens(amountText);

  for (const [field, value] of [["amount", q.amount], ["amount_max", q.amount_max]] as const) {
    if (value === null) continue;
    if (!isPositive(value)) {
      failures.push(error("AMOUNT_INVALID", `${field} must be a number above 0 or null, got ${show(value)}.`));
    } else if (!includesNumber(tokens, value)) {
      failures.push(
        error(
          "AMOUNT_NOT_IN_TEXT",
          `${field} ${value} is not in ${show(amountText)}. ` +
            (tokens.length > 0
              ? `The numbers there are: ${tokens.join(", ")}.`
              : "There is no quantity there, so it must be null."),
        ),
      );
    }
  }
  if (q.amount_max !== null && (q.amount === null || q.amount_max <= q.amount)) {
    failures.push(error("AMOUNT_INVALID", `amount_max ${q.amount_max} must be above amount, or null when there is no range.`));
  }

  const firstWord = wordsOf(amountText)[0] ?? "";
  if (q.amount === null && (digitTokens(amountText).length > 0 || NUMBER_WORDS.includes(firstWord))) {
    failures.push(error("AMOUNT_MISSING", `amount is null but ${show(amountText)} contains a quantity (${tokens.join(", ")}).`));
  }

  if (q.unit !== null) {
    const unit = canonUnit(q.unit);
    if (unit === null) {
      failures.push(
        error(
          "UNIT_UNKNOWN",
          `unit ${show(q.unit)} is not a real unit. Use one of: ${UNIT_NAMES.join(", ")}. ` +
            `Use null when things are only counted, as in "2 eggs".`,
        ),
      );
    } else if (!unitAppearsIn(unit, unitText)) {
      failures.push(error("UNIT_NOT_IN_TEXT", `unit ${show(q.unit)} is not in ${show(unitText)}. Do not convert or assume units.`));
    }
    if (q.amount === null) {
      failures.push(
        error("UNIT_WITHOUT_AMOUNT", `unit is ${show(q.unit)} but amount is null. Give the amount, or set unit to null and describe it in note.`),
      );
    }
  }
  return failures;
}

function checkName(name: string, sourceText: string): RuleFailure[] {
  const bad = (why: string) => [error("NAME_INVALID", `name ${show(name)} ${why}`)];
  const text = norm(name);
  if (text.length === 0 || text.length > 60) return bad("must be 1 to 60 characters.");
  if (isMeasureWord(text)) return bad("is a unit, not a food.");
  // "15 oz kidney beans" is wrong. "2% milk", "00 flour" and "7up" are names.
  const holdsQuantity = text.split(" ").some((word) => {
    const m = /^(\d[\d.,/-]*)([a-z]*)$/.exec(word);
    return m !== null && !/^0+$/.test(m[1]) && (m[2] === "" || canonUnit(m[2]) !== null);
  });
  if (holdsQuantity) return bad("contains a quantity. Keep only the food, and put sizes in note.");
  if (text === norm(sourceText) && digitTokens(text).length > 0) return bad("repeats source_text. Keep only the food.");
  return [];
}

export function checkIngredient(ing: Ingredient, recipe: string): RuleFailure[] {
  const failures = [
    ...checkSource("source_text", ing.source_text, recipe),
    ...checkName(ing.name, ing.source_text),
    ...checkQuantity(ing, ing.source_text, ing.source_text),
  ];

  const alt = ing.alternative;
  if (alt) {
    const altFailures = [
      ...checkSource("alternative.text", alt.text, recipe),
      // "1 tbsp chili powder (2 if you like it hot)": the unit of the second
      // quantity is stated only once, so it is looked up in the whole quote.
      ...checkQuantity({ ...alt, amount_max: null }, alt.text, `${ing.source_text} ${alt.text}`),
    ];
    if (norm(alt.text) === norm(ing.source_text)) {
      altFailures.push(error("ALTERNATIVE_INVALID", "alternative.text must be only the alternative, not the whole source_text."));
    }
    failures.push(
      ...altFailures.map((f) => error("ALTERNATIVE_INVALID", f.message.startsWith("alternative") ? f.message : `alternative: ${f.message}`)),
    );
  }

  const nameWords = wordsOf(ing.name);
  const source = norm(ing.source_text);
  if (!nameWords.some((w) => source.includes(w.replace(/s$/, "")))) {
    failures.push(warning("NAME_NOT_IN_TEXT", `"${ing.name}" does not appear in the quoted text.`));
  }
  if (ing.amount === null) {
    failures.push(warning("WILL_NOT_SCALE", "No amount in the recipe, so this will not scale."));
  }
  return failures;
}

/**
 * Failures for entries of `pending` that quote the same text as another entry.
 * Both sides are reported, because the model has to see both to merge them.
 */
export function checkDuplicates(pending: Ingredient[], accepted: Ingredient[] = []): Map<number, RuleFailure> {
  const failures = new Map<number, RuleFailure>();
  const all = [...accepted, ...pending];
  for (const ing of pending) {
    const twins = all.filter((o) => o !== ing && norm(o.source_text) === norm(ing.source_text));
    if (twins.length === 0) continue;
    failures.set(
      ing.index,
      error(
        "SOURCE_DUPLICATE",
        `source_text ${show(ing.source_text)} is also used by ${twins.map((t) => `index ${t.index} (${t.name})`).join(", ")}. ` +
          "If they are the same food, merge them into one entry and list the other index in merged_away. " +
          "If they are different foods, quote only the words for each one.",
      ),
    );
  }
  return failures;
}

const NUMBER = `(?:\\d|\\b(?:${NUMBER_WORDS.join("|")})\\b)`;
const SERVINGS_RE = new RegExp(
  `\\b(?:serves?|servings?|makes|yields?|feeds)\\b[^.\\n]*?${NUMBER}[^.\\n]*|\\d+\\s*(?:servings|portions)\\b`,
  "i",
);

export function checkServings(s: Servings, recipe: string): RuleFailure[] {
  const bad = (message: string) => error("SERVINGS_SOURCE", message);

  if (s.value === null && s.yield === null) {
    const hit = SERVINGS_RE.exec(recipe);
    return hit ? [bad(`servings are null but the recipe says ${show(hit[0].trim())}.`)] : [];
  }
  if (s.source_text === null || !isQuoted(s.source_text, recipe)) {
    return [bad(`servings must quote the recipe exactly in source_text, got ${show(s.source_text)}. If the recipe does not say, return null for every field. Do not estimate.`)];
  }

  const failures: RuleFailure[] = [];
  const tokens = numericTokens(s.source_text);
  for (const [field, n] of [["value", s.value], ["max", s.max], ["yield.amount", s.yield?.amount ?? null]] as const) {
    if (n === null) continue;
    if (!isPositive(n)) failures.push(bad(`servings ${field} must be above 0, got ${n}.`));
    else if (!includesNumber(tokens, n)) failures.push(bad(`servings ${field} ${n} is not in ${show(s.source_text)}.`));
  }
  if (s.max !== null && (s.value === null || s.max <= s.value)) {
    failures.push(bad(`servings max ${s.max} must be above value, or null when there is no range.`));
  }
  return failures;
}

/** Writes checked units in their standard form: "lbs" becomes "lb". */
export function canonicalise(ing: Ingredient): Ingredient {
  const fix = (unit: string | null) => (unit === null ? null : (canonUnit(unit) ?? unit));
  return {
    ...ing,
    unit: fix(ing.unit),
    alternative: ing.alternative && { ...ing.alternative, unit: fix(ing.alternative.unit) },
  };
}

export const isError = (f: RuleFailure) => f.severity === "error";
