import type { LanguageModelUsage } from "ai";
import { z } from "zod";
import { tail } from "../exec/checks.js";
import { defaultExec } from "../exec/default-exec.js";
import type { ExecFn, ExecResult } from "../exec/types.js";
import type { GenerateTextArgs, GenerateTextResult } from "./generate-text.js";
import type { GenerateArgs, GenerateResult } from "./types.js";

/**
 * The `claude-cli:` judgment provider. Instead of routing a judgment call
 * (intake / triage / review / commit-message) through the AI SDK — which needs a
 * provider API key in the environment — this runs `claude -p` through the local
 * Claude Code CLI, reusing whatever login the dev executor already uses
 * (subscription auth, no key). A bonus is that the CLI reports `total_cost_usd`,
 * so judgment calls become priced dollars in the run totals.
 *
 * Everything CLI-specific (flags, JSON envelope, structured-output extraction)
 * is confined to this module so the {@link GenerateFn} seam stays provider
 * agnostic and swapping to `anthropic:`/`openai:`/`google:` stays a one-line
 * config change.
 */

/** The `claude-cli:` model-spec prefix (including the colon). */
export const CLAUDE_CLI_PREFIX = "claude-cli:";

/** Default wall-clock timeout for a judgment CLI call (5 minutes). */
const DEFAULT_TIMEOUT_MS = 5 * 60_000;

/** How much of stderr to include when falling back to a stderr tail on failure. */
const STDERR_TAIL_KB = 8;

/** Injectable knobs for the CLI judgment calls (exec/binary/timeout for tests). */
export interface ClaudeCliOptions {
  /** Injectable executor; defaults to execa-backed {@link defaultExec}. */
  exec?: ExecFn;
  /** Override the binary name (default `"claude"`). */
  binary?: string;
  /** Wall-clock timeout in ms before the child is killed. Defaults to 5 minutes. */
  timeoutMs?: number;
}

/**
 * Lenient view over the fields we read from a `claude --output-format json`
 * envelope. Unknown extra fields are tolerated (kept via `.loose()`) so a future
 * CLI version adding keys never breaks parsing; only the fields we use are typed.
 */
const ClaudeCliResult = z
  .object({
    subtype: z.string().optional(),
    is_error: z.boolean().optional(),
    result: z.string().optional(),
    session_id: z.string().optional(),
    total_cost_usd: z.number().optional(),
    structured_output: z.unknown().optional(),
    usage: z
      .object({
        input_tokens: z.number().optional(),
        output_tokens: z.number().optional(),
        cache_read_input_tokens: z.number().optional(),
        cache_creation_input_tokens: z.number().optional(),
      })
      .loose()
      .optional(),
  })
  .loose();
type ClaudeCliResult = z.infer<typeof ClaudeCliResult>;

/** Strip the `claude-cli:` prefix from a model spec to get the raw `--model` id. */
function stripPrefix(modelSpec: string): string {
  return modelSpec.startsWith(CLAUDE_CLI_PREFIX)
    ? modelSpec.slice(CLAUDE_CLI_PREFIX.length)
    : modelSpec;
}

/** Compose system + user prompt into the single `-p` prompt (system first). */
function composePrompt(system: string | undefined, prompt: string): string {
  return system !== undefined && system !== "" ? `${system}\n\n${prompt}` : prompt;
}

/** A short, consistent label naming the model for every error message. */
function label(model: string): string {
  return `claude-cli judgment call (model "${model}")`;
}

/**
 * Build the headless judgment argv EXACTLY as probed against the installed CLI.
 * Every dynamic value (prompt, stringified schema) is a SINGLE argv element, so
 * nothing is ever shell-interpreted.
 */
function buildArgs(input: { prompt: string; model: string; schemaJson?: string }): string[] {
  const args = ["-p", input.prompt, "--model", input.model, "--output-format", "json"];
  if (input.schemaJson !== undefined) {
    // The JSON Schema is passed as ONE argv element; the CLI enforces it via a
    // tool-use round trip and returns the validated object in `structured_output`.
    args.push("--json-schema", input.schemaJson);
  }
  // Judgment calls are pure generation and must not absorb the target repo's
  // context (reviewer independence): `--setting-sources ""` loads no user/project
  // settings and `--tools ""` disables all tools. Each empty string is its own
  // argv element.
  args.push("--setting-sources", "", "--tools", "");
  // NEVER pass `--bare` here: `--bare` skips the keychain read that subscription
  // auth depends on, which breaks login ("Not logged in · Please run /login").
  // Its absence is what keeps the subscription-auth path working.
  return args;
}

/** Map the CLI's snake_case usage onto the AI SDK's {@link LanguageModelUsage}. */
function mapUsage(usage: ClaudeCliResult["usage"]): LanguageModelUsage {
  const inputTokens = usage?.input_tokens;
  const outputTokens = usage?.output_tokens;
  const totalTokens =
    inputTokens !== undefined && outputTokens !== undefined
      ? inputTokens + outputTokens
      : undefined;
  return {
    inputTokens,
    outputTokens,
    totalTokens,
    inputTokenDetails: {
      noCacheTokens: undefined,
      cacheReadTokens: usage?.cache_read_input_tokens,
      cacheWriteTokens: usage?.cache_creation_input_tokens,
    },
    outputTokenDetails: {
      textTokens: undefined,
      reasoningTokens: undefined,
    },
  };
}

/** Derive a failure reason from a parseable error envelope (subtype/result). */
function structuredFailureReason(data: ClaudeCliResult): string {
  const parts: string[] = [];
  if (data.subtype !== undefined && data.subtype !== "success") {
    parts.push(`subtype=${data.subtype}`);
  }
  if (data.result !== undefined && data.result !== "") {
    parts.push(data.result);
  }
  return parts.length > 0 ? parts.join(" — ") : "reported an error (is_error=true) with no further detail";
}

