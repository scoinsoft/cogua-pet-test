const VULGAR: Record<string, string> = {
  "½": "1/2", "⅓": "1/3", "⅔": "2/3", "¼": "1/4", "¾": "3/4",
  "⅕": "1/5", "⅖": "2/5", "⅗": "3/5", "⅘": "4/5", "⅙": "1/6", "⅚": "5/6",
  "⅛": "1/8", "⅜": "3/8", "⅝": "5/8", "⅞": "7/8",
};
const VULGAR_RE = new RegExp(`(\\d?)([${Object.keys(VULGAR).join("")}])`, "g");

/**
 * The form in which the recipe and the model's quotes are compared. It forgives
 * case, whitespace, curly quotes and dashes, and nothing else: "200 g flour" is
 * still not a quote of "200g flour".
 */
export function norm(text: string): string {
  return text
    // Before NFKC, which would turn "1½" into "11⁄2".
    .replace(VULGAR_RE, (_, digit: string, f: string) => (digit ? `${digit} ` : "") + VULGAR[f])
    .normalize("NFKC")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/[\u2010-\u2015]/g, "-")
    .replace(/\u2044/g, "/")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}
