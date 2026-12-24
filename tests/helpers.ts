import { NO_SERVINGS, type Ingredient, type Servings } from "../src/core/schema";

export const ingredient = (over: Partial<Ingredient> = {}): Ingredient => ({
  index: 0,
  name: "ground beef",
  amount: 2,
  amount_max: null,
  unit: "lb",
  note: null,
  alternative: null,
  source_text: "2 lbs ground beef",
  ...over,
});

export const servings = (over: Partial<Servings> = {}): Servings => ({ ...NO_SERVINGS, ...over });
