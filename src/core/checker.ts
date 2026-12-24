import { norm } from "./normalize";
import { COUNT_WORDS, digitTokens, formatTokens, includesNumber, numericTokens, startsWithQuantity } from "./numbers";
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

// One whole word or number, in normalised text: "stock", "baker's", "200g",
// "1,000", ".5", "1/2", "1 1/2". A range such as "2-3" is two numbers.
const CHAR = "[\\p{L}\\p{M}\\p{N}]";
const TOKEN_RE = new RegExp(
  `(?:\\d+[ -]+(?=\\d+ ?/ ?\\d))?(?:(?<!${CHAR}|\\.)\\.(?=\\d))?${CHAR}+` +
    `(?:(?:(?<=\\d)(?:[.,]| ?/ ?)(?=\\d)|'(?=\\p{L}))${CHAR}+)*`,
  "gu",
);

/**
 * Is the quote in the recipe? "cut" means that it is only there as part of a
 * longer word or number, as "2 oz stock" is in "12 oz stock".
 *
 * This does not use matches() in locate.ts, which also finds nothing when it
 * cannot map a quote back to the raw text. Here that would reject a good quote.
 */
export function findQuote(quote: string, recipe: string): "whole" | "cut" | "missing" {
  const wanted = norm(quote);
  if (wanted.length < 2) return "missing";

  // Line by line, because "Serves 4" above "1/2 cup butter" is not "4 1/2".
  // Joined with spaces, the lines are the same text as norm(recipe).
  const lines = recipe.split(/[\r\n\u2028\u2029]+/).map(norm).filter(Boolean);
  const text = lines.join(" ");
  const inside = new Set<number>();
  let lineStart = 0;
  for (const line of lines) {
    for (const token of line.matchAll(TOKEN_RE)) {
      for (let i = 1; i < token[0].length; i++) inside.add(lineStart + token.index + i);
    }
    lineStart += line.length + 1;
  }

  let at = text.indexOf(wanted);
  if (at === -1) return "missing";
  for (; at !== -1; at = text.indexOf(wanted, at + 1)) {
    if (!inside.has(at) && !inside.has(at + wanted.length)) return "whole";
  }
  return "cut";
}

const isPositive = (n: number) => Number.isFinite(n) && n > 0;

const wordsOf = (text: string) => norm(text).split(/[^a-z0-9]+/).filter(Boolean);

/** The part of the recipe that shares most words with a quote that was not found. */
function nearestClause(quote: string, recipe: string): string | null {
  const wanted = new Set(wordsOf(quote));
  let best: string | null = null;
  let bestScore = 0;
  for (const clause of recipe.split(/[;\n]|,(?!\d)|\.(?=\s|$)/)) {
    const score = wordsOf(clause).filter((w) => wanted.has(w)).length;
    if (score > bestScore) [best, bestScore] = [clause.trim(), score];
  }
  return best;
}

function checkSource(field: string, quote: string, recipe: string): RuleFailure[] {
  const found = findQuote(quote, recipe);
  if (found === "whole") return [];
  const near = nearestClause(quote, recipe);
  return [
    error(
      "SOURCE_NOT_FOUND",
      (found === "cut"
        ? `${field} ${show(quote)} starts or ends in the middle of a word or number. Quote the whole word or number.`
        : `${field} ${show(quote)} is not in the recipe. Copy the characters exactly.`) +
        (near ? ` The closest text in the recipe is ${show(near)}.` : ""),
    ),
  ];
}

type Quantity = { amount: number | null; amount_max: number | null; unit: string | null };

