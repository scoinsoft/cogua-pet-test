import { norm } from "./normalize";

type UnitKind = "mass" | "volume" | "count" | "approx";

const UNITS: Record<string, { kind: UnitKind; aliases: string[] }> = {
  g: { kind: "mass", aliases: ["gram", "grams", "gm", "gms"] },
  kg: { kind: "mass", aliases: ["kilogram", "kilograms", "kilo", "kilos"] },
  oz: { kind: "mass", aliases: ["ounce", "ounces"] },
  lb: { kind: "mass", aliases: ["lbs", "pound", "pounds"] },
  ml: { kind: "volume", aliases: ["milliliter", "milliliters", "millilitre", "millilitres"] },
  l: { kind: "volume", aliases: ["liter", "liters", "litre", "litres"] },
  tsp: { kind: "volume", aliases: ["tsps", "teaspoon", "teaspoons"] },
  tbsp: { kind: "volume", aliases: ["tbsps", "tbs", "tbl", "tbls", "tblsp", "tb", "tablespoon", "tablespoons"] },
  cup: { kind: "volume", aliases: ["cups", "c"] },
  "fl oz": { kind: "volume", aliases: ["fluid ounce", "fluid ounces"] },
  pint: { kind: "volume", aliases: ["pints", "pt"] },
  quart: { kind: "volume", aliases: ["quarts", "qt"] },
  gallon: { kind: "volume", aliases: ["gallons", "gal"] },
  can: { kind: "count", aliases: ["cans", "tin", "tins"] },
  box: { kind: "count", aliases: ["boxes"] },
  package: { kind: "count", aliases: ["packages", "pkg", "pkgs", "packet", "packets", "pack", "packs"] },
  jar: { kind: "count", aliases: ["jars"] },
  bottle: { kind: "count", aliases: ["bottles"] },
  bag: { kind: "count", aliases: ["bags"] },
  clove: { kind: "count", aliases: ["cloves"] },
  slice: { kind: "count", aliases: ["slices"] },
  stick: { kind: "count", aliases: ["sticks"] },
  head: { kind: "count", aliases: ["heads"] },
  stalk: { kind: "count", aliases: ["stalks"] },
  sprig: { kind: "count", aliases: ["sprigs"] },
  bunch: { kind: "count", aliases: ["bunches"] },
  piece: { kind: "count", aliases: ["pieces"] },
  pinch: { kind: "approx", aliases: ["pinches"] },
  dash: { kind: "approx", aliases: ["dashes"] },
  handful: { kind: "approx", aliases: ["handfuls"] },
  splash: { kind: "approx", aliases: ["splashes"] },
};

export const UNIT_NAMES = Object.keys(UNITS);

const BY_ALIAS = new Map<string, string>();
for (const [unit, { aliases }] of Object.entries(UNITS)) {
  for (const alias of [unit, ...aliases]) BY_ALIAS.set(alias, unit);
}

/** "lbs" -> "lb", "Tablespoons" -> "tbsp", "smidgen" -> null. */
export function canonUnit(raw: string): string | null {
  const text = raw.trim().replace(/\.$/, "");
  // The one place where case matters.
  if (text === "T") return "tbsp";
  if (text === "t") return "tsp";
  return BY_ALIAS.get(norm(text)) ?? null;
}

function aliasRegex(unit: string): RegExp {
  const aliases = [unit, ...UNITS[unit].aliases];
  // A digit may touch the unit ("200g"), a letter may not.
  return new RegExp(`(?<![a-z])(?:${aliases.join("|")})(?![a-z])`);
}

// A lone "t" or "T", but not the one in "don't", "T-bone" or "T2".
const LONE_T = /(?<![\p{L}\p{M}'\u2018\u2019`])[tT\uff34\uff54](?![\p{L}\p{M}\p{N}'\u2018\u2019`]|[-\u2010\u2011](?!ish)\p{L})/gu;

const spoonOf = (letter: string) => canonUnit(letter.normalize("NFKC"))!;

/** The spoons that the text writes as a single letter: "1 T oil" -> ["tbsp"]. */
export const loneSpoons = (text: string): string[] => (text.match(LONE_T) ?? []).map(spoonOf);

/**
 * Spells out "1 T oil" as "1 tbsp oil" and "1 t salt" as "1 tsp salt". Only
 * case tells them apart, so this must run before norm().
 */
export const spellSpoons = (text: string): string => text.replace(LONE_T, spoonOf);

const ALIAS_REGEX = new Map(UNIT_NAMES.map((unit) => [unit, aliasRegex(unit)]));

export function unitAppearsIn(unit: string, text: string): boolean {
  return ALIAS_REGEX.get(unit)?.test(norm(text)) ?? false;
}

export function hasApproxUnit(text: string): boolean {
  return UNIT_NAMES.some((u) => UNITS[u].kind === "approx" && unitAppearsIn(u, text));
}

const SPOON_OR_CUP = new Set(["tsp", "tbsp", "cup"]);
/** Can `unit` be the size of one `item`, as in "1 lb bag"? "1 tsp cloves" is not one clove. */
export const isSizeOf = (unit: string, item: string) => !isCount(unit) && !SPOON_OR_CUP.has(unit) && isCount(item) && item !== "clove";

export const isCount = (unit: string) => UNITS[unit].kind === "count";

/** True for "oz" or "cups", false for "cloves", which is also a spice. */
export function isMeasureWord(text: string): boolean {
  const unit = canonUnit(text);
  return unit !== null && UNITS[unit].kind !== "count";
}
