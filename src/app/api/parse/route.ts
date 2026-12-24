import { dailyBudgetUsd, spentTodayUsd } from "@/core/budget";
import { claude, isApiError, isCredentialError } from "@/core/claude";
import { FAULTS } from "@/core/faults";
import { MAX_RECIPE_CHARS } from "@/core/limits";
import { DEFAULT_MODEL, MODEL_IDS } from "@/core/models";
import { parseRecipe } from "@/core/pipeline";
import { z } from "zod";

const Body = z.object({
  recipe: z
    .string()
    .max(MAX_RECIPE_CHARS, `The recipe is longer than ${MAX_RECIPE_CHARS} characters.`)
    .refine((text) => text.trim().length > 0, "Paste a recipe first."),
  // Only listed models, so a request cannot pick an expensive one.
  model: z.enum(MODEL_IDS, "Choose one of the listed models.").default(DEFAULT_MODEL),
  fault: z.enum(FAULTS).nullish(),
});

const fail = (status: number, error: string) => Response.json({ error }, { status });

export async function POST(request: Request) {
  const body = Body.safeParse(await request.json().catch(() => null));
  if (!body.success) return fail(400, body.error.issues[0].message);

  if (spentTodayUsd() >= dailyBudgetUsd()) {
    return fail(429, "Today's AI budget is used up. It resets at midnight UTC.");
  }

  const fault = process.env.NODE_ENV === "production" ? null : body.data.fault;
  try {
    return Response.json(await parseRecipe(body.data.recipe, { model: claude(body.data.model), fault }));
  } catch (e) {
    if (isCredentialError(e)) {
      return fail(500, "No working Anthropic credentials. Copy .env.example to .env, set ANTHROPIC_API_KEY and restart the server.");
    }
    if (isApiError(e)) {
      console.error(e);
      return fail(502, "The AI service could not be reached. Try again in a minute.");
    }
    throw e;
  }
}
