import type { CheckResult } from "../exec/checks.js";
import { tail } from "../exec/checks.js";
import type { ReviewVerdict } from "../schemas.js";

/**
 * Deterministic feedback composition for the iteration loop. Every function here
 * is a pure string transform: given the SAME structured input it produces the
 * SAME prompt, with zero LLM involvement. The loop feeds these prompts back to
 * the dev agent so that "what to fix next" is decided by code, never by a model.
 *
 * A shared instruction is appended to each prompt: the dev agent must NOT commit
 * (the loop owns commits, for auditability) and must re-run the relevant checks
 * locally before finishing.
 */

/** Instruction shared by every feedback prompt. */
const DO_NOT_COMMIT =
  "Do NOT create any git commits — the loop commits on your behalf after each run. " +
  "When you are done, finish with a short summary of exactly what you changed.";

/**
 * Compose the dev-agent prompt for a FAILED REVIEW iteration. Lists every issue
 * the independent reviewer raised (severity, file, description, required change)
 * and instructs the dev agent to fix all blocker/major issues and re-run the
 * relevant tests.
 *
 * @param verdict - The failing review verdict.
 * @returns A deterministic feedback prompt.
 */
export function composeReviewFeedback(verdict: ReviewVerdict): string {
  const lines: string[] = [];
  lines.push(
    "The independent reviewer did NOT approve the previous iteration. You must",
    "address the issues below and try again.",
    "",
    `Reviewer summary: ${verdict.summary}`,
    "",
    "Issues raised:",
  );

  if (verdict.issues.length === 0) {
    lines.push("  (no individual issues were listed — see the summary above)");
  } else {
    verdict.issues.forEach((issue, index) => {
      const where = issue.file ? ` [${issue.file}]` : "";
      lines.push(
        `${index + 1}. (${issue.severity})${where} ${issue.description}`,
        `   Required change: ${issue.requiredChange}`,
      );
    });
  }

  lines.push(
    "",
    "Fix EVERY blocker and major issue (minor issues are optional but welcome).",
    "Re-run the tests and checks relevant to your changes locally to confirm they pass.",
    DO_NOT_COMMIT,
  );

  return lines.join("\n");
}

/**
 * Compose the dev-agent prompt for a FAILED CHECKS iteration. Lists each failing
 * check with its exit code and output tail and instructs the dev agent to make
 * the checks pass and run them locally.
 *
 * @param failedChecks - The checks that did not exit 0 (in order).
 * @returns A deterministic feedback prompt.
 */
export function composeChecksFeedback(failedChecks: readonly CheckResult[]): string {
  const lines: string[] = [];
  lines.push(
    "The deterministic checks FAILED on the previous iteration. The independent",
    "review was skipped — failing code is not reviewed. Make every check below",
    "pass before finishing.",
    "",
  );

  if (failedChecks.length === 0) {
    lines.push("(no failing checks were captured)");
  } else {
    failedChecks.forEach((check) => {
      lines.push(
        `### ${check.name} (exit ${check.exitCode ?? "null"})`,
        `command: ${check.cmd}`,
        "output (tail):",
        tail(check.output),
        "",
      );
    });
  }

  lines.push(
    "Make these checks pass and run each of them locally to confirm.",
    DO_NOT_COMMIT,
  );

  return lines.join("\n");
}

/**
 * Compose the dev-agent prompt after a dev run that did NOT complete cleanly
 * (subprocess error, timeout, or a claimed-success run that produced no changes).
 *
 * @param reason - The failure reason to relay to the dev agent.
 * @returns A deterministic feedback prompt.
 */
export function composeDevFailureFeedback(reason: string): string {
  return [
    "Your previous run did not complete successfully.",
    "",
    `Reason: ${reason}`,
    "",
    "Continue from where you left off and complete the task in full.",
    DO_NOT_COMMIT,
  ].join("\n");
}
