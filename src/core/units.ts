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
  tbsp: { kind: "volume", aliases: ["tbsps", "tbs", "tbl", "tablespoon", "tablespoons"] },
  cup: { kind: "volume", aliases: ["cups", "c"] },
  "fl oz": { kind: "volume", aliases: ["fluid ounce", "fluid ounces"] },
  pint: { kind: "volume", aliases: ["pints", "pt"] },
  quart: { kind: "volume", aliases: ["quarts", "qt"] },
  gallon: { kind: "volume", aliases: ["gallons", "gal"] },
  can: { kind: "count", aliases: ["cans", "tin", "tins"] },
  box: { kind: "count", aliases: ["boxes"] },
  package: { kind: "count", aliases: ["packages", "pkg", "packet", "packets", "pack", "packs"] },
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
  if (unit === "tsp" || unit === "tbsp") aliases.push("t");
  // A digit may touch the unit ("200g"), a letter may not.
  return new RegExp(`(?<![a-z])(?:${aliases.join("|")})(?![a-z])`);
}

const ALIAS_REGEX = new Map(UNIT_NAMES.map((unit) => [unit, aliasRegex(unit)]));

export function unitAppearsIn(unit: string, text: string): boolean {
  return ALIAS_REGEX.get(unit)?.test(norm(text)) ?? false;
}

export function hasApproxUnit(text: string): boolean {
  return UNIT_NAMES.some((u) => UNITS[u].kind === "approx" && unitAppearsIn(u, text));
}

/** True for "oz" or "cups", false for "cloves", which is also a spice. */
export function isMeasureWord(text: string): boolean {
  const unit = canonUnit(text);
  return unit !== null && UNITS[unit].kind !== "count";
}
