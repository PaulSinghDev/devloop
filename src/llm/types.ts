import type { LanguageModelUsage } from "ai";
import type { z } from "zod";

/**
 * The arguments to a single structured generation call. `schema` drives both the
 * request (the model is asked to emit JSON matching it) and validation of the
 * response, so `object` is guaranteed to satisfy `T`.
 */
export interface GenerateArgs<T> {
  /** Provider-agnostic `provider:modelId` string (see {@link resolveModel}). */
  modelSpec: string;
  /** Zod schema the returned object must satisfy. */
  schema: z.ZodType<T>;
  /** Optional system prompt. */
  system?: string;
  /** The user prompt. */
  prompt: string;
}

/**
 * The result of a structured generation call: the validated object plus the
 * provider-reported token usage (retained for later cost accounting).
 */
export interface GenerateResult<T> {
  /** The validated object, guaranteed to satisfy the request schema. */
  object: T;
  /** Token usage as reported by the provider. */
  usage: LanguageModelUsage;
  /**
   * Real dollar cost of the call, when the provider reports one. The AI SDK path
   * leaves this undefined (v1 does not price its tokens); the `claude-cli:` path
   * populates it from the CLI's `total_cost_usd`. Optional so it is backward
   * compatible with every existing call site.
   */
  costUsd?: number;
}

/**
 * The single seam through which every pipeline module reaches an LLM. Each
 * pipeline function accepts a `GenerateFn` (defaulting to the live
 * implementation) so tests can inject a mock and make zero network calls.
 */
export type GenerateFn = <T>(args: GenerateArgs<T>) => Promise<GenerateResult<T>>;
