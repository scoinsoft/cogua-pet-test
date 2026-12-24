import { MODELS, type ModelId } from "./models";
import type { Usage } from "./schema";

export const NO_USAGE: Usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };

export function costUsd(model: ModelId, usage: Usage): number {
  const { price } = MODELS[model];
  return (
    (usage.input * price.input +
      usage.output * price.output +
      usage.cacheRead * price.cacheRead +
      usage.cacheWrite * price.cacheWrite) /
    1_000_000
  );
}

/** The most a call can cost: every character read as half a token, every allowed token written. */
export function worstCaseUsd(model: ModelId, inputChars: number, maxTokens: number): number {
  return costUsd(model, { ...NO_USAGE, cacheWrite: Math.ceil(inputChars / 2), output: maxTokens });
}
