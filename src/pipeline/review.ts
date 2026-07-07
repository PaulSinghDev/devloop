import type { CheckResult } from "../exec/checks.js";
import { tail } from "../exec/checks.js";
import { generateStructured } from "../llm/registry.js";
import type { GenerateFn } from "../llm/types.js";
import { ReviewVerdict, type TaskSpec } from "../schemas.js";
import type { DiffSummary } from "../ship/types.js";

/**
 * Arguments to {@link runReview}. Deliberately minimal: there is NO parameter
 * through which a dev transcript, self-assessment, or the developer's claims
 * could be passed. The reviewer sees only the objective evidence — spec, rubric,
 * the unified diff, deterministic check results, and the git-computed file list.
 */
export interface RunReviewArgs {
  /** The task specification. */
  spec: TaskSpec;
  /** The review rubric produced by triage. */
  rubric: string;
  /** The computed diff (the sole source of both the diff text and file list). */
  diff: DiffSummary;
  /** Results of the deterministic checks (name / exit code / output). */
  checks: readonly CheckResult[];
  /** The `provider:modelId` string for the review model. */
  modelSpec: string;
  /** Hard ceiling on diff size; over this, review refuses rather than truncates. */
  maxDiffChars: number;
  /** Injectable generation seam; defaults to the live implementation. */
  generate?: GenerateFn;
}

const REVIEW_SYSTEM = [
  "You are an INDEPENDENT code reviewer for an autonomous development loop.",
  "Raise an issue for every rubric criterion that the evidence does not clearly",
  "satisfy, and for any defect visible in the diff. Assign each issue a severity",
  "(blocker / major / minor) and state the required change. Do not decide an",
  "overall pass/fail — only report the summary and issues.",
].join("\n");

/**
 * Role framing placed FIRST in the prompt: it establishes the reviewer's
 * independence before any evidence is shown.
 */
const REVIEW_ROLE_FRAMING = [
  "You are an INDEPENDENT reviewer. You have NOT seen the developer's process or",
  "claims, and you must not assume any. Judge ONLY the evidence below: the task",
  "spec, the review rubric, the unified diff, the deterministic check results, and",
  "the changed-file list as computed from git.",
].join("\n");

/** Render the deterministic check results into a compact, bounded block. */
function formatChecks(checks: readonly CheckResult[]): string {
  if (checks.length === 0) return "(no checks were run)";
  return checks
    .map((check) => {
      const status = check.exitCode === 0 ? "PASS" : "FAIL";
      return [
        `- ${check.name}: exit=${check.exitCode ?? "null"} (${status})`,
        `  output (tail):`,
        tail(check.output),
      ].join("\n");
    })
    .join("\n\n");
}

/**
 * Run the independent review with a single, fresh-context structured call.
 *
 * The prompt is assembled in a fixed evidence order: (1) role framing, (2) the
 * TaskSpec, (3) the review rubric, (4) the unified diff, (5) the deterministic
 * check results, (6) the git-computed changed-file list.
 *
 * @param args - Spec, rubric, diff, checks, model spec, and diff-size ceiling.
 * @returns The validated {@link ReviewVerdict}. Pass/fail is NOT decided here —
 *   callers use `isPassingVerdict`.
 * @throws If `diff.diffText` exceeds `maxDiffChars` (the reviewer must never
 *   silently truncate; the loop gates oversized diffs via guardrails instead).
 */
export async function runReview(args: RunReviewArgs): Promise<ReviewVerdict> {
  if (args.diff.diffText.length > args.maxDiffChars) {
    throw new Error(
      `Refusing to review: diff is ${args.diff.diffText.length} chars, over the ${args.maxDiffChars}-char ceiling. ` +
        "The reviewer must not truncate evidence; gate this oversized diff instead.",
    );
  }

  const generate = args.generate ?? generateStructured;

  const prompt = [
    "== ROLE ==",
    REVIEW_ROLE_FRAMING,
    "",
    "== TASK SPEC ==",
    JSON.stringify(args.spec, null, 2),
    "",
    "== REVIEW RUBRIC ==",
    args.rubric,
    "",
    "== UNIFIED DIFF ==",
    args.diff.diffText,
    "",
    "== DETERMINISTIC CHECK RESULTS ==",
    formatChecks(args.checks),
    "",
    "== CHANGED FILES (computed from git) ==",
    args.diff.changedFiles.length > 0 ? args.diff.changedFiles.join("\n") : "(none)",
  ].join("\n");

  const { object } = await generate({
    modelSpec: args.modelSpec,
    schema: ReviewVerdict,
    system: REVIEW_SYSTEM,
    prompt,
  });
  return object;
}
