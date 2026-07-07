import { anthropic } from "@ai-sdk/anthropic";
import { google } from "@ai-sdk/google";
import { openai } from "@ai-sdk/openai";
import { generateObject, type LanguageModel } from "ai";
import { CLAUDE_CLI_PREFIX, generateStructuredViaClaudeCli } from "./claude-cli.js";
import type { GenerateArgs, GenerateFn } from "./types.js";

/**
 * The provider prefixes {@link resolveModel} understands. Adding a provider is a
 * one-line change here plus an import; every call site stays provider-agnostic.
 */
const SUPPORTED_PREFIXES = ["anthropic", "openai", "google"] as const;

/** Human-readable list of accepted prefixes for error messages. */
function supportedList(): string {
  return SUPPORTED_PREFIXES.map((prefix) => `${prefix}:`).join(", ");
}

/**
 * Resolve a `provider:modelId` string to a concrete AI SDK language model.
 *
 * Provider instantiation does not require an API key (the SDK reads the relevant
 * env var only when an actual request is made), so this is safe to call in
 * tests. Provider swapping is therefore a config-only change.
 *
 * @param spec - A `provider:modelId` string, e.g. `"anthropic:claude-opus-4-8"`.
 * @returns The resolved AI SDK model instance.
 * This resolves AI-SDK providers only. `claude-cli:*` specs never reach here:
 * {@link generateStructured} and `generateText` dispatch them to the local Claude
 * Code CLI before model resolution.
 *
 * @throws With an actionable message listing supported prefixes when `spec` is
 *   malformed (no colon, empty provider, or empty model id) or names an unknown
 *   provider.
 */
export function resolveModel(spec: string): LanguageModel {
  const separator = spec.indexOf(":");
  if (separator <= 0 || separator === spec.length - 1) {
    throw new Error(
      `Malformed model spec "${spec}". Expected "provider:modelId" where provider is one of: ${supportedList()}, or "${CLAUDE_CLI_PREFIX}modelId" for subscription-auth judgment calls.`,
    );
  }

  const provider = spec.slice(0, separator);
  const modelId = spec.slice(separator + 1);

  switch (provider) {
    case "anthropic":
      return anthropic(modelId);
    case "openai":
      return openai(modelId);
    case "google":
      return google(modelId);
    default:
      throw new Error(
        `Unknown model provider "${provider}" in "${spec}". Supported prefixes: ${supportedList()}, ${CLAUDE_CLI_PREFIX}`,
      );
  }
}

/**
 * The default {@link GenerateFn}. `claude-cli:*` specs route through the local
 * Claude Code CLI on subscription auth (priced, no API key); every other prefix
 * resolves to an AI SDK model and calls `generateObject` with the given zod
 * schema. Both paths return the validated object plus token usage (and, for
 * `claude-cli:`, the real dollar cost). Every pipeline module accepts this as its
 * default `generate` dependency so tests can substitute a mock and never touch
 * the network.
 *
 * @typeParam T - The type described by `schema`.
 * @param args - Model spec, schema, optional system prompt, and user prompt.
 * @returns The validated object and the provider-reported token usage.
 */
export const generateStructured: GenerateFn = async <T>(args: GenerateArgs<T>) => {
  if (args.modelSpec.startsWith(CLAUDE_CLI_PREFIX)) {
    return generateStructuredViaClaudeCli(args);
  }
  const model = resolveModel(args.modelSpec);
  const result = await generateObject({
    model,
    schema: args.schema,
    ...(args.system !== undefined ? { system: args.system } : {}),
    prompt: args.prompt,
  });
  return { object: result.object as T, usage: result.usage };
};
