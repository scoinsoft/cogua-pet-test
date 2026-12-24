import { norm } from "./normalize";
import { canonUnit, hasApproxUnit, isCount, isSizeOf } from "./units";

const ONES = ["one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];
const TEENS = ["ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const TENS = ["twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
const DENOMINATORS: Record<string, number> = { half: 2, third: 3, quarter: 4, fourth: 4, eighth: 8 };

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
  // The text is lowercase here, so a lone "t" could be either spoon. See spellSpoons.
  return { kind: word === "t" || canonUnit(word) === null ? "word" : "unit", value: 0 };
}

/** One number of the text, and what the words around it say about it. */
export type Measure = {
  value: number;
  /** Units that belong to this number. "8 fl oz" has two names for its unit. */
  units: string[];
  /** No unit belongs to it, like the 1 in "1 (15 oz) can". */
  free: boolean;
  /** The unit of the upper end, for the 2 in "2-3 cups". The number stays free, because in "2-15 oz cans" it is a count. */
  lent: string[];
  /** What the unit is the size of: "bag" in "1 lb bag". */
  container: { unit: string; plural: boolean } | null;
  /** The upper end, when this is the lower end of a range. */
  upTo: number | null;
  /** A length, as in "2-inch piece". */
  size: boolean;
  /** One, though the text does not say so: "a can", "pinch of salt". */
  implied: boolean;
  bracketed: boolean;
  /** Positions in the normalised text. */
  start: number;
  end: number;
};

/** `loose` holds the units that belong to no number, like the can in "1 (15 oz) can". */
export type Measures = { numbers: Measure[]; loose: string[] };

const LENGTH_RE = /^[\s-]*(?:inch(?:es)?\b|cm\b|mm\b|")/;
// What may stand between the two ends of a range: "2-3", "3- to 4-pound", "2 to about 3", "2, maybe 3".
const RANGE_RE = /^\.?[\s,(]*?(?:[-~]|, ?|-?\s*(?:up to|to|or|maybe|perhaps|possibly)(?:[ -](?:about|even|maybe|perhaps|possibly|up to))*)[\s-]*$/;
// "#10 can" and "No. 2 can" name a size of can.
const LABEL_RE = /(?:#|\bno\.) ?$/;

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

  /** The unit of the quantity in tokens `from` to `next`: "15 oz", "half a box", "a cup and a half". */
  private unitOf(from: number, next: number): { units: string[]; at: number } | null {
    for (let i = from; i < next; i++) {
      if (this.tokens[i].kind === "unit") return { units: [canonUnit(this.tokens[i].word)!], at: i };
    }
    let at = this.isWord(next, "of") ? next + 1 : next;
    if (this.is(at, "a") || this.isWord(at, "the")) at++;
    if (!this.touches(at)) return null;
    const { kind, word } = this.tokens[at];
    if (["fl", "fluid"].includes(word) && at + 1 < this.tokens.length && /^[\s.-]*$/.test(this.gap(at + 1)) && canonUnit(this.tokens[at + 1].word) === "oz") {
      return { units: ["fl oz", "oz"], at: at + 1 };
    }
    // "2 quart-size jars" are two jars.
    if (/^[\s-]sized?\b/.test(this.text.slice(this.tokens[at].end))) return null;
    return kind === "unit" ? { units: [canonUnit(word)!], at } : null;
  }

  /** "bag" in "1 lb bag" or "1 lb. bag", for the unit at `i`. */
  private containerAfter(i: number): Measure["container"] {
    if (i + 1 >= this.tokens.length || !/^[\s.-]*$/.test(this.gap(i + 1))) return null;
    const { kind, word } = this.tokens[i + 1];
    const unit = kind === "unit" ? canonUnit(word)! : null;
    return unit !== null && isSizeOf(canonUnit(this.tokens[i].word)!, unit) ? { unit, plural: word.endsWith("s") } : null;
  }

  measures(): Measures {
    const { text, tokens } = this;
    const numbers: Measure[] = [];
    const used = new Set<number>();
    // The last quantity, and where it ends together with its unit.
    let last: { measure: Measure; end: number } | null = null;

    for (let i = 0; i < tokens.length; ) {
      const isLabel = !this.tokens[i].word && LABEL_RE.test(text.slice(0, tokens[i].start));
      const q = isLabel ? null : this.quantity(i);
      const implied = !q && numbers.length === 0 && this.isOne(i);
      if (!q && !implied) {
        i++;
        continue;
      }
      const next = q?.next ?? i + 1;
      const { start } = tokens[i];
      const { end } = tokens[next - 1];
      let unit = this.unitOf(i, next);
      // In "1 15 can" nobody can tell which number counts the cans.
      if (unit && isCount(unit.units[0]) && last?.measure.free && /^\s+$/.test(text.slice(last.end, start))) unit = null;
      if (unit) used.add(unit.at);
      const before = text.slice(0, start);
      const measure: Measure = {
        value: q ? (this.sharesDozen(q) ? q.value * 12 : q.value) : 1,
        units: unit?.units ?? [],
        free: unit === null,
        lent: [],
        container: unit && this.containerAfter(unit.at),
        upTo: null,
        size: LENGTH_RE.test(text.slice(end)),
        implied,
        bracketed: before.lastIndexOf("(") > before.lastIndexOf(")"),
        start,
        end,
      };

      // In "three quarter-pound patties" the unit belongs to the quarter, and the three is a count.
      const parts = q?.parts ?? [];
      parts.forEach((value, k) => {
        const isCount = parts.length > 1 && k === 0;
        numbers.push(isCount ? { ...measure, value, units: [], free: true, container: null, size: false } : { ...measure, value });
      });
      // "4 1/2-inch slices" may be four slices, and "1 1/4-ounce package" one package.
      const mixed = (measure.size || this.isSize(end)) && /^(\d+)[\s-]+\d+\/\d+$/.exec(text.slice(start, end));
      if (mixed) numbers.push({ ...measure, value: Number(mixed[1]), units: [], free: true, container: null, size: false });
      numbers.push(measure);

      if (last && measure.value > last.measure.value) {
        const gap = text.slice(last.end, start);
        const between = /\bbetween (?:about )?$/.test(text.slice(0, last.measure.start)) && gap.trim() === "and";
        // "1-15 oz can" is one can of 15 oz, but "14-16 oz package" is a range.
        const isCountAndSize = gap.trim() === "-" && measure.container !== null && measure.value > 2 * last.measure.value;
        if (between || (RANGE_RE.test(gap) && !isCountAndSize)) {
          last.measure.upTo = measure.value;
          if (last.measure.free) last.measure.lent = measure.units;
        }
      }
      last = { measure, end: unit ? Math.max(end, tokens[unit.at].end) : end };
      i = next;
    }
    const loose = tokens.flatMap((t, i) => (t.kind === "unit" && !used.has(i) ? [canonUnit(t.word)!] : []));
    return { numbers, loose };
  }
}

/** Every number in the text with the unit it belongs to. */
export const measures = (text: string): Measures => new Reader(text).measures();

/**
 * Every number the text can support, in the order of the text. An implied one
 * counts only before any other number: "juice of a lemon (3 tbsp)" is 1 or 3.
 */
export const numericTokens = (text: string): number[] => [...new Set(measures(text).numbers.map((m) => m.value))];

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
