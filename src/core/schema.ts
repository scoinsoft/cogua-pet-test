import { z } from "zod";
import type { ModelId } from "./models";

// These schemas are sent to the model as its output format, so every key must
// always be present: use .nullable(), never .optional().

export const AlternativeSchema = z.object({
  text: z.string(),
  amount: z.number().nullable(),
  unit: z.string().nullable(),
});

export const IngredientSchema = z.object({
  index: z.int(),
  name: z.string(),
  amount: z.number().nullable(),
  /** Upper end of a range such as "2-3 carrots", otherwise null. */
  amount_max: z.number().nullable(),
  /** A free string, not an enum: the checker decides what a real unit is. */
  unit: z.string().nullable(),
  /** Prep words, package size, "to taste". */
  note: z.string().nullable(),
  alternative: AlternativeSchema.nullable(),
  source_text: z.string(),
});

export const ServingsSchema = z.object({
  value: z.int().nullable(),
  max: z.int().nullable(),
  /** "Makes 12 pancakes" is a yield, not a number of people. */
  yield: z.object({ amount: z.number(), unit: z.string() }).nullable(),
  approximate: z.boolean(),
  source_text: z.string().nullable(),
});

export const ExtractionSchema = z.object({
  servings: ServingsSchema,
  ingredients: z.array(IngredientSchema),
  /** Somewhere to put numbers and foods that are not ingredients. */
  not_ingredients: z.array(z.object({ text: z.string(), reason: z.string() })),
});

export const RepairSchema = z.object({
  fixes: z.array(IngredientSchema),
  /** Indexes merged into another entry. Only honoured for duplicates. */
  merged_away: z.array(z.int()),
  servings: ServingsSchema.nullable(),
});

export type Alternative = z.infer<typeof AlternativeSchema>;
export type Ingredient = z.infer<typeof IngredientSchema>;
export type Servings = z.infer<typeof ServingsSchema>;
export type Extraction = z.infer<typeof ExtractionSchema>;
export type Repair = z.infer<typeof RepairSchema>;

export type RuleId =
  | "SOURCE_NOT_FOUND"
  | "SOURCE_DUPLICATE"
  | "AMOUNT_INVALID"
  | "AMOUNT_NOT_IN_TEXT"
  | "AMOUNT_MISSING"
  | "UNIT_UNKNOWN"
  | "UNIT_NOT_IN_TEXT"
  | "UNIT_WITHOUT_AMOUNT"
  | "AMOUNT_UNIT_MISMATCH"
  | "NAME_INVALID"
  | "ALTERNATIVE_INVALID"
  | "SERVINGS_SOURCE"
  | "NO_INGREDIENTS"
  | "NOT_RETURNED"
  | "NO_USABLE_OUTPUT"
  | "NAME_NOT_IN_TEXT"
  | "AMOUNT_UNIT_UNSURE"
  | "UNIT_UNCLEAR"
  | "WILL_NOT_SCALE";

export type RuleFailure = {
  rule: RuleId;
  /** Errors are sent back to the model. Warnings are only shown. */
  severity: "error" | "warning";
  message: string;
};

/** What a failure is about: one ingredient, the servings, or the whole recipe. */
export type Target = number | "servings" | "recipe";

export type TargetFailures = { target: Target; failures: RuleFailure[] };

export type Usage = {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
};

export type AttemptLog = {
  attempt: number;
  kind: "extract" | "repair";
  stopReason: string;
  /** What the model was told was wrong. Empty on the first attempt. */
  errorsSent: TargetFailures[];
  /** What was still wrong after this attempt. */
  errorsAfter: TargetFailures[];
  notes: string[];
  usage: Usage;
  costUsd: number;
  ms: number;
  faultInjected: string | null;
};

export type NeedsLook = {
  target: Target;
  last: Ingredient | Servings | null;
  failures: RuleFailure[];
  attempts: number;
  reason: "checker" | "refusal" | "budget" | "api_error";
};

export type CheckedIngredient = Ingredient & {
  status: "ok" | "fixed_on_retry";
  /** The attempt on which it passed. */
  passedOn: number;
  warnings: RuleFailure[];
};

export type ParseResult = {
  /** The model that read this recipe. */
  model: ModelId;
  servings: Servings;
  ingredients: CheckedIngredient[];
  notIngredients: Extraction["not_ingredients"];
  needsLook: NeedsLook[];
  attempts: AttemptLog[];
  totalUsd: number;
};

export const NO_SERVINGS: Servings = {
  value: null,
  max: null,
  yield: null,
  approximate: false,
  source_text: null,
};