/** Format zod issues into a compact, field-naming string for error messages. */
function formatIssues(error: z.ZodError): string {
  return error.issues
    .map((issue) => `${issue.path.length > 0 ? issue.path.join(".") : "(root)"}: ${issue.message}`)
    .join("; ");
}

/**
 * Spawn `claude` with the given argv and return the validated success envelope.
 * Throws a loud, descriptive error for every non-success path: timeout, non-zero
 * exit (structured reason when parseable, else a stderr tail), `is_error: true`,
 * and unparseable stdout. Success requires exit 0 AND `is_error === false`.
 */
async function spawn(
  argv: string[],
  model: string,
  options: ClaudeCliOptions,
): Promise<ClaudeCliResult> {
  const exec = options.exec ?? defaultExec;
  const binary = options.binary ?? "claude";
  const timeout = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  // reject:false so a failed run surfaces as data; the timeout KILLS the child.
  const result: ExecResult = await exec(binary, argv, { timeout, reject: false });

  if (result.timedOut) {
    throw new Error(
      `${label(model)} timed out after ${timeout}ms and was killed before producing a result.`,
    );
  }

  const stdout = result.stdout ?? "";
  let parsed: unknown;
  let parseOk = false;
  try {
    parsed = JSON.parse(stdout);
    parseOk = true;
  } catch {
    parseOk = false;
  }

  const exitCode = result.exitCode;

  if (parseOk) {
    const validated = ClaudeCliResult.safeParse(parsed);
    if (validated.success) {
      const data = validated.data;
      if (exitCode === 0 && data.is_error === false) {
        return data;
      }
      // Exit 0 with is_error true, or a non-zero exit whose JSON we could still
      // read: derive the reason from the structured output, never the exit code.
      throw new Error(`${label(model)} failed: ${structuredFailureReason(data)}`);
    }
  }

  if (exitCode === 0) {
    throw new Error(
      `${label(model)} exited 0 but its --output-format json stdout could not be parsed as JSON. First 500 chars: ${stdout.slice(0, 500)}`,
    );
  }

  const stderrTail = tail(result.stderr ?? stdout, STDERR_TAIL_KB).trim();
  const exitLabel = exitCode === undefined ? "was terminated by a signal" : `exited ${exitCode}`;
  const detail = stderrTail.length > 0 ? ` stderr tail: ${stderrTail}` : " No output was captured.";
  throw new Error(`${label(model)} ${exitLabel}.${detail}`);
}

/**
 * {@link GenerateFn}-compatible structured judgment call through `claude -p`.
 * Composes system+prompt into the single `-p` prompt, derives the `--json-schema`
 * value from the zod schema via `z.toJSONSchema`, runs the CLI, then RE-VALIDATES
 * the returned `structured_output` against the same zod schema (defense in depth)
 * before returning the object, mapped usage, and real `total_cost_usd`.
 *
 * @param args - Model spec (with the `claude-cli:` prefix), schema, optional
 *   system prompt, and user prompt.
 * @param options - Injectable exec/binary/timeout (for tests; defaults are live).
 * @returns The validated object, mapped token usage, and dollar cost.
 * @throws A loud, model-naming error for any process failure, a missing
 *   `structured_output`, or a schema re-validation mismatch.
 */
export async function generateStructuredViaClaudeCli<T>(
  args: GenerateArgs<T>,
  options: ClaudeCliOptions = {},
): Promise<GenerateResult<T>> {
  const model = stripPrefix(args.modelSpec);
  const prompt = composePrompt(args.system, args.prompt);
  const schemaJson = JSON.stringify(z.toJSONSchema(args.schema));
  const data = await spawn(buildArgs({ prompt, model, schemaJson }), model, options);

  if (data.structured_output === undefined) {
    throw new Error(
      `${label(model)} succeeded but returned no structured_output field to validate. Raw result: ${data.result ?? "(none)"}`,
    );
  }

  const revalidated = args.schema.safeParse(data.structured_output);
  if (!revalidated.success) {
    throw new Error(
      `${label(model)} returned a structured_output that does not satisfy the request schema for "${args.modelSpec}": ${formatIssues(revalidated.error)}`,
    );
  }

  return {
    object: revalidated.data,
    usage: mapUsage(data.usage),
    costUsd: data.total_cost_usd,
  };
}

/**
 * Free-text judgment call through `claude -p` (same spawning WITHOUT
 * `--json-schema`). Used for the commit-message slot. Returns the CLI's `result`
 * string plus mapped usage and real `total_cost_usd`.
 *
 * @param args - Model spec (with the `claude-cli:` prefix), optional system
 *   prompt, and user prompt.
 * @param options - Injectable exec/binary/timeout (for tests; defaults are live).
 * @returns The generated text, mapped token usage, and dollar cost.
 * @throws A loud, model-naming error for any process failure or a missing result.
 */
export async function generateTextViaClaudeCli(
  args: GenerateTextArgs,
  options: ClaudeCliOptions = {},
): Promise<GenerateTextResult> {
  const model = stripPrefix(args.modelSpec);
  const prompt = composePrompt(args.system, args.prompt);
  const data = await spawn(buildArgs({ prompt, model }), model, options);

  if (data.result === undefined) {
    throw new Error(`${label(model)} succeeded but returned no result text.`);
  }

  return {
    text: data.result,
    usage: mapUsage(data.usage),
    costUsd: data.total_cost_usd,
  };
}
