import { matches } from "./locate";
import { norm } from "./normalize";
import { digitTokens, formatTokens, includesNumber, measures, numericTokens, startsWithQuantity, type Measure } from "./numbers";
import type { Ingredient, RuleFailure, RuleId, Servings } from "./schema";
import { statedServings } from "./servings";
import { canonUnit, isMeasureWord, loneSpoons, spellSpoons, unitAppearsIn, UNIT_NAMES } from "./units";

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

type Quantity = { amount: number | null; amount_max: number | null; unit: string | null; alternativeAmount?: number | null };

/**
 * The quote in the recipe's own characters. Quotes are compared without case,
 * so a quote of "1 T salt" as "1 t salt" would turn a tablespoon into a teaspoon.
 */
function asWritten(quote: string, recipe: string): string {
  if (loneSpoons(quote).length === 0) return quote;
  const found = matches(quote, recipe).map((span) => recipe.slice(...span));
  const same = (text: string) => loneSpoons(text).join() === loneSpoons(quote).join();
  return found.length === 0 || found.some(same) ? quote : found[0];
}

const SPOON_LETTER: Record<string, [other: string, hint: string]> = {
  tsp: ["tbsp", 'A capital "T" means "tbsp".'],
  tbsp: ["tsp", 'A lowercase "t" means "tsp".'],
};

