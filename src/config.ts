import { readFileSync } from "node:fs";
import path from "node:path";
import stripJsonComments from "strip-json-comments";
import { z } from "zod";

/**
 * A named deterministic check run after each dev iteration (e.g. typecheck,
 * lint, test). `cmd` is executed as a documented shell command by later phases.
 */
export const CheckConfig = z.object({
  name: z.string(),
  cmd: z.string(),
});
export type CheckConfig = z.infer<typeof CheckConfig>;

/**
 * Model identifiers. `intake`/`triage`/`review` are provider-agnostic
 * `provider:model` strings used for the judgment calls; `devDefault`/
 * `devEscalation` are raw Claude Code model ids for the dev executor.
 *
 * Judgment slots default to `claude-cli:*`, which runs the call through the local
 * Claude Code login (subscription auth, no API key) and prices it in dollars.
 * Point a slot at `anthropic:`/`openai:`/`google:` to route it through the AI SDK
 * instead (needs that provider's env key) — a one-line swap.
 */
export const ModelsConfig = z.object({
  intake: z.string().default("claude-cli:claude-sonnet-4-6"),
  triage: z.string().default("claude-cli:claude-opus-4-8"),
  review: z.string().default("claude-cli:claude-opus-4-8"),
  devDefault: z.string().default("claude-sonnet-4-6"),
  devEscalation: z.string().default("claude-opus-4-8"),
});
export type ModelsConfig = z.infer<typeof ModelsConfig>;

/**
 * Safety rails. Matching a protected path, exceeding a diff budget, or changing
 * dependencies forces a human gate instead of an autonomous ship.
 */
export const GuardrailsConfig = z.object({
  protectedPaths: z
    .array(z.string())
    .default(["**/auth/**", "**/migrations/**", ".github/**", "**/*.tf", "**/Dockerfile"]),
  maxDiffLines: z.number().default(500),
  maxDiffChars: z.number().default(60000),
  dependencyChangesRequireGate: z.boolean().default(true),
});
export type GuardrailsConfig = z.infer<typeof GuardrailsConfig>;

/** Loop-level limits governing iteration count, wall-clock, and spend. */
export const LoopConfig = z.object({
  maxIterations: z.number().default(3),
  devTimeoutMinutes: z.number().default(30),
  budgetUsd: z.number().default(10),
});
export type LoopConfig = z.infer<typeof LoopConfig>;

/** Settings passed to the headless Claude Code dev executor. */
export const ClaudeConfig = z.object({
  allowedTools: z
    .array(z.string())
    .default(["Read", "Glob", "Grep", "Edit", "Write", "Bash"]),
  permissionMode: z.string().default("acceptEdits"),
  maxBudgetUsd: z.number().default(5),
});
export type ClaudeConfig = z.infer<typeof ClaudeConfig>;

/**
 * The full devloop configuration. Every field carries a default so a
 * `{}` (or partial) config validates to a complete, usable object.
 */
export const Config = z.object({
  baseBranch: z.string().default("main"),
  branchPrefix: z.string().default("agent/"),
  models: ModelsConfig.prefault({}),
  checks: z
    .array(CheckConfig)
    .default([
      { name: "typecheck", cmd: "npm run typecheck" },
      { name: "lint", cmd: "npm run lint" },
      { name: "test", cmd: "npm test" },
    ]),
  guardrails: GuardrailsConfig.prefault({}),
  loop: LoopConfig.prefault({}),
  claude: ClaudeConfig.prefault({}),
});
export type Config = z.infer<typeof Config>;

/** The default config filename looked up in the target repo. */
export const CONFIG_FILENAME = "devloop.config.json";

/**
 * The commented default config that `devloop init` writes. It is intentionally
 * JSONC (comments) and must round-trip through {@link loadConfig}'s parsing
 * path. Model ids are current; guardrails force a human gate on risky changes.
 */
