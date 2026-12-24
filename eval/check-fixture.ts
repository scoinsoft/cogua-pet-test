// npm run check:fixture
// Runs the checker on a made-up bad answer that breaks every rule. No AI, no cost.
import { readFileSync } from "node:fs";
import { checkDuplicates, checkIngredient, checkServings, isError } from "../src/core/checker";
import { SAMPLES } from "../src/core/samples";
import { ExtractionSchema, type RuleFailure, type RuleId } from "../src/core/schema";

const EVERY_RULE: RuleId[] = [
  "SOURCE_NOT_FOUND", "SOURCE_DUPLICATE", "AMOUNT_INVALID", "AMOUNT_NOT_IN_TEXT", "AMOUNT_MISSING", "UNIT_UNKNOWN",
  "UNIT_NOT_IN_TEXT", "UNIT_WITHOUT_AMOUNT", "AMOUNT_UNIT_MISMATCH", "NAME_INVALID", "ALTERNATIVE_INVALID", "SERVINGS_SOURCE",
];

const recipe = SAMPLES.find((s) => s.id === "chili")!.text;
const fixture = new URL("./fixtures/bad-output.chili.json", import.meta.url);
const answer = ExtractionSchema.parse(JSON.parse(readFileSync(fixture, "utf8")));

const caught = new Set<RuleId>();
const print = (title: string, failures: RuleFailure[]) => {
  console.log(`\n${title}`);
  for (const f of failures) {
    caught.add(f.rule);
    console.log(`  ${f.rule}\n    ${f.message}`);
  }
};

console.log(recipe);
const duplicates = checkDuplicates(answer.ingredients);
for (const ing of answer.ingredients) {
  const duplicate = duplicates.get(ing.index);
  print(`${ing.index}. ${ing.name}`, [...checkIngredient(ing, recipe).filter(isError), ...(duplicate ? [duplicate] : [])]);
}
print("servings", checkServings(answer.servings, recipe));

const missed = EVERY_RULE.filter((rule) => !caught.has(rule));
console.log(`\n${EVERY_RULE.length - missed.length} of ${EVERY_RULE.length} rules caught something.`);
if (missed.length > 0) {
  console.log(`Not triggered: ${missed.join(", ")}`);
  process.exitCode = 1;
}
