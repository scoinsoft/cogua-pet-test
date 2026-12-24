import { maxUsdPerRecipe, recipeId, recordSpend } from "./budget";
import { canonicalise, checkDuplicates, checkIngredient, checkServings, isError } from "./checker";
import { claude, isApiError, type RecipeModel, type RepairItem, type Reply } from "./claude";
import { injectFault, type Fault } from "./faults";
import { DEFAULT_MODEL } from "./models";
import { norm } from "./normalize";
import { costUsd, NO_USAGE } from "./pricing";
import {
  NO_SERVINGS,
  type AttemptLog,
  type CheckedIngredient,
  type Extraction,
  type Ingredient,
  type NeedsLook,
  type ParseResult,
  type Repair,
  type RuleFailure,
  type Servings,
  type TargetFailures,
} from "./schema";

/** "2 tries max" is read as two retries after the first answer: three calls at most. */
export const MAX_RETRIES = 2;

export type ParseOptions = {
  model?: RecipeModel;
  fault?: Fault | null;
  maxUsd?: number;
  log?: (line: string) => void;
};

const failure = (rule: RuleFailure["rule"], message: string): RuleFailure => ({ rule, severity: "error", message });

const STOPPED: Record<string, string> = {
  max_tokens: "The answer was cut off because it was too long.",
  schema_enforcement_failed: "The answer did not match the required format.",
  invalid_json: "The answer did not match the required format.",
  refusal: "The model declined to answer.",
  api_error: "The call to the model failed.",
};
const stoppedMessage = (stopReason: string) => STOPPED[stopReason] ?? `The model stopped early (${stopReason}).`;