export const DEFAULT_CONFIG_JSONC = `{
  // Git branch the loop targets and the prefix for generated work branches.
  "baseBranch": "main",
  "branchPrefix": "agent/",

  // Models for the four LLM judgment slots plus the dev executor.
  // intake/triage/review are provider-agnostic "provider:model" strings:
  //   - "claude-cli:*" runs the call through your local Claude Code login
  //     (subscription auth, NO API key) and prices it in real dollars.
  //   - "anthropic:*" / "openai:*" / "google:*" route through the AI SDK and
  //     need that provider's API key in your environment.
  // Swapping between them is a one-line change per slot.
  // devDefault/devEscalation are raw Claude Code model ids for the executor.
  "models": {
    "intake": "claude-cli:claude-sonnet-4-6",
    "triage": "claude-cli:claude-opus-4-8",
    "review": "claude-cli:claude-opus-4-8",
    "devDefault": "claude-sonnet-4-6",
    "devEscalation": "claude-opus-4-8"
  },

  // Deterministic checks run after each dev iteration, in order.
  "checks": [
    { "name": "typecheck", "cmd": "npm run typecheck" },
    { "name": "lint", "cmd": "npm run lint" },
    { "name": "test", "cmd": "npm test" }
  ],

  // Safety rails. Touching a protected path, blowing a diff budget, or changing
  // dependencies forces a human gate instead of an autonomous ship.
  "guardrails": {
    "protectedPaths": ["**/auth/**", "**/migrations/**", ".github/**", "**/*.tf", "**/Dockerfile"],
    "maxDiffLines": 500,
    "maxDiffChars": 60000,
    "dependencyChangesRequireGate": true
  },

  // Loop limits: iteration cap, per-dev-run wall clock, and total budget.
  "loop": {
    "maxIterations": 3,
    "devTimeoutMinutes": 30,
    "budgetUsd": 10
  },

  // Headless Claude Code executor settings. maxBudgetUsd caps spend per dev run
  // (the installed CLI has no --max-turns; --max-budget-usd is the equivalent).
  "claude": {
    "allowedTools": ["Read", "Glob", "Grep", "Edit", "Write", "Bash"],
    "permissionMode": "acceptEdits",
    "maxBudgetUsd": 5
  }
}
`;

/**
 * Parse JSONC config text (strip comments, then JSON.parse, then validate).
 * Shared by {@link loadConfig} and used to guarantee {@link DEFAULT_CONFIG_JSONC}
 * round-trips.
 *
 * @param text - Raw JSONC config text.
 * @param source - Human-readable source label used in error messages.
 * @returns The validated, defaults-applied config.
 */
export function parseConfig(text: string, source = "config"): Config {
  let json: unknown;
  try {
    json = JSON.parse(stripJsonComments(text, { trailingCommas: true }));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`Failed to parse ${source} as JSON: ${message}`);
  }

  const result = Config.safeParse(json);
  if (!result.success) {
    const fields = result.error.issues
      .map((issue) => {
        const field = issue.path.length > 0 ? issue.path.join(".") : "(root)";
        return `${field}: ${issue.message}`;
      })
      .join("; ");
    throw new Error(`Invalid ${source}: ${fields}`);
  }
  return result.data;
}

/**
 * Load and validate the devloop config from disk.
 *
 * @param configPath - Path to the config file. Defaults to
 *   `devloop.config.json` in the cwd.
 * @returns The validated config with defaults applied.
 * @throws If the file is missing (with a hint to run `devloop init`) or invalid.
 */
export function loadConfig(configPath?: string): Config {
  const resolved = configPath ?? path.join(process.cwd(), CONFIG_FILENAME);

  let text: string;
  try {
    text = readFileSync(resolved, "utf8");
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ENOENT" || code === "EISDIR") {
      throw new Error(
        `No devloop config found at ${resolved}. Run \`devloop init\` to create one.`,
      );
    }
    throw error;
  }

  return parseConfig(text, resolved);
}
