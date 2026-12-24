import { norm } from "./normalize";
import { hasApproxUnit } from "./units";

const WORDS: Record<string, number> = {
  half: 0.5, quarter: 0.25, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6,
  seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, dozen: 12,
};

export const NUMBER_WORDS = Object.keys(WORDS);

// Order matters: "1 1/2" and "1-1/2" before "1/2", and "1,000" before "1".
// Percentages describe a food ("2% milk") and are not quantities.
const NUMBER_RE =
  /(\d+)[\s-]+(\d+)\/(\d+)|(\d+)\/(\d+)|(\d{1,3}(?:,\d{3})+)|(\d*\.\d+|\d+)(?![\d.]*\s*%)/g;

/** Numbers written in digits: "1 1/2" -> [1.5], "6-8" -> [6, 8], "200g" -> [200]. */
export function digitTokens(text: string): number[] {
  return [...norm(text).matchAll(NUMBER_RE)].map((m) => {
    if (m[1]) return Number(m[1]) + Number(m[2]) / Number(m[3]);
    if (m[4]) return Number(m[4]) / Number(m[5]);
    if (m[6]) return Number(m[6].replaceAll(",", ""));
    return Number(m[7]);
  });
}

/**
 * Every number the text can support. "a" and a bare "pinch" count as 1, but only
 * when nothing else is there, so "half a box" supports 0.5 and not 1.
 */
export function numericTokens(text: string): number[] {
  const words = norm(text).split(/[^a-z]+/);
  const found = [
    ...digitTokens(text),
    ...words.filter((w) => Object.hasOwn(WORDS, w)).map((w) => WORDS[w]),
  ];
  if (found.length > 0) return found;
  return words.includes("a") || words.includes("an") || hasApproxUnit(text) ? [1] : [];
}

export function includesNumber(tokens: number[], value: number): boolean {
  return tokens.some((t) => Math.abs(t - value) < 1e-6 || isRoundedThird(t, value));
}

/** The model writes 1/3 as 0.333 or 0.33. */
function isRoundedThird(token: number, value: number): boolean {
  return !Number.isInteger(token * 8) && Math.abs(token - value) < 0.005;
}
