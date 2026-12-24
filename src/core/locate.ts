import { norm } from "./normalize";

/** Start and end of a piece of the recipe, as positions in the raw text. */
export type Span = readonly [start: number, end: number];

const WORD = /[\p{L}\p{N}]/u;
const DIGIT = /\p{Nd}/u;
const FRACTION_START = /^(?:\d+\s*[/\u2044]|[\u00bc-\u00be\u2150-\u215e])/;
// Not across a line break: "Serves 4" is often the line above "1/2 cup butter".
const HALF_NUMBER = /\p{Nd}(?:[^\S\r\n]|-)?$/u;

export const overlaps = (a: Span, b: Span) => a[0] < b[1] && b[0] < a[1];

/** Is the quote cut out of the middle of a word, a number or "1 1/2"? */
function cutsWord(recipe: string, [start, end]: Span): boolean {
  const before = recipe.slice(0, start);
  const quote = recipe.slice(start, end);
  const after = recipe.slice(end);
  const [first, last] = [[...quote][0] ?? "", [...quote].at(-1) ?? ""];
  const [prev, next] = [[...before.slice(-2)].at(-1) ?? "", [...after.slice(0, 2)][0] ?? ""];
  if (WORD.test(prev) && WORD.test(first)) return true;
  // "1" before "½", and "1." or "1," before "5".
  if (FRACTION_START.test(quote) && HALF_NUMBER.test(before)) return true;
  if (DIGIT.test(first) && /\p{Nd}[.,/]$/u.test(before)) return true;
  // "200g flour" quoted as "200" is cut short, and so is "flour" in "flours".
  return WORD.test(last) && WORD.test(next);
}

/**
 * Every place where the quote stands in the recipe as the user pasted it.
 * norm() changes the length of the text, so the position it gives is mapped
 * back to the raw text and then checked. No match means "do not mark it",
 * never "it is not in the recipe".
 */
export function matches(quote: string, recipe: string): Span[] {
  const wanted = norm(quote);
  const text = norm(recipe);
  if (wanted.length < 2) return [];

  /** Length of the shortest raw prefix whose normalised form has `length` characters. */
  const rawLength = (length: number) => {
    let [low, high] = [0, recipe.length];
    while (low < high) {
      const middle = (low + high) >> 1;
      if (norm(recipe.slice(0, middle)).length >= length) high = middle;
      else low = middle + 1;
    }
    return low;
  };

  const found: Span[] = [];
  for (let at = text.indexOf(wanted); at !== -1; at = text.indexOf(wanted, at + 1)) {
    const span: Span = [rawLength(at + 1) - 1, rawLength(at + wanted.length)];
    if (norm(recipe.slice(...span)) === wanted && !cutsWord(recipe, span)) found.push(span);
  }
  return found;
}

/**
 * Finds one quote for each entry, in recipe order. A word such as "garlic" can
 * also be in the title, so a quote with several matches goes between the
 * entries around it. Two entries share a match only when there is no other.
 */
export function locateAll(quotes: readonly string[], recipe: string): (Span | null)[] {
  const options = quotes.map((quote) => matches(quote, recipe));
  const placed = options.map((spans) => (spans.length === 1 ? spans[0] : null));
  options.forEach((spans, i) => {
    if (spans.length < 2) return;
    const free = spans.filter((span) => !placed.some((other) => other && overlaps(other, span)));
    const after = placed.slice(0, i).findLast((span) => span !== null)?.[1] ?? 0;
    const before = placed.slice(i + 1).find((span) => span !== null)?.[0] ?? recipe.length;
    placed[i] = free.find((span) => span[0] >= after && span[1] <= before) ?? free[0] ?? spans[0];
  });
  return placed;
}
