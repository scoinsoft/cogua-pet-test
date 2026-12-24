import { norm } from "./normalize";
import { measures, type Measure } from "./numbers";
import { isMeasureWord } from "./units";

/** A place where a text says how many it serves or makes. */
export type Stated = {
  text: string;
  value: number;
  /** The upper end of "Serves 6-8". */
  max: number | null;
  /** False for "Makes 24 cookies", "Makes 3 cups" and "Makes a loaf", which say nothing about people. */
  people: boolean;
  /** One, though the text does not say so: "Makes a loaf". */
  implied: boolean;
};

const PEOPLE = "(?:people|persons?|guests?|adults?|kids|children|servings?|portions?)";
/** "1-cup" in "6 1-cup servings". */
const SIZE = "(?:\\d[\\d./]*[ -](?:cups?|oz|ounces?|g|grams?|ml|lbs?|pounds?)\\.?[ -])";
const WORDS = "(?:(?!per |for )[\\p{L}-]+ ){1,3}";

// "For serving", "serving size" and "calories per serving: 320" are not a number
// of servings. "Serve" is mostly an instruction, see SERVE_END, unless it "will serve".
const SAYS_RE = new RegExp(
  "\\b(?:serves|servings(?: per (?:recipe|batch|container))?|serving\\(s\\)|serve\\(s\\)|feeds|portions(?=\\s*[:=])" +
    "|(?<!\\b(?:per|a|an|each|one|\\d+) )serving(?=\\s*[:=])|^(?:serving|portions)(?= \\d)" +
    "|(?<=(?:\\b(?:will|would|should|can|could|enough to)|'ll) )(?:serve|feed)" +
    "|(makes|yields?|yielded|(?<=(?:\\b(?:will|should|enough to)|'ll) )make)" +
    "|(serve|feed)(?=[\\s:]))(?!\\w)",
  "g",
);
// "4 dinner servings", "6 (1-cup) servings", "4 or more servings".
const COUNTED_RE = new RegExp(`^\\+?(?: or more)?[\\s-]*(?:\\([^)]*\\) ?|${SIZE})?(?:${WORDS})?servings\\b`, "u");
// "4 large portions", but not "4 portions of cod".
const PORTIONS_RE = /^ (?:(?:generous|large|small|big|hearty|main|main-course|side|adult|full) )?portions\b(?= *(?:$|[,;:()!?]|for\b|or\b|as\b))/;
const SHAPING_RE = /\b(?:into|in|between|form|shape|scoop|roll|weigh|cut|divide|split|take|make)\b/;
// The people in "Makes 4 lunch portions" and in a bare "Yield: 4".
const MADE_FOR = new RegExp(`^\\s*(?:$|[.,;]|(?:\\([^)]*\\) ?|${SIZE})?(?:(?:${WORDS})?(?:servings?|portions?)|${PEOPLE})\\b)`, "u");
// "Serve 4 eggs on toast" is an instruction, "To serve 4" is not.
const SERVE_END = new RegExp(`^\\s*(?:$|[,;:()!?]|(?:${PEOPLE}|as|after|with|for|or|to|plus|hungry|generously|comfortably|easily|nicely)\\b)`);
// "Serve within 30 minutes" is not servings, and neither are calories. In
// "Serves 4 - 30 minutes" the dash separates, and "Calories:" is the next label.
const OTHER_RE =
  /^(?:(?:-| (?:to|or) )[\w./]+)?[\s-]*(?:min(?:ute)?s?|h(?:ou)?rs?|days?|weeks?|seconds?|degrees?|k?cal(?:ories)?)\b(?!\s*[:=])/;
// What follows is about something else: "Serves 4, with 2 eggs each".
const ASIDE_RE = /;|,(?!\d| (?:or|maybe|perhaps|possibly)\b)|\b(?:with|alongside|within|after|each|per)\b/;

/** "Makes a single serving". */
const SINGLE_RE = /^ (?:[\p{L}-]+ )?(?:serving|portion)\b/u;
/** The numbers in "8x8 pan". */
const isPanSize = (text: string, m: Measure) => /^ ?x ?\d/.test(text.slice(m.end)) || /\d ?x ?$/.test(text.slice(0, m.start));

const isMeasured = (m: Measure) => m.units.some(isMeasureWord);

// Recipe cards put the label and the number on lines of their own.
const LABEL_LINE_RE = /^([^\S\r\n]*(?:serves|servings|yields?|makes|feeds)[^\S\r\n]*:?)\s*[\r\n]\s*(?=(?:about |approx\.? )?[\d\u00bc-\u00be])/gim;
const NUMBER_LINE_RE = /^([^\S\r\n]*\d+(?:\s*[-\u2010-\u2015]\s*\d+)?)[^\S\r\n]*[\r\n]\s*(?=(?:servings|portions)\b)/gim;

