// npm run eval                    run the 3 recipes and compare with eval/gold
// npm run eval -- --model claude-haiku-5-5    the same with another model
// npm run eval -- --strict        exit 1 if anything is wrong, for CI
// npm run eval -- --fault unit    plant an error in the first answer of each recipe
import { readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { claude, EFFORT, isApiError, isCredentialError } from "../src/core/claude";
import { FAULTS, type Fault } from "../src/core/faults";
import { DEFAULT_MODEL, MODEL_IDS, type ModelId } from "../src/core/models";
import { parseRecipe } from "../src/core/pipeline";
import { SAMPLES } from "../src/core/samples";
import { FIELDS, score, type Gold, type Score } from "./score";
import type { ParseResult } from "../src/core/schema";

const { values } = parseArgs({
  options: { strict: { type: "boolean", default: false }, fault: { type: "string" }, model: { type: "string", default: DEFAULT_MODEL } },
});
const fault = (values.fault ?? null) as Fault | null;
if (fault && !FAULTS.includes(fault)) {
  console.error(`--fault must be one of: ${FAULTS.join(", ")}`);
  process.exit(2);
}

const model = values.model as ModelId;
if (!MODEL_IDS.includes(model)) {
  console.error(`--model must be one of: ${MODEL_IDS.join(", ")}`);
  process.exit(2);
}
const LAST_RUN = new URL(`./last-run.${model}.txt`, import.meta.url);

type Run = { title: string; result: ParseResult; score: Score };

async function runAll(): Promise<Run[]> {
  return Promise.all(
    SAMPLES.map(async ({ id, title, text }) => {
      const gold: Gold = JSON.parse(readFileSync(new URL(`./gold/${id}.json`, import.meta.url), "utf8"));
      const result = await parseRecipe(text, { model: claude(model), fault, log: () => {} });
      return { title, result, score: score(gold, result) };
    }),
  );
}

const usd = (n: number) => `$${n.toFixed(4)}`;
const sum = (runs: Run[], f: (r: Run) => number) => runs.reduce((total, r) => total + f(r), 0);

function table(rows: string[][]): string {
  const widths = rows[0].map((_, i) => Math.max(...rows.map((r) => r[i].length)));
  return rows.map((r) => r.map((cell, i) => (i === 0 ? cell.padEnd(widths[i]) : cell.padStart(widths[i]))).join("  ").trimEnd()).join("\n");
}

function report(runs: Run[]): string {
  const out = [`${model}, effort ${EFFORT}, ${new Date().toISOString().slice(0, 10)}${fault ? `, planted error: ${fault}` : ""}`];

  for (const { title, result, score: s } of runs) {
    out.push("", title);
    for (const line of s.lines) {
      out.push(`  ${line.status.toUpperCase().padEnd(12)}  ${line.label}`);
      for (const m of line.mistakes) out.push(`                  ${m.field}: expected ${m.expected}, got ${m.got}`);
    }
    out.push(s.servings ? `  WRONG         servings: expected ${s.servings.expected}, got ${s.servings.got}` : "  RIGHT         servings");
    for (const a of result.attempts) {
      const failed = a.errorsAfter.flatMap((e) => e.failures.map((f) => `${e.target}: ${f.rule}`));
      if (failed.length > 0) out.push(`  try ${a.attempt} failed the checker on ${failed.join(", ")}`);
    }
  }

  const row = (name: string, group: Run[]): string[] => {
    const expected = sum(group, (r) => r.score.expected);
    return [
      name,
      `${sum(group, (r) => r.score.right)}/${expected}`,
      ...FIELDS.map((f) => `${sum(group, (r) => r.score.fields[f])}/${expected}`),
      `${sum(group, (r) => (r.score.servings ? 0 : 1))}/${group.length}`,
      String(sum(group, (r) => r.result.needsLook.length)),
      String(sum(group, (r) => r.result.attempts.length)),
      String(sum(group, (r) => sumUsage(r, "input") + sumUsage(r, "cacheWrite") + sumUsage(r, "cacheRead"))),
      String(sum(group, (r) => sumUsage(r, "cacheRead"))),
      String(sum(group, (r) => sumUsage(r, "cacheWrite"))),
      String(sum(group, (r) => sumUsage(r, "output"))),
      usd(sum(group, (r) => r.result.totalUsd)),
    ];
  };
  out.push(
    "",
    table([
      ["recipe", "right", ...FIELDS, "servings", "needs look", "calls", "tokens in", "cache read", "cache written", "tokens out", "cost"],
      ...runs.map((r) => row(r.title, [r])),
      row("total", runs),
    ]),
  );
  return out.join("\n") + "\n";
}

const sumUsage = (r: Run, key: "input" | "output" | "cacheRead" | "cacheWrite") => r.result.attempts.reduce((n, a) => n + a.usage[key], 0);

try {
  const runs = await runAll();
  const text = report(runs);
  console.log(text);
  if (!fault) writeFileSync(LAST_RUN, text);
  const perfect = runs.every((r) => !r.score.servings && r.score.lines.every((l) => l.status === "right"));
  if (values.strict && !perfect) process.exitCode = 1;
} catch (e) {
  if (isCredentialError(e)) console.error("No working Anthropic credentials. Copy .env.example to .env and set ANTHROPIC_API_KEY.");
  else if (isApiError(e)) console.error(`The AI service could not be reached: ${(e as Error).message}`);
  else throw e;
  process.exitCode = 2;
}
