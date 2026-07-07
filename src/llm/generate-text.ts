import { generateText as aiGenerateText, type LanguageModelUsage } from "ai";
import { resolveModel } from "./registry.js";

/**
 * Arguments to a single free-text generation call. Mirrors {@link GenerateArgs}
 * but for unstructured text output (used only for the conventional-commit message
 * in the ship step — there is no schema to validate against).
 */
export interface GenerateTextArgs {
  /** Provider-agnostic `provider:modelId` string (see {@link resolveModel}). */
  modelSpec: string;
  /** Optional system prompt. */
  system?: string;
  /** The user prompt. */
  prompt: string;
}

/**
 * The result of a free-text generation call: the generated text plus the
 * provider-reported token usage (optional so a stub — e.g. the `--dry-run`
 * generator — can omit it without fabricating a usage object).
 */
export interface GenerateTextResult {
  /** The generated text. */
  text: string;
  /** Token usage as reported by the provider, when available. */
  usage?: LanguageModelUsage;
}

/**
 * The injectable seam for free-text generation. Defaults to the live
 * implementation ({@link generateText}); tests and `--dry-run` inject a stub so
 * no network call is ever made.
 */
export type GenerateTextFn = (args: GenerateTextArgs) => Promise<GenerateTextResult>;

/**
 * The default {@link GenerateTextFn}: resolve the model and call the AI SDK's
 * `generateText`. Kept separate from `generateStructured` because the commit
 * message is prose, not a schema-bound object.
 *
 * @param args - Model spec, optional system prompt, and user prompt.
 * @returns The generated text and the provider-reported token usage.
 */
export const generateText: GenerateTextFn = async (args) => {
  const model = resolveModel(args.modelSpec);
  const result = await aiGenerateText({
    model,
    ...(args.system !== undefined ? { system: args.system } : {}),
    prompt: args.prompt,
  });
  return { text: result.text, usage: result.usage };
};
