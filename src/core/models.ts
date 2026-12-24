import type { Usage } from "./schema";

// Safe to import in the browser: the page builds its dropdown from this list.

export const MODEL_IDS = ["claude-sonnet-5-6", "claude-haiku-5-5"] as const;
export type ModelId = (typeof MODEL_IDS)[number];

export const DEFAULT_MODEL: ModelId = "claude-sonnet-5-6";

/**
 * US dollars per million tokens. Thinking is billed as output. Haiku costs more
 * for prompts over 100,000 tokens, which the recipe length limit rules out.
 */
export const MODELS: Record<ModelId, { name: string; price: Usage }> = {
  "claude-sonnet-5-6": { name: "Sonnet 5.6", price: { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 } },
  "claude-haiku-5-5": { name: "Haiku 5.5", price: { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125 } },
};