/** `main` is given for an alternative, whose quantity may lean on the main one. */
function checkQuantity(q: Quantity, amountText: string, main?: Ingredient): RuleFailure[] {
  const failures: RuleFailure[] = [];
  const tokens = numericTokens(amountText);
  const p = main ? "alternative." : "";
  const quote = show(amountText);

  /** What to do when the text holds no number at all. */
  const noNumber = (value: number) =>
    main && value !== main.amount && includesNumber(numericTokens(main.source_text), value)
      ? `If ${value} belongs to the alternative, alternative.text must include it. Otherwise ${p}amount and ${p}unit must both be null.`
      : `There is no number there, so ${p}amount and ${p}unit must both be null.`;

  for (const [field, value] of [["amount", q.amount], ["amount_max", q.amount_max]] as const) {
    if (value === null) continue;
    if (!isPositive(value)) {
      failures.push(error("AMOUNT_INVALID", `${p}${field} must be a number above 0 or null, got ${show(value)}.`));
    } else if (!includesNumber(tokens, value)) {
      const why =
        field === "amount_max" && !tokens.some((t) => t > (q.amount ?? 0))
          ? `${p}amount_max must be null.`
          : tokens.length > 0 ? `The numbers there are: ${formatTokens(tokens)}.` : noNumber(value);
      failures.push(error("AMOUNT_NOT_IN_TEXT", `${p}${field} ${value} is not in ${quote}. ${why}`));
    }
  }
  if (q.amount_max !== null && (q.amount === null || q.amount_max <= q.amount)) {
    failures.push(error("AMOUNT_INVALID", `${p}amount_max ${q.amount_max} must be above ${p}amount, or null when there is no range.`));
  }

  const isMissing = q.amount === null && (digitTokens(amountText).length > 0 || startsWithQuantity(amountText));
  if (isMissing) {
    failures.push(error("AMOUNT_MISSING", `${p}amount is null but ${quote} contains a quantity (${formatTokens(tokens)}).`));
  }

  if (q.unit !== null) {
    const unit = canonUnit(q.unit);
    const unitText = main ? `${main.source_text} ${amountText}` : amountText;
    if (unit === null) {
      failures.push(
        error(
          "UNIT_UNKNOWN",
          `${p}unit ${show(q.unit)} is not a real unit. Use one of: ${UNIT_NAMES.join(", ")}. ` +
            `Use null when things are only counted, as in "2 eggs".`,
        ),
      );
    } else if (!unitAppearsIn(unit, unitText)) {
      const shown = main && norm(main.source_text).includes(norm(amountText)) ? main.source_text : unitText;
      failures.push(error("UNIT_NOT_IN_TEXT", `${p}unit ${show(q.unit)} is not in ${show(shown)}. Do not convert or assume units.`));
    }
    if (q.amount === null) {
      // Each case names an answer that passes, or the model swaps one mistake
      // for the other until the tries run out.
      let advice = `${quote} gives no quantity for it. Set ${p}unit to null too.`;
      if (isMissing) advice = `Set ${p}amount to the number in ${quote} (${formatTokens(tokens)}).`;
      else if (tokens.length > 0 && unit !== null && unitAppearsIn(unit, amountText)) {
        advice = `Set ${p}amount to ${formatTokens(tokens)}, or set ${p}unit to null${main ? "" : " and put the wording in note"}.`;
      }
      failures.push(error("UNIT_WITHOUT_AMOUNT", `${p}unit is ${show(q.unit)} but ${p}amount is null. ${advice}`));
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
    ...checkQuantity(ing, ing.source_text),
  ];

  const alt = ing.alternative;
  if (alt) {
    const altFailures = [
      ...checkSource("alternative.text", alt.text, recipe),
      // "1 tbsp chili powder (2 if you like it hot)": the unit of the second
      // quantity is stated only once, so it is looked up in the whole quote.
      ...checkQuantity({ ...alt, amount_max: null }, alt.text, ing),
    ];
    if (norm(alt.text) === norm(ing.source_text)) {
      altFailures.push(error("ALTERNATIVE_INVALID", "alternative.text must be only the alternative, not the whole source_text."));
    }
    failures.push(...altFailures.map((f) => error("ALTERNATIVE_INVALID", f.message)));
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

// "Serve within 30 minutes" and "serve in 5 to 10 minutes" are not servings.
const NOT_TIME = "(?![\\w-]*(?:\\s*(?:to|or)\\s+\\w+)?[\\s-]*(?:min(?:ute)?s?|h(?:ou)?rs?|days?|weeks?|seconds?|degrees?)\\b)";
const NUMBER = `(?:(?<!\\d)\\d+|\\b(?:${COUNT_WORDS.join("|")})\\b)${NOT_TIME}`;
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
  const found = s.source_text === null ? "missing" : findQuote(s.source_text, recipe);
  if (found === "cut") {
    return [bad(`servings source_text ${show(s.source_text)} starts or ends in the middle of a word or number. Quote the whole word or number.`)];
  }
  if (s.source_text === null || found === "missing") {
    return [bad(`servings must quote the recipe exactly in source_text, got ${show(s.source_text)}. If the recipe does not say, return null for every field. Do not estimate.`)];
  }

  const failures: RuleFailure[] = [];
  const tokens = numericTokens(s.source_text);
  // "Makes two dozen cookies" is 24 cookies or 2 "dozen cookies".
  const countsDozens = /\bdoz(?:ens?)?\b/i.test(s.yield?.unit ?? "");
  const yields = countsDozens ? tokens.map((t) => t / 12) : tokens;
  for (const [field, n] of [["value", s.value], ["max", s.max], ["yield.amount", s.yield?.amount ?? null]] as const) {
    if (n === null) continue;
    if (!isPositive(n)) failures.push(bad(`servings ${field} must be above 0, got ${n}.`));
    else if (!includesNumber(field === "yield.amount" ? yields : tokens, n)) {
      const numbers =
        field === "yield.amount" && countsDozens && tokens.length > 0
          ? ` The unit already says dozen, so the amount must be: ${formatTokens(yields)}.`
          : tokens.length > 0 ? ` The numbers there are: ${formatTokens(tokens)}.` : "";
      failures.push(bad(`servings ${field} ${n} is not in ${show(s.source_text)}.${numbers}`));
    }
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
