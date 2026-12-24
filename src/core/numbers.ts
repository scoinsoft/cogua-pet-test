import { norm } from "./normalize";
import { canonUnit, hasApproxUnit } from "./units";

const ONES = ["one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];
const TEENS = ["ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const TENS = ["twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
const DENOMINATORS: Record<string, number> = { half: 2, third: 3, quarter: 4, fourth: 4, eighth: 8 };

/** Words that count whole things. "half" and "third" are left out. */
export const COUNT_WORDS = [...ONES, ...TEENS, ...TENS, "dozen"];

// "a few" is not one.
const VAGUE = new Set(["few", "little", "bit", "lot", "some", "couple", "hundred", "thousand"]);

// Order matters: "1 1/2" and "1-1/2" before "1/2", and "1,000" before "1".
// Percentages describe a food ("2% milk") and are not quantities.
const NUMBER =
  "(\\d+)[\\s-]+(\\d+)\\/(\\d+)|(\\d+)\\/(\\d+)|(\\d{1,3}(?:,\\d{3})+)|(\\d*\\.\\d+|\\d+)(?![\\d.]*\\s*%)";
const NUMBER_RE = new RegExp(NUMBER, "g");
const TOKEN_RE = new RegExp(`${NUMBER}|([\\p{L}\\p{M}]+|&)`, "gu");

function digitValue(m: RegExpMatchArray): number {
  if (m[1]) return Number(m[1]) + Number(m[2]) / Number(m[3]);
  if (m[4]) return Number(m[4]) / Number(m[5]);
  if (m[6]) return Number(m[6].replaceAll(",", ""));
  return Number(m[7]);
}

/** Numbers written in digits: "1 1/2" -> [1.5], "6-8" -> [6, 8], "200g" -> [200]. */
export function digitTokens(text: string): number[] {
  return [...norm(text).matchAll(NUMBER_RE)].map(digitValue).filter(isAmount);
}

/** False for the "00" in "00 flour" and for "1/0". */
const isAmount = (n: number) => Number.isFinite(n) && n > 0;

type Kind = "int" | "tens" | "mixed" | "fraction" | "plural" | "dozen" | "a" | "and" | "to" | "unit" | "word";
/** `value` is the denominator for "plural" ("quarters"), and 0 for kinds that are not numbers. */
type Token = { kind: Kind; value: number; word: string; start: number; end: number };

function readWord(word: string): { kind: Kind; value: number } {
  if (ONES.includes(word)) return { kind: "int", value: ONES.indexOf(word) + 1 };
  if (TEENS.includes(word)) return { kind: "int", value: TEENS.indexOf(word) + 10 };
  if (TENS.includes(word)) return { kind: "tens", value: (TENS.indexOf(word) + 2) * 10 };
  if (word === "couple") return { kind: "int", value: 2 };
  if (/^doz(ens?)?$/.test(word)) return { kind: "dozen", value: 12 };
  if (Object.hasOwn(DENOMINATORS, word)) return { kind: "fraction", value: 1 / DENOMINATORS[word] };
  const singular = word === "halves" ? "half" : word.replace(/s$/, "");
  if (Object.hasOwn(DENOMINATORS, singular)) return { kind: "plural", value: DENOMINATORS[singular] };
  if (word === "a" || word === "an") return { kind: "a", value: 0 };
  if (word === "and" || word === "&") return { kind: "and", value: 0 };
  if (word === "to" || word === "or") return { kind: "to", value: 0 };
  return { kind: canonUnit(word) === null ? "word" : "unit", value: 0 };
}

/** What one stretch of words adds up to. `next` is the first token after it. */
type Quantity = { value: number; parts: number[]; next: number; dozen: "no" | "bare" | "times" };

/**
 * Reads quantities the way a person does: "two and a half" is 2.5, "three
 * quarters" is 0.75 and "half a dozen" is 6. Only words that stand next to each
 * other are combined, so "2 eggs and half a lemon" stays 2 and 0.5.
 *
 * The parts of a combination are dropped, because accepting 2 for "two and a
 * half cups" would scale a wrong amount without a warning. They are kept where
 * the fraction may be a package size: "three quarter-pound patties" is 3.
 */
class Reader {
  readonly text: string;
  readonly tokens: Token[] = [];

  constructor(raw: string) {
    this.text = norm(raw);
    for (const m of this.text.matchAll(TOKEN_RE)) {
      const word = m[8] ?? "";
      const value = word ? 0 : digitValue(m);
      const kind: Kind = !isAmount(value) ? "word" : m[4] ? "fraction" : Number.isInteger(value) ? "int" : "mixed";
      const digits = { kind, value };
      this.tokens.push({ ...(word ? readWord(word) : digits), word, start: m.index, end: m.index + m[0].length });
    }
    this.join();
  }

  /** Merges "twenty-four" into one number and "half and half", the food, into one word. */
  private join() {
    for (let i = 0; i < this.tokens.length; i++) {
      const [first, second, third] = this.tokens.slice(i, i + 3);
      if (first.word === "half" && this.is(i + 1, "and") && third?.word === "half" && this.touches(i + 2)) {
        this.tokens.splice(i, 3, { ...first, kind: "word", value: 0, word: "half and half", end: third.end });
      } else if (first.kind === "tens") {
        const isOnes = this.touches(i + 1) && ONES.includes(second.word);
        // "twenty four-ounce cans" is twenty cans, "twenty-four-ounce" is 24 oz.
        const merges = isOnes && (this.gap(i + 1) === "-" || !this.isSize(second.end));
        if (merges) this.tokens.splice(i, 2, { ...first, kind: "int", value: first.value + second.value, end: second.end });
        else first.kind = "int";
      }
      // "seventy percent dark chocolate" is a name, like "2% milk".
      if (this.touches(i + 1) && this.tokens[i + 1].word === "percent") this.tokens[i] = { ...this.tokens[i], kind: "word", value: 0 };
    }
  }

  private gap = (i: number) => this.text.slice(this.tokens[i - 1].end, this.tokens[i].start);
  /** Only spaces or hyphens stand between this token and the one before it. */
  private touches = (i: number) => i > 0 && i < this.tokens.length && /^[\s-]*$/.test(this.gap(i));
  private is = (i: number, ...kinds: Kind[]) => this.touches(i) && kinds.includes(this.tokens[i].kind);
  /** Is a hyphen and a word next, as after "half" in "half-pound"? */
  private isSize = (end: number) => /^-\p{L}/u.test(this.text.slice(end));
  /** Is the fraction that ends before token `i` a package size, as in "half-pint jar" or "half inch piece"? */
  private isSizeBefore(i: number): boolean {
    if (this.isSize(this.tokens[i - 1].end)) return true;
    if (!this.touches(i)) return false;
    return ["inch", "cm"].includes(this.tokens[i].word) || (this.tokens[i].kind === "unit" && this.is(i + 1, "unit"));
  }
  /** "three quarter cup" is always 0.75, because nobody sells a quarter-cup of something by the piece. */
  private isSpoonful = (i: number) =>
    this.is(i, "unit") && ["cup", "tsp", "tbsp"].includes(canonUnit(this.tokens[i].word) ?? "") && !this.isSizeBefore(i);
  private isWord = (i: number, word: string) => this.touches(i) && this.tokens[i].word === word;
  private skipA = (i: number) => (this.is(i, "a") ? i + 1 : i);

  /** "half", "1/2" or "three quarters". */
  private fraction(i: number): Quantity | null {
    const { kind, value } = this.tokens[i];
    if (kind === "fraction") return { value, parts: this.isSizeBefore(i + 1) ? [value] : [], next: i + 1, dozen: "no" };
    if (kind !== "int") return null;
    if (this.is(i + 1, "plural") && value < this.tokens[i + 1].value) {
      return { value: value / this.tokens[i + 1].value, parts: [], next: i + 2, dozen: "no" };
    }
    if (this.is(i + 1, "fraction") && this.tokens[i + 1].word && value * this.tokens[i + 1].value < 1) {
      const one = this.tokens[i + 1].value;
      return { value: value * one, parts: this.isSpoonful(i + 2) ? [] : [value, one], next: i + 2, dozen: "no" };
    }
    return null;
  }

  /** `whole` plus the fraction at `i`, if one is there. */
  private plus(whole: number, i: number): Quantity | null {
    const f = this.touches(i) ? this.fraction(i) : null;
    // "juice of 1 and half the zest" is two things.
    if (!f || this.isWord(f.next, "the")) return null;
    const sized = this.tokens[f.next - 1].kind === "fraction" && this.isSizeBefore(f.next);
    return { ...f, value: whole + f.value, parts: sized ? [whole, f.value] : [] };
  }

  /** "a cup and a half", but not "1 cup and a half teaspoon" or "1 can and half the juice". */
  private plusAfterUnit(whole: number, i: number): Quantity | null {
    if (!this.is(i, "unit") || !this.is(i + 1, "and")) return null;
    const at = this.skipA(i + 2);
    // "a cup and three quarters", but not "1 tsp and three quarters of a cup".
    if (this.is(at, "int") && this.is(at + 1, "plural")) {
      const ofAnother = this.isWord(at + 2, "of") && this.is(at + 3, "a");
      return this.is(at + 2, "unit") || ofAnother ? null : this.plus(whole, at);
    }
    if (!this.is(at, "fraction") || (at === i + 2 && this.tokens[at].word)) return null;
    return this.is(at + 1, "unit") ? null : this.plus(whole, at);
  }

  private single(i: number): Quantity | null {
    const { kind, value } = this.tokens[i];
    const plain: Quantity = { value, parts: [], next: i + 1, dozen: "no" };
    if (kind === "mixed") return plain;
    if (kind === "int") {
      const sum = this.is(i + 1, "and") ? this.plus(value, this.skipA(i + 2)) : null;
      return sum ?? this.plusAfterUnit(value, i + 1) ?? this.fraction(i) ?? plain;
    }
    if (kind === "a" && this.touches(i + 1)) {
      if (this.tokens[i + 1].word === "couple") return { ...plain, value: 2, next: i + 2 };
      const f = this.fraction(i + 1);
      // "a half cup" is 0.5, "a half-pint jar" may also be one jar.
      if (f) return { ...f, parts: f.parts.length > 0 && this.isSizeBefore(f.next) ? [1, ...f.parts] : f.parts };
      return this.plusAfterUnit(1, i + 1);
    }
    return this.fraction(i);
  }

  quantity(i: number): Quantity | null {
    const first = this.tokens[i].kind === "a" && this.is(i + 1, "dozen") ? i + 1 : i;
    // "dozens of clams" is no number.
    const bare = this.tokens[first].kind === "dozen" && this.tokens[first].word !== "dozens" ? first : null;
    const base = bare === null ? this.single(i) : null;
    const at = bare ?? (base && this.skipA(base.next));
    if (at === null || (bare === null && !this.is(at, "dozen"))) return base;

    const dozens = base?.value ?? 1;
    const more = this.is(at + 1, "and") ? this.plus(dozens, this.skipA(at + 2)) : null;
    const whole = more && !this.is(more.next, "unit") ? more : { value: dozens, next: at + 1 };
    return { value: whole.value * 12, parts: [], next: whole.next, dozen: base ? "times" : "bare" };
  }

  /** In "2 to 3 dozen" the dozen belongs to both numbers. */
  sharesDozen(q: Quantity): boolean {
    if (q.dozen !== "no" || !this.touches(q.next)) return false;
    const hyphen = this.gap(q.next).trim() === "-";
    const at = this.is(q.next, "to") ? q.next + 1 : hyphen ? q.next : null;
    return at !== null && this.touches(at) && this.quantity(at)?.dozen === "times";
  }

  /** One, though it is not stated: "a 14-oz can" or "pinch of salt", but not "a few" or "a scant 1/2 cup". */
  isOne(i: number): boolean {
    if (this.tokens[i].kind === "unit") return hasApproxUnit(this.tokens[i].word);
    if (this.tokens[i].kind !== "a") return false;
    if (!this.touches(i + 1)) return true;
    // "a little jar of capers" is one jar.
    if (VAGUE.has(this.tokens[i + 1].word)) return this.isWord(i + 1, "little") && this.is(i + 2, "unit");
    return !(this.is(i + 1, "word") && this.is(i + 2, "fraction", "mixed") && !this.isSize(this.tokens[i + 2].end));
  }
}

/**
 * Every number the text can support, in the order of the text. An implied one
 * counts only before any other number: "juice of a lemon (3 tbsp)" is 1 or 3.
 */
export function numericTokens(text: string): number[] {
  const reader = new Reader(text);
  const { tokens } = reader;
  const found: number[] = [];
  for (let i = 0; i < tokens.length; ) {
    const q = reader.quantity(i);
    if (q) found.push(...q.parts, reader.sharesDozen(q) ? q.value * 12 : q.value);
    else if (found.length === 0 && reader.isOne(i)) found.push(1);
    i = q?.next ?? i + 1;
  }
  return [...new Set(found)];
}

/** Does the text open with a stated quantity, such as "half a lemon"? "a pinch" only implies one. */
export function startsWithQuantity(text: string): boolean {
  const reader = new Reader(text);
  return reader.tokens.length > 0 && reader.quantity(0) !== null;
}

/** For messages: 1/3 is shown as 0.333. */
export const formatTokens = (tokens: number[]) => tokens.map((t) => Number(t.toFixed(3))).join(", ");

export function includesNumber(tokens: number[], value: number): boolean {
  return tokens.some((t) => Math.abs(t - value) < 1e-6 || isRoundedThird(t, value));
}

/** The model writes 1/3 as 0.333 or 0.33. */
function isRoundedThird(token: number, value: number): boolean {
  return !Number.isInteger(token * 8) && Math.abs(token - value) < 0.005;
}
