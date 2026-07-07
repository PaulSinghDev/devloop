import picomatch from "picomatch";
import type { Config } from "../config.js";
import type { TriagePlan } from "../schemas.js";
import type { DiffSummary } from "../ship/types.js";

/**
 * IMPORTANT — DIRECTION OF TRAVEL: guardrails and operator flags can only ever
 * TIGHTEN autonomy, never loosen it. Triage may propose `auto`, but any guardrail
 * hit, the `--gate` flag, or (in later phases) a per-iteration guardrail trip
 * forces `human_gate`, and such gating is sticky. Nothing in this module can turn
 * a `human_gate` back into `auto`.
 */

/** Dependency manifests / lockfiles, matched by basename at any directory depth. */
const DEPENDENCY_MANIFESTS = new Set<string>([
  "package.json",
  "package-lock.json",
  "npm-shrinkwrap.json",
  "yarn.lock",
  "pnpm-lock.yaml",
  "bun.lockb",
  "requirements.txt",
  "Pipfile",
  "Pipfile.lock",
  "pyproject.toml",
  "poetry.lock",
  "go.mod",
  "go.sum",
  "Cargo.toml",
  "Cargo.lock",
  "Gemfile",
  "Gemfile.lock",
]);

/** The outcome of evaluating the guardrails against a diff. */
export interface GuardrailEvaluation {
  /** True iff at least one guardrail tripped and a human gate is required. */
  gate: boolean;
  /** Human-readable reason(s), each naming the offending file or limit. */
  reasons: string[];
}

/** Extract the final path segment (basename) of a POSIX-style changed-file path. */
function basename(file: string): string {
  const segments = file.split("/");
  return segments[segments.length - 1] ?? file;
}

/**
 * Evaluate the guardrails against a computed diff. Pure code, zero LLM.
 *
 * A gate is required when any of the following holds:
 * - a changed file matches any configured protected-path glob (matched with
 *   `{ dot: true }` so patterns like `.github/**` match dotfiles/dirs);
 * - the total changed-line count exceeds `maxDiffLines`;
 * - the unified diff text length exceeds `maxDiffChars`;
 * - dependency gating is enabled and a changed file is a dependency
 *   manifest/lockfile (matched by basename at any depth).
 *
 * @param diff - The computed diff summary.
 * @param guardrails - The configured guardrail limits.
 * @returns Whether to gate, plus a reason for every trigger.
 */
export function evaluateGuardrails(
  diff: DiffSummary,
  guardrails: Config["guardrails"],
): GuardrailEvaluation {
  const reasons: string[] = [];

  const isProtected = picomatch(guardrails.protectedPaths, { dot: true });
  for (const file of diff.changedFiles) {
    if (isProtected(file)) {
      reasons.push(`Protected path changed: ${file}`);
    }
  }

  if (diff.totalLines > guardrails.maxDiffLines) {
    reasons.push(
      `Diff exceeds line budget: ${diff.totalLines} changed lines > limit ${guardrails.maxDiffLines}`,
    );
  }

  if (diff.diffText.length > guardrails.maxDiffChars) {
    reasons.push(
      `Diff exceeds character budget: ${diff.diffText.length} chars > limit ${guardrails.maxDiffChars}`,
    );
  }

  if (guardrails.dependencyChangesRequireGate) {
    for (const file of diff.changedFiles) {
      if (DEPENDENCY_MANIFESTS.has(basename(file))) {
        reasons.push(`Dependency manifest changed: ${file}`);
      }
    }
  }

  return { gate: reasons.length > 0, reasons };
}

/** Inputs to {@link mergeAutonomy}. */
export interface MergeAutonomyInput {
  /** The autonomy recommended by triage. */
  triage: TriagePlan["autonomy"];
  /** The `--gate` operator flag: forces a human gate. */
  forceGate: boolean;
  /**
   * The `--auto` operator flag: a confirmation that can only ever RATIFY an
   * already-`auto` recommendation. It can never loosen a gate.
   */
  acceptAuto: boolean;
}

/**
 * Resolve the autonomy for the START of a run, applying the tighten-only rule.
 *
 * - `--gate` (`forceGate`) always yields `human_gate`.
 * - A triage recommendation of `human_gate` stands; neither `acceptAuto` nor
 *   `--auto` can override it.
 * - Only a triage recommendation of `auto` (optionally ratified by `--auto`)
 *   yields `auto`.
 *
 * Guardrail hits and later per-iteration trips are applied separately and are
 * sticky; this function only combines the flags with the triage recommendation.
 *
 * @param input - Triage recommendation plus the `--gate` / `--auto` flags.
 * @returns The resolved starting autonomy.
 */
export function mergeAutonomy(input: MergeAutonomyInput): TriagePlan["autonomy"] {
  if (input.forceGate) return "human_gate";
  if (input.triage === "human_gate") return "human_gate";
  // Triage said `auto`; `acceptAuto` can only ratify it, never change it.
  return "auto";
}
