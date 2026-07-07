import { generateText as aiGenerateText, type LanguageModelUsage } from "ai";
import { CLAUDE_CLI_PREFIX, generateTextViaClaudeCli } from "./claude-cli.js";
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
  /**
   * Real dollar cost of the call, when the provider reports one. The AI SDK path
   * leaves this undefined (v1 does not price its tokens); the `claude-cli:` path
   * populates it from the CLI's `total_cost_usd`.
   */
  costUsd?: number;
}

/**
 * The injectable seam for free-text generation. Defaults to the live
 * implementation ({@link generateText}); tests and `--dry-run` inject a stub so
 * no network call is ever made.
 */
export type GenerateTextFn = (args: GenerateTextArgs) => Promise<GenerateTextResult>;

/**
 * The default {@link GenerateTextFn}. `claude-cli:*` specs route through the local
 * Claude Code CLI on subscription auth (priced, no API key); every other prefix
 * resolves to an AI SDK model and calls `generateText`. Kept separate from
 * `generateStructured` because the commit message is prose, not a schema-bound
 * object.
 *
 * @param args - Model spec, optional system prompt, and user prompt.
 * @returns The generated text, the provider-reported token usage, and (via
 *   `claude-cli:`) the real dollar cost.
 */
export const generateText: GenerateTextFn = async (args) => {
  if (args.modelSpec.startsWith(CLAUDE_CLI_PREFIX)) {
    return generateTextViaClaudeCli(args);
  }
  const model = resolveModel(args.modelSpec);
  const result = await aiGenerateText({
    model,
    ...(args.system !== undefined ? { system: args.system } : {}),
    prompt: args.prompt,
  });
  return { text: result.text, usage: result.usage };
};