/** `main` is given for an alternative, whose quantity may lean on the main one. */
function checkQuantity(q: Quantity, rawText: string, main?: Ingredient): RuleFailure[] {
  const failures: RuleFailure[] = [];
  const amountText = spellSpoons(rawText);
  const mainText = main ? spellSpoons(main.source_text) : "";
  const tokens = numericTokens(amountText);
  const p = main ? "alternative." : "";
  const quote = show(rawText);

  /** What to do when the text holds no number at all. */
  const noNumber = (value: number) =>
    main && value !== main.amount && includesNumber(numericTokens(mainText), value)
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
    const unitText = main ? `${mainText} ${amountText}` : amountText;
    if (unit === null) {
      failures.push(
        error(
          "UNIT_UNKNOWN",
          `${p}unit ${show(q.unit)} is not a real unit. Use one of: ${UNIT_NAMES.join(", ")}. ` +
            `Use null when things are only counted, as in "2 eggs".`,
        ),
      );
    } else if (!unitAppearsIn(unit, unitText)) {
      const rawUnitText = main ? `${main.source_text} ${rawText}` : rawText;
      const shown = main && norm(main.source_text).includes(norm(rawText)) ? main.source_text : rawUnitText;
      const [other, hint] = SPOON_LETTER[unit] ?? [];
      const spoon = other && loneSpoons(rawUnitText).includes(other) ? ` ${hint}` : "";
      failures.push(error("UNIT_NOT_IN_TEXT", `${p}unit ${show(q.unit)} is not in ${show(shown)}. Do not convert or assume units.${spoon}`));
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
  // The other rules come first: a number or unit that is not there cannot be paired.
  return failures.length > 0 ? failures : checkPairing(q, amountText, quote, main);
}

/**
 * Do the amount and the unit belong together? "1 (15 oz) can" holds 1, 15, oz
 * and can, but it is not 15 cans. Every message names an answer that passes.
 */
function checkPairing(q: Quantity, text: string, quote: string, main?: Ingredient): RuleFailure[] {
  if (q.amount === null) return [];
  const p = main ? "alternative." : "";
  const unit = q.unit === null ? null : canonUnit(q.unit);
  const { numbers, loose } = measures(text);
  const mismatch = (message: string) => [error("AMOUNT_UNIT_MISMATCH", message)];
  const mine = numbers.filter((m) => includesNumber([m.value], q.amount!));
  /** The unit of a number, in a spelling that the unit rule accepts. */
  const unitOf = (m?: Measure) => m?.units.find((u) => unitAppearsIn(u, text)) ?? null;
  // The 2 in "1 2-inch piece" counts nothing while there is another number that can.
  const counts = numbers.filter((m) => m.free && !m.size);
  const canCount = (m: Measure) => m.free && (!m.size || counts.length === 0);

  /** A warning when another number could be the amount just as well. */
  const unsure = (as: string): RuleFailure[] => {
    if (main) return [];
    const inBrackets = mine.every((m) => m.bracketed);
    const taken = [q.amount, q.amount_max, q.alternativeAmount ?? null].filter((n) => n !== null);
    // In "1 14-16 oz package" the 14 is part of a size.
    const isSizeRange = (m: Measure) => m.upTo !== null && counts.some((o) => o.start < m.start);
    const rivals = counts.filter((m) => !isSizeRange(m) && !taken.some((n) => includesNumber([m.value], n)) && (inBrackets || !m.bracketed));
    if (rivals.length === 0) return [];
    return [warning("AMOUNT_UNIT_UNSURE", `${formatTokens([...new Set(rivals.map((m) => m.value))])} could also be ${as} in ${quote}.`)];
  };

  const isRange = q.amount_max !== null && mine.some((m) => m.upTo !== null && includesNumber([m.upTo], q.amount_max!));
  const noRange = () => [warning("AMOUNT_UNIT_UNSURE", `${q.amount_max} may not be the upper end of a range in ${quote}.`)];

  if (unit === null) {
    if (counts.length > 0 && mine.every((m) => m.size)) {
      return mismatch(`${p}amount ${q.amount} is a length in ${quote}. Set ${p}amount to ${formatTokens([counts[0].value])}.`);
    }
    if (q.amount_max !== null && !isRange) {
      const upper = unitOf(numbers.find((m) => !m.free && includesNumber([m.value], q.amount_max!)));
      return upper === null ? noRange() : mismatch(`amount_max ${q.amount_max} goes with ${show(upper)} in ${quote}. Set amount_max to null.`);
    }
    // "1 pound cake" is one cake. Only a second number shows that the first is a size.
    const other = counts[0];
    if (loose.length > 0 && mine.some((m) => m.free)) return unsure(`the number of ${show(loose[0])}`);
    if (!other || mine.some((m) => m.free || !m.units.some(isMeasureWord))) return [];
    const own = unitOf(mine[0]);
    const otherUnit = loose.length > 0 ? ` and ${p}unit to ${show(loose[0])}` : "";
    return mismatch(
      `${p}amount ${q.amount} goes with ${show(own)} in ${quote}, so ${p}unit cannot be null. ` +
        `Set ${p}unit to ${show(own)}, or set ${p}amount to ${formatTokens([other.value])}${otherUnit}.`,
    );
  }

  if (!unitAppearsIn(unit, text)) {
    // "1 tbsp chili powder (2 if you like it hot)": the unit can only be the main one.
    const mainUnit = main?.unit ? canonUnit(main.unit) : null;
    const sure = mainUnit !== null && unitAppearsIn(mainUnit, spellSpoons(main!.source_text));
    const own = unitOf(mine.find((m) => !m.free));
    // "4 cups (or one 32-oz carton)": the second quantity has its own unit.
    const measured = numbers.find((m) => !m.free);
    if (own === null && measured) {
      const theirs = unitOf(measured);
      return mismatch(
        `${p}unit ${show(q.unit)} does not go with ${p}amount ${q.amount} in ${quote}. ` +
          `Set ${p}unit to null, or set ${p}amount to ${formatTokens([measured.value])} and ${p}unit to ${show(theirs)}.`,
      );
    }
    if (own === null ? !sure || mainUnit === unit : mine.some((m) => m.free)) return [];
    return mismatch(`${p}unit ${show(q.unit)} does not go with ${p}amount ${q.amount} in ${quote}. Set ${p}unit to ${show(own ?? mainUnit)}.`);
  }

  const isLoose = loose.includes(unit);
  const bound = mine.some(
    (m) =>
      m.units.includes(unit) ||
      m.lent.includes(unit) ||
      // "1 lb bag peas" is one bag, but "2 1-lb bags" are two.
      (m.container?.unit === unit && !m.container.plural && m.value === 1 && !counts.some((o) => o.start < m.start)),
  );
  // "2 quart jars" are two jars, and "15 oz cans" are not 15 cans. Both look the same.
  const sized = mine.find((m) => m.container?.unit === unit && m.container.plural && !counts.some((o) => o.start < m.start));
  const counted = isLoose && mine.some(canCount);
  if (!bound && !counted && !sized) {
    const partners = numbers.filter((m) => m.units.includes(unit) || (isLoose && canCount(m)));
    const own = unitOf(mine.find((m) => !m.free));
    const amounts = formatTokens([...new Set(partners.map((m) => m.value))]).replaceAll(", ", " or ");
    const free = mine.some((m) => m.free);
    const goesWith = own ? `${p}amount ${q.amount} goes with ${show(own)} in ${quote}, not with ${show(q.unit)}.` : `${p}unit ${show(q.unit)} does not go with ${p}amount ${q.amount} in ${quote}.`;
    const options = [
      ...(own ? [`set ${p}unit to ${show(own)}`] : []),
      ...(partners.length > 0 ? [`set ${p}amount to ${amounts}, which goes with ${show(q.unit)}`] : []),
      ...(free ? [`set ${p}unit to ${loose.length > 0 && !isLoose ? show(loose[0]) : "null"}`] : []),
    ];
    const advice = options.join(", or ");
    const alsoMax = q.amount_max !== null && !isRange ? " Set amount_max to null too." : "";
    return mismatch(`${goesWith} ${advice.charAt(0).toUpperCase()}${advice.slice(1)}.${alsoMax}`);
  }

  if (q.amount_max !== null) {
    const uppers = numbers.filter((m) => includesNumber([m.value], q.amount_max!));
    const fits = uppers.some((m) => m.free || m.units.includes(unit));
    const own = unitOf(uppers[0]);
    if (!fits) return mismatch(`${p}amount_max ${q.amount_max} goes with ${show(own)} in ${quote}, not with ${show(q.unit)}. Set ${p}amount_max to null.`);
    if (!isRange) return noRange();
  }

  if (sized && !bound && !main) return [warning("AMOUNT_UNIT_UNSURE", `${q.amount} could also be a size in ${show(unitOf(sized))} in ${quote}.`)];
  // "1 1/4-ounce package" is one package of 1/4 oz, or 1 1/4 oz.
  const packed = mine.find((m) => m.container && counts.some((o) => o.start === m.start));
  return bound && !packed ? [] : unsure(`the number of ${show(q.unit)}`);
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
  const main = { ...ing, source_text: asWritten(ing.source_text, recipe) };
  const failures = [
    ...checkSource("source_text", ing.source_text, recipe),
    ...checkName(ing.name, ing.source_text),
    ...checkQuantity({ ...ing, alternativeAmount: ing.alternative?.amount }, main.source_text),
  ];

  const alt = ing.alternative;
  if (alt) {
    const altFailures = [
      ...checkSource("alternative.text", alt.text, recipe),
      // "1 tbsp chili powder (2 if you like it hot)": the unit of the second
      // quantity is stated only once, so it is looked up in the whole quote.
      ...checkQuantity({ ...alt, amount_max: null }, asWritten(alt.text, recipe), main),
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
  // Without any lowercase letter, a "T" may have been a "t".
  const usesT = [ing.unit, alt?.unit].some((unit) => unit && canonUnit(unit) === "tbsp") && loneSpoons(main.source_text).includes("tbsp");
  if (usesT && !/\p{Ll}/u.test(recipe)) {
    failures.push(warning("UNIT_UNCLEAR", 'The recipe is in capitals, so "T" could be a teaspoon.'));
  }
  if (ing.amount === null) {
    failures.push(warning("WILL_NOT_SCALE", "No amount in the recipe, so this will not scale."));
  }
  return failures;
}

/**
 * A shared quote can name two separate foods, as in "salt and pepper to taste".
 * Require a whole name on each side. Quantities, alternatives and parts of a
 * single food ("zest of 1 lemon plus the juice") still need their usual checks.
 * Use the same rule before allowing a repair to remove an entry.
 */
export function isDuplicateSource(a: Ingredient, b: Ingredient): boolean {
  const quote = norm(a.source_text);
  if (quote !== norm(b.source_text)) return false;
  const first = norm(a.name);
  const second = norm(b.name);
  if (!first || !second || first === second) return true;

  const pair = quote.replace(/[.,;:!]+$/, "").replace(/,? (?:to taste|as needed|as desired)$/, "");
  const foods = pair.split(/ and |&/).map((food) => food.trim());
  return !(foods.length === 2 && foods.includes(first) && foods.includes(second));
}

/** Report both sides of a conflicting quote so the model can resolve it. */
export function checkDuplicates(pending: Ingredient[], accepted: Ingredient[] = []): Map<number, RuleFailure> {
  const failures = new Map<number, RuleFailure>();
  const all = [...accepted, ...pending];
  for (const ing of pending) {
    const twins = all.filter((o) => o !== ing && isDuplicateSource(ing, o));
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

export function checkServings(s: Servings, recipe: string): RuleFailure[] {
  const bad = (message: string) => error("SERVINGS_SOURCE", message);

  if (s.max !== null && (s.value === null || s.max <= s.value)) {
    return [bad(`servings max ${s.max} must be above value, or null when there is no range.`)];
  }

  const context = statedServings(recipe);
  if (s.value === null && s.yield === null) {
    // "Makes a loaf" need not be reported.
    const hit = context.find((said) => !said.implied);
    return hit ? [bad(`servings are null but the recipe says ${show(hit.text)}.`)] : [];
  }
  const guidance = context.length
    ? `The recipe says ${show(context[0].text)}. Quote those words.`
    : "The recipe gives no serving count or yield. In the servings object, return null for every field except approximate. Set approximate to false.";
  const found = s.source_text === null ? "missing" : findQuote(s.source_text, recipe);
  if (found === "cut") {
    return [bad(`servings source_text ${show(s.source_text)} starts or ends in the middle of a word or number. Quote the whole word or number.`)];
  }
  if (s.source_text === null || found === "missing") {
    return [bad(`servings must quote the recipe exactly in source_text, got ${show(s.source_text)}. ${guidance}`)];
  }

  // A quote can end at a word boundary and still change the meaning. "Serve 4"
  // can introduce eggs, and "Makes 12" can refer to pancakes.
  const stated = statedServings(s.source_text).filter((quote) =>
    context.some(
      (full) => full.text.startsWith(quote.text) && full.people === quote.people && full.value === quote.value && full.max === quote.max,
    ),
  );
  if (stated.length === 0) {
    return [bad(`servings source_text ${show(s.source_text)} does not say how many the recipe serves or makes. ${guidance}`)];
  }

  const failures: RuleFailure[] = [];
  const people = stated.filter((said) => said.people);
  // A yield-only quote can omit a separate "Serves 6-8" sentence entirely.
  const counts = s.value === null ? context.filter((said) => said.people) : people.filter((said) => said.value === s.value);
  if (s.max === null && counts.length > 0 && counts.every((said) => said.max !== null)) {
    const [range] = counts;
    return [
      bad(
        `Quote the full range ${show(range.text)}. Set value to ${range.value} and max to ${range.max}.` +
          (s.yield ? " Keep and quote any separate item yield too." : ""),
      ),
    ];
  }
  const made = stated.flatMap((said) => (said.max === null ? [said.value] : [said.value, said.max]));
  // "Makes two dozen cookies" is 24 cookies or 2 "dozen cookies".
  const countsDozens = /\bdoz(?:ens?)?\b/i.test(s.yield?.unit ?? "");
  const allowed = {
    value: people.map((said) => said.value),
    max: counts.flatMap((said) => (said.max === null ? [] : [said.max])),
    "yield.amount": countsDozens ? made.map((n) => n / 12) : made,
  };
  for (const [field, n] of [["value", s.value], ["max", s.max], ["yield.amount", s.yield?.amount ?? null]] as const) {
    if (n === null) continue;
    const numbers = [...new Set(allowed[field])];
    if (!isPositive(n)) failures.push(bad(`servings ${field} must be above 0, got ${n}.`));
    else if (!includesNumber(numbers, n)) {
      const elsewhere = context.find((said) => said.people);
      const right =
        numbers.length === 0
          ? field === "value" && elsewhere
            ? `For the number of people, quote ${show(elsewhere.text)} instead, and return null for yield.`
            : field === "value" && s.yield === null
              ? `That is not a number of people. Set value to null and yield.amount to ${formatTokens(made.slice(0, 1))}.`
              : `Set ${field} to null.`
          : field === "yield.amount" && countsDozens
            ? `The unit already says dozen, so the amount must be: ${formatTokens(numbers)}.`
            : `It must be: ${formatTokens(numbers)}.`;
      failures.push(bad(`servings ${field} ${n} is not what ${show(s.source_text)} says. ${right}`));
    }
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