/** Otherwise line by line, because "Lemon, for serving" above "2 tbsp butter" states nothing. */
const sentencesOf = (text: string) =>
  text
    .replace(LABEL_LINE_RE, "$1 ")
    .replace(NUMBER_LINE_RE, "$1 ")
    .split(/[\r\n\u2028\u2029|]+/)
    .flatMap((line) => norm(line).split(/(?<!\b(?:approx|ca|est))\.(?!\d)/))
    .map((sentence) => sentence.trim());

type Counted = Stated & { from: number; to: number };

/** "4-6 servings", but not "100 g portions" or "divide into 4 portions". */
function countedServings(sentence: string): Counted[] {
  const { numbers } = measures(sentence);
  return numbers.flatMap((m) => {
    if (m.implied || isMeasured(m)) return [];
    const after = sentence.slice(m.end);
    const lower = numbers.find((o) => o.upTo === m.value && o.end <= m.start) ?? m;
    const before = sentence.slice(0, lower.start);
    let words = COUNTED_RE.exec(after)?.[0] ?? null;
    // In "Calories: 320 Servings: 4" the number belongs to another label.
    const isNextLabel = words !== null && /^(?:\s*[:=]|\s+\d)/.test(after.slice(words.length));
    if (isNextLabel && !/^(?:(?:yields?|makes|about)[\s:]*)*$/.test(before)) words = null;
    if (words === null && !SHAPING_RE.test(before)) words = PORTIONS_RE.exec(after)?.[0] ?? null;
    if (words === null && m.value === 1 && before === "" && after === " serving") words = after;
    if (words === null) return [];
    const [from, to] = [lower.start, m.end + words.length];
    return [{ text: sentence.slice(from, to), value: lower.value, max: lower.upTo, people: true, implied: false, from, to }];
  });
}

export function statedServings(text: string): Stated[] {
  return sentencesOf(text).flatMap((sentence) => {
    const counted = countedServings(sentence);
    const found: Stated[] = [];
    // The "servings" in "4 servings (2 tacos each)" is no label for the 2.
    const says = [...sentence.matchAll(SAYS_RE)].filter((m) => !counted.some((c) => m.index > c.from && m.index < c.to));

    says.forEach((match, k) => {
      const [, makes, instruction] = match;
      const after = match.index + match[0].length;
      // measures() trims, so trim here too and its positions still fit.
      const at = after + /^\s*/.exec(sentence.slice(after))![0].length;
      const whole = sentence.slice(at, says[k + 1]?.index).trimEnd();
      const tail = whole.split(ASIDE_RE)[0].trimEnd();
      const numbersOf = (part: string) => measures(part).numbers.filter((m) => !m.size && !isPanSize(part, m) && !OTHER_RE.test(part.slice(m.end)));
      const numbers = numbersOf(tail);
      const first = numbers.find((m) => !m.implied);
      const upper = first && numbers.find((m) => m.value === first.upTo && m.start >= first.end);
      const lead = first ? tail.slice(0, first.start) : "";
      const rest = first ? sentence.slice(at + (upper ?? first).end) : "";
      if (instruction) {
        const isCount = first && Number.isInteger(first.value) && /^(?:: ?)?(?:(?:about|around|up to|between) )?$/.test(lead);
        if (!isCount || !SERVE_END.test(rest)) return;
      }
      const words = sentence.slice(match.index, at + tail.length);
      if (first) {
        // "Makes 24 cookies" is not 24 people, "Makes enough for 4" is, and "Yield: 4" may be.
        const people = !makes || /\bfor\b/.test(lead) || MADE_FOR.test(rest);
        found.push({ text: words, value: first.value, max: upper?.value ?? null, people: people && !isMeasured(first), implied: false });
      }
      const one = numbers.find((m) => m.implied);
      if (one) found.push({ text: words, value: 1, max: null, people: SINGLE_RE.test(tail.slice(one.end)), implied: true });
      // "Makes one pan (16 brownies)" also makes 16.
      if (makes && (!first || first.value === 1)) {
        const pieces = numbersOf(whole).find((m) => m.value > 1 && !isMeasured(m));
        if (pieces) found.push({ text: sentence.slice(match.index, at + whole.length), value: pieces.value, max: null, people: false, implied: false });
      }
    });
    return [...found, ...counted];
  });
}
