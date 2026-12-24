import type { Usage } from "./schema";

/** Claude Sonnet 5.6, US dollars per million tokens. Thinking is billed as output. */
export const PRICE = { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 };

export const NO_USAGE: Usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };

export function costUsd(usage: Usage): number {
  return (
    (usage.input * PRICE.input +
      usage.output * PRICE.output +
      usage.cacheRead * PRICE.cacheRead +
      usage.cacheWrite * PRICE.cacheWrite) /
    1_000_000
  );
}

/** The most a call can cost: every character read as half a token, every allowed token written. */
export function worstCaseUsd(inputChars: number, maxTokens: number): number {
  return costUsd({ ...NO_USAGE, cacheWrite: Math.ceil(inputChars / 2), output: maxTokens });
}
