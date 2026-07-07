import { anthropic } from "@ai-sdk/anthropic";
import { google } from "@ai-sdk/google";
import { openai } from "@ai-sdk/openai";
import { generateObject, type LanguageModel } from "ai";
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
 * @throws With an actionable message listing supported prefixes when `spec` is
 *   malformed (no colon, empty provider, or empty model id) or names an unknown
 *   provider.
 */
export function resolveModel(spec: string): LanguageModel {
  const separator = spec.indexOf(":");
  if (separator <= 0 || separator === spec.length - 1) {
    throw new Error(
      `Malformed model spec "${spec}". Expected "provider:modelId" where provider is one of: ${supportedList()}`,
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
        `Unknown model provider "${provider}" in "${spec}". Supported prefixes: ${supportedList()}`,
      );
  }
}

/**
 * The default {@link GenerateFn}: resolve the model, call the AI SDK's
 * `generateObject` with the given zod schema, and return the validated object
 * plus token usage. Every pipeline module accepts this as its default `generate`
 * dependency so tests can substitute a mock and never touch the network.
 *
 * @typeParam T - The type described by `schema`.
 * @param args - Model spec, schema, optional system prompt, and user prompt.
 * @returns The validated object and the provider-reported token usage.
 */
export const generateStructured: GenerateFn = async <T>(args: GenerateArgs<T>) => {
  const model = resolveModel(args.modelSpec);
  const result = await generateObject({
    model,
    schema: args.schema,
    ...(args.system !== undefined ? { system: args.system } : {}),
    prompt: args.prompt,
  });
  return { object: result.object as T, usage: result.usage };
};
