import { createHash } from "node:crypto";

function dollars(name: string, fallback: number): number {
  const value = Number(process.env[name]);
  return process.env[name] && Number.isFinite(value) && value >= 0 ? value : fallback;
}

export const maxUsdPerRecipe = () => dollars("MAX_USD_PER_RECIPE", 0.1);
export const dailyBudgetUsd = () => dollars("DAILY_BUDGET_USD", 5);

// In memory, so it resets with the process and is not shared between servers.
// On globalThis because the dev server reloads modules on every edit.
const store = globalThis as typeof globalThis & { __spend?: { day: string; usd: number } };
const today = () => new Date().toISOString().slice(0, 10);

export function spentTodayUsd(): number {
  return store.__spend?.day === today() ? store.__spend.usd : 0;
}

export function recordSpend(usd: number): void {
  store.__spend = { day: today(), usd: spentTodayUsd() + usd };
}

/** Groups the log lines of one recipe. The lines themselves still quote parts of it. */
export const recipeId = (recipe: string) => createHash("sha256").update(recipe).digest("hex").slice(0, 8);