export async function parseRecipe(recipe: string, options: ParseOptions = {}): Promise<ParseResult> {
  const { model = claude(DEFAULT_MODEL), fault = null, maxUsd = maxUsdPerRecipe(), log = console.log } = options;

  // An entry is either accepted, or pending with the reasons it was rejected.
  const accepted = new Map<number, CheckedIngredient>();
  const pending = new Map<number, { ing: Ingredient; failures: RuleFailure[] }>();
  let servings: Servings | null = null;
  let pendingServings: { last: Servings; failures: RuleFailure[] } | null = null;
  // Set while there is no usable answer at all, so the next try reads everything again.
  let recipeFailures: RuleFailure[] | null = [];
  let notIngredients: Extraction["not_ingredients"] = [];

  const attempts: AttemptLog[] = [];
  let totalUsd = 0;
  let stoppedBy: NeedsLook["reason"] = "checker";

  const outstanding = (): TargetFailures[] => [
    ...(recipeFailures ? [{ target: "recipe" as const, failures: recipeFailures }] : []),
    ...[...pending].map(([target, { failures }]) => ({ target, failures })),
    ...(pendingServings ? [{ target: "servings" as const, failures: pendingServings.failures }] : []),
  ];

  /** Accepts what passes and leaves the rest pending. */
  const review = (candidates: Ingredient[], attempt: number) => {
    const duplicates = checkDuplicates(candidates, [...accepted.values()]);
    for (const ing of candidates) {
      const all = [...checkIngredient(ing, recipe), ...(duplicates.has(ing.index) ? [duplicates.get(ing.index)!] : [])];
      const failures = all.filter(isError);
      if (failures.length > 0) {
        pending.set(ing.index, { ing, failures });
      } else {
        pending.delete(ing.index);
        accepted.set(ing.index, {
          ...canonicalise(ing),
          status: attempt === 1 ? "ok" : "fixed_on_retry",
          passedOn: attempt,
          warnings: all.filter((f) => !isError(f)),
        });
      }
    }
  };

  const reviewServings = (candidate: Servings) => {
    const failures = checkServings(candidate, recipe);
    if (failures.length > 0) pendingServings = { last: candidate, failures };
    else [servings, pendingServings] = [candidate, null];
  };

  const applyExtraction = (data: Extraction, attempt: number) => {
    if (data.ingredients.length === 0) {
      recipeFailures = [failure("NO_INGREDIENTS", "No ingredients were returned. List every food in the recipe.")];
      return;
    }
    recipeFailures = null;
    notIngredients = data.not_ingredients;
    // Do not trust the model to number its own entries.
    const numbered = data.ingredients.map((ing, index) => ({ ...ing, index }));
    review(fault ? injectFault(numbered, fault) : numbered, attempt);
    reviewServings(data.servings);
  };

  const applyRepair = (data: Repair, attempt: number, notes: string[]) => {
    for (const index of data.merged_away) {
      const entry = pending.get(index);
      if (!entry) continue;
      // Dropping an entry is only safe while its twin is still here, or the
      // model could make a hard ingredient disappear.
      const others = [...accepted.values(), ...[...pending.values()].map((p) => p.ing)];
      const hasTwin = others.some((o) => o.index !== index && norm(o.source_text) === norm(entry.ing.source_text));
      if (hasTwin) {
        pending.delete(index);
        notes.push(`merged entry ${index} (${entry.ing.name}) into its duplicate`);
      } else {
        notes.push(`refused to drop entry ${index} (${entry.ing.name})`);
      }
    }

    const fixes = new Map<number, Ingredient>();
    for (const fix of data.fixes) {
      if (pending.has(fix.index) && !fixes.has(fix.index)) fixes.set(fix.index, fix);
      else notes.push(`ignored an entry for index ${fix.index}, which was not asked for`);
    }
    for (const [index, entry] of pending) {
      if (!fixes.has(index) && !entry.failures.some((f) => f.rule === "NOT_RETURNED")) {
        entry.failures = [...entry.failures, failure("NOT_RETURNED", `No corrected entry for index ${index} was returned.`)];
      }
    }
    const candidates = [...fixes.values()];
    review(fault === "always" && fixes.has(0) ? injectFault(candidates.sort((a, b) => a.index - b.index), fault) : candidates, attempt);
    if (pendingServings && data.servings) reviewServings(data.servings);
  };

  for (let attempt = 1; attempt <= 1 + MAX_RETRIES && outstanding().length > 0; attempt++) {
    const errorsSent = attempt === 1 ? [] : outstanding();
    const wholeRecipe = recipeFailures?.map((f) => f.message);
    const items: RepairItem[] = [
      ...[...pending.values()].map(({ ing, failures }) => ({ target: ing.index, previous: ing, errors: failures.map((f) => f.message) })),
      ...(pendingServings ? [servingsItem(pendingServings)] : []),
    ];

    const worstCase = wholeRecipe ? model.maxCost.extract(recipe, wholeRecipe) : model.maxCost.repair(recipe, items);
    if (totalUsd + worstCase > maxUsd) {
      stoppedBy = "budget";
      break;
    }

    const started = performance.now();
    const notes: string[] = [];
    let reply: Reply<Extraction> | Reply<Repair>;
    try {
      if (wholeRecipe) {
        const extraction = (reply = await model.extract(recipe, wholeRecipe));
        if (extraction.data) applyExtraction(extraction.data, attempt);
      } else {
        const repair = (reply = await model.repair(recipe, items));
        if (repair.data) applyRepair(repair.data, attempt, notes);
      }
    } catch (e) {
      // On a retry, keep what already passed instead of failing the whole request.
      if (attempt === 1 || !isApiError(e)) throw e;
      reply = { data: null, stopReason: "api_error", usage: NO_USAGE };
      notes.push(e instanceof Error ? e.message : String(e));
    }

    if (!reply.data) {
      notes.push(stoppedMessage(reply.stopReason));
      if (recipeFailures) recipeFailures = [failure("NO_USABLE_OUTPUT", stoppedMessage(reply.stopReason))];
    }

    const cost = costUsd(model.id, reply.usage);
    totalUsd += cost;
    recordSpend(cost);
    const entry: AttemptLog = {
      attempt,
      kind: wholeRecipe ? "extract" : "repair",
      stopReason: reply.stopReason,
      errorsSent,
      errorsAfter: outstanding(),
      notes,
      usage: reply.usage,
      costUsd: cost,
      ms: Math.round(performance.now() - started),
      faultInjected: fault && (attempt === 1 || fault === "always") ? fault : null,
    };
    attempts.push(entry);
    log(JSON.stringify({ recipe: recipeId(recipe), model: model.id, ...entry }));

    if (reply.stopReason === "refusal" || reply.stopReason === "api_error") {
      stoppedBy = reply.stopReason;
      break;
    }
  }

  const unresolved = { attempts: attempts.length, reason: stoppedBy };
  const needsLook: NeedsLook[] = outstanding().map(({ target, failures }) => ({
    target,
    failures,
    last: target === "recipe" ? null : target === "servings" ? pendingServings!.last : pending.get(target)!.ing,
    ...unresolved,
  }));

  return {
    model: model.id,
    // Unverified servings are treated as unknown, so the page asks.
    servings: servings ?? NO_SERVINGS,
    ingredients: [...accepted.values()].sort((a, b) => a.index - b.index),
    notIngredients,
    needsLook,
    attempts,
    totalUsd,
  };
}

const servingsItem = (p: { last: Servings; failures: RuleFailure[] }): RepairItem => ({
  target: "servings",
  previous: p.last,
  errors: p.failures.map((f) => f.message),
});
