import type { LanguageModelUsage } from "ai";
import type { GenerateFn } from "../../src/llm/types.js";

/** A recorded structured-generation call. */
export interface RecordedCall {
  modelSpec: string;
  system?: string;
  prompt: string;
}

/** Zeroed token usage for mocks that never touch a real provider. */
export function emptyUsage(): LanguageModelUsage {
  return {
    inputTokens: 0,
    inputTokenDetails: { noCacheTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 },
    outputTokens: 0,
    outputTokenDetails: { textTokens: 0, reasoningTokens: 0 },
    totalTokens: 0,
  } as LanguageModelUsage;
}

/**
 * Build a {@link GenerateFn} that returns each queued object in turn and records
 * every call. Throws if the queue is exhausted (surfacing over-calling in tests).
 */
export function queueGenerate(objects: readonly unknown[]): {
  generate: GenerateFn;
  calls: RecordedCall[];
} {
  const remaining = [...objects];
  const calls: RecordedCall[] = [];
  const generate = (async (args: {
    modelSpec: string;
    system?: string;
    prompt: string;
  }) => {
    calls.push({ modelSpec: args.modelSpec, system: args.system, prompt: args.prompt });
    if (remaining.length === 0) {
      throw new Error("queueGenerate: no more queued objects");
    }
    return { object: remaining.shift(), usage: emptyUsage() };
  }) as GenerateFn;
  return { generate, calls };
}
