import type { Config } from "../config.js";
import type { CheckDefinition, CheckResult, ChecksReport } from "../exec/checks.js";
import { tail } from "../exec/checks.js";
import type { DevAgent, DevRunInput } from "../exec/dev-agent.js";
import { isPassingVerdict, type ReviewVerdict, type TaskSpec, type TriagePlan } from "../schemas.js";
import type { DiffSummary } from "../ship/types.js";
import {
  composeChecksFeedback,
  composeDevFailureFeedback,
  composeReviewFeedback,
} from "./feedback.js";
import { evaluateGuardrails } from "./guardrails.js";

/**
 * The iteration controller — the heart of devloop. It composes the dev agent,
 * deterministic checks, guardrails, and the independent reviewer into a bounded
 * loop. Every decision about whether the loop continues is made by THIS code
 * from structured inputs; an LLM never decides continuation. All external
 * effects (dev runs, checks, git, review, run-log writes) are injected so the
 * whole controller is unit-testable with zero subprocess/LLM/git/network.
 *
 * There is no `process.exit` here: exit codes are the CLI's responsibility.
 */

/** The minimal subset of {@link ReviewFn} the loop needs from the reviewer. */
export type ReviewFn = (args: {
  spec: TaskSpec;
  rubric: string;
  diff: DiffSummary;
  checks: readonly CheckResult[];
}) => Promise<ReviewVerdict>;

/** Injectable check runner (narrower than the real `runChecks`, which also accepts options). */
export type RunChecksFn = (
  checks: readonly CheckDefinition[],
  cwd: string,
) => Promise<ChecksReport>;

/** Injectable git commit (returns `false` when there was nothing to commit). */
export type CommitAllFn = (cwd: string, message: string) => Promise<boolean>;

/** Injectable diff computation between a base ref and HEAD. */
export type ComputeDiffFn = (cwd: string, base: string) => Promise<DiffSummary>;

/** The minimal run-log surface the loop writes to. */
export interface RunLogLike {
  /** Absolute path to the run directory (referenced in the handoff). */
  readonly dir: string;
  /** Append a structured event for every state transition. */
  event(name: string, data: unknown): void;
  /** Write a per-iteration artifact under `iteration-<n>/`. */
  writeIterationFile(iteration: number, filename: string, content: unknown): void;
  /** Write the human-facing `HANDOFF.md`. */
  writeHandoff(markdown: string): void;
}

/** The injected effectful dependencies of the loop. */
export interface LoopDeps {
  devAgent: DevAgent;
  runChecks: RunChecksFn;
  review: ReviewFn;
  commitAll: CommitAllFn;
  computeDiff: ComputeDiffFn;
}

/** Arguments to {@link runLoop}. */
export interface RunLoopArgs {
  spec: TaskSpec;
  plan: TriagePlan;
  config: Config;
  cwd: string;
  baseBranch: string;
  branch: string;
  /** Resolved starting autonomy (from `mergeAutonomy` at run start). */
  initialAutonomy: "auto" | "human_gate";
  /** The dev executor model to start with (`devDefault` or a `--model` override). */
  devModel: string;
  runLog: RunLogLike;
  deps: LoopDeps;
  /**
   * Cost already accrued before the loop (e.g. intake/triage judgment calls).
   * Seeds `totalCostUsd` and counts toward the budget. Keeps the total
   * extendable without the loop knowing how upstream costs are priced.
   */
  extraCostUsd?: number;
}

/** A per-iteration record, retained for the outcome and the handoff table. */
export interface IterationRecord {
  n: number;
  devOk: boolean;
  devFailureReason?: string;
  committed: boolean;
  checksPassed?: boolean;
  reviewed: boolean;
  verdictPassed?: boolean;
  feedback?: string;
  costUsd: number;
  model: string;
}

/** The result of the whole loop. The CLI (phase 5) maps this to an exit code. */
export interface LoopOutcome {
  status: "passed" | "escalated";
  escalationReason?: string;
  iterations: IterationRecord[];
  totalCostUsd: number;
  finalVerdict?: ReviewVerdict;
  autonomy: "auto" | "human_gate";
  gateReasons: string[];
  lastContinuationToken?: string;
}

/** Render a checks report into the `checks.txt` artifact body. */
function formatChecksReport(report: ChecksReport): string {
  if (report.results.length === 0) return "(no checks were run)\n";
  return report.results
    .map((result) => {
      const status = result.exitCode === 0 ? "PASS" : "FAIL";
      return [
        `## ${result.name} [${status}] exit=${result.exitCode ?? "null"} (${result.durationMs}ms)`,
        `$ ${result.cmd}`,
        result.output,
      ].join("\n");
    })
    .join("\n\n");
}

/**
 * The deterministic signature of a set of failing checks: the failing check
 * names plus their exact output tails. Two iterations that produce an identical
 * signature are a "stuck" loop and are short-circuited.
 */
function failureSignature(failedChecks: readonly CheckResult[]): string {
  return failedChecks.map((check) => `${check.name}\n${tail(check.output)}`).join("\n----\n");
}

/** Escape a value for a single Markdown table cell. */
function cell(value: string | number | boolean | undefined): string {
  if (value === undefined) return "-";
  return String(value).replace(/\|/g, "\\|");
}

/** Build the human handoff document written on every escalation. */
function buildHandoff(args: {
  reason: string;
  spec: TaskSpec;
  plan: TriagePlan;
  iterations: readonly IterationRecord[];
  lastFeedback: string | undefined;
  branch: string;
  runDir: string;
  totalCostUsd: number;
  autonomy: "auto" | "human_gate";
  gateReasons: readonly string[];
}): string {
  const rows = args.iterations.map((it) =>
    `| ${cell(it.n)} | ${cell(it.model)} | ${cell(it.devOk)} | ${cell(it.checksPassed)} | ` +
    `${cell(it.verdictPassed)} | $${it.costUsd.toFixed(2)} |`,
  );

  const definitionOfDone = args.spec.definitionOfDone.map((d) => `- ${d}`).join("\n");
  const assumptions =
    args.plan.assumptions.length > 0
      ? args.plan.assumptions.map((a) => `- ${a}`).join("\n")
      : "- (none)";
  const riskNotes =
    args.plan.riskNotes.length > 0
      ? args.plan.riskNotes.map((r) => `- ${r}`).join("\n")
      : "- (none)";
  const gateReasons =
    args.gateReasons.length > 0
      ? args.gateReasons.map((r) => `- ${r}`).join("\n")
      : "- (none)";

  return [
    "# devloop handoff — human action required",
    "",
    `**Escalation reason:** ${args.reason}`,
    `**Branch:** \`${args.branch}\``,
    `**Autonomy:** ${args.autonomy}`,
    `**Total cost:** $${args.totalCostUsd.toFixed(2)}`,
    `**Run artifacts:** ${args.runDir}`,
    "",
    "## Task",
    `**Title:** ${args.spec.title}`,
    "",
    `**Goal:** ${args.spec.goal}`,
    "",
    "**Definition of done:**",
    definitionOfDone,
    "",
    "## Triage assumptions",
    assumptions,
    "",
    "## Risk notes",
    riskNotes,
    "",
    "## Gate reasons",
    gateReasons,
    "",
    "## Iterations",
    "| n | model | devOk | checksPassed | verdictPassed | cost |",
    "| - | ----- | ----- | ------------ | ------------- | ---- |",
    ...(rows.length > 0 ? rows : ["| (no iterations ran) | | | | | |"]),
    "",
    "## Last feedback",
    args.lastFeedback ?? "(no feedback was produced)",
    "",
    "## How to continue",
    "```sh",
    `git checkout ${args.branch}`,
    "```",
    `Inspect the run artifacts under ${args.runDir}, apply the fixes described in`,
    "the last feedback above, and either re-run devloop or finish the change by hand.",
    "",
  ].join("\n");
}

/**
 * Run the bounded iteration loop for a single task.
 *
 * Per-iteration sequence (all decisions deterministic):
 * 1. Budget check (cumulative cost > budget ⇒ escalate before another dev run).
 * 2. Dev run (brief = devBrief on iteration 1, else the composed feedback;
 *    reusing the most recent continuation token), commit its cost.
 * 3. Commit the working tree regardless of dev success (auditability).
 * 4. Dev `ok === false` ⇒ failed iteration (relay the failure reason), continue.
 * 5. Empty diff despite `ok === true` ⇒ failed iteration ("no changes"), continue.
 * 6. Guardrails ⇒ any hit makes autonomy `human_gate`, sticky. Oversized diff
 *    (over `maxDiffChars`) ⇒ escalate immediately (the reviewer cannot run).
 * 7. Checks ⇒ any failure skips review; identical repeated failure ⇒ escalate.
 * 8. Review ⇒ pass ends the loop; fail composes feedback and escalates the model
 *    exactly once (after the FIRST failed review only).
 *
 * @param args - Task, plan, config, run context, run-log, and injected deps.
 * @returns The loop outcome. No process exit; the CLI maps status to a code.
 */
export async function runLoop(args: RunLoopArgs): Promise<LoopOutcome> {
  const { spec, plan, config, cwd, baseBranch, branch, runLog, deps } = args;

  const iterations: IterationRecord[] = [];
  const gateReasons: string[] = [];
  let totalCostUsd = args.extraCostUsd ?? 0;
  let autonomy: "auto" | "human_gate" = args.initialAutonomy;
  let currentModel = args.devModel;
  let modelEscalated = false;
  let continuationToken: string | undefined;
  let lastFeedback: string | undefined;
  let previousFailureSignature: string | undefined;
  let finalVerdict: ReviewVerdict | undefined;

  const timeoutMs = config.loop.devTimeoutMinutes * 60_000;

  /** Assemble an escalated outcome, emit the event, and write the handoff. */
  const escalate = (reason: string): LoopOutcome => {
    runLog.event("escalated", { reason, totalCostUsd, autonomy });
    runLog.writeHandoff(
      buildHandoff({
        reason,
        spec,
        plan,
        iterations,
        lastFeedback,
        branch,
        runDir: runLog.dir,
        totalCostUsd,
        autonomy,
        gateReasons,
      }),
    );
    return {
      status: "escalated",
      escalationReason: reason,
      iterations,
      totalCostUsd,
      ...(finalVerdict !== undefined ? { finalVerdict } : {}),
      autonomy,
      gateReasons,
      ...(continuationToken !== undefined ? { lastContinuationToken: continuationToken } : {}),
    };
  };

  for (let n = 1; n <= config.loop.maxIterations; n++) {
    // 1. Budget check FIRST — never start another dev run over budget.
    if (totalCostUsd > config.loop.budgetUsd) {
      return escalate(
        `budget exceeded: spent $${totalCostUsd.toFixed(2)} of $${config.loop.budgetUsd} budget`,
      );
    }

    runLog.event("iteration_start", { n, model: currentModel, autonomy });

    const record: IterationRecord = {
      n,
      devOk: false,
      committed: false,
      reviewed: false,
      costUsd: 0,
      model: currentModel,
    };
    iterations.push(record);

    // 2. Dev run.
    const brief = n === 1 ? plan.devBrief : lastFeedback ?? plan.devBrief;
    const devInput: DevRunInput = {
      brief,
      cwd,
      model: currentModel,
      timeoutMs,
      ...(continuationToken !== undefined ? { continuationToken } : {}),
    };
    const devResult = await deps.devAgent.run(devInput);
    runLog.writeIterationFile(n, "dev-result.json", devResult);
    const cost = devResult.costUsd ?? 0;
    record.costUsd = cost;
    totalCostUsd += cost;
    record.devOk = devResult.ok;
    if (devResult.continuationToken !== undefined) {
      continuationToken = devResult.continuationToken;
    }
    runLog.event("dev_finished", { n, ok: devResult.ok, costUsd: cost });

    // 3. Commit regardless of outcome, for auditability.
    const committed = await deps.commitAll(cwd, `wip: iteration ${n}`);
    record.committed = committed;
    runLog.event("committed", { n, committed });

    // 4. Subprocess-level dev failure (error / timeout): relay and continue.
    if (!devResult.ok) {
      const reason = devResult.failureReason ?? "the dev run failed without a reason";
      record.devFailureReason = reason;
      const feedback = composeDevFailureFeedback(reason);
      record.feedback = feedback;
      lastFeedback = feedback;
      previousFailureSignature = undefined;
      runLog.writeIterationFile(n, "feedback.md", feedback);
      runLog.event("iteration_failed", { n, reason: "dev_failure", detail: reason });
      continue;
    }

    // 5. Diff. A claimed-success run that changed nothing is a failure, not a pass.
    const diff = await deps.computeDiff(cwd, baseBranch);
    if (diff.changedFiles.length === 0) {
      const feedback = composeDevFailureFeedback(
        "the dev run produced no changes (the diff is empty) — make the concrete code changes the task requires",
      );
      record.feedback = feedback;
      lastFeedback = feedback;
      previousFailureSignature = undefined;
      runLog.writeIterationFile(n, "feedback.md", feedback);
      runLog.event("iteration_failed", { n, reason: "no_changes" });
      continue;
    }

    // 6. Per-iteration guardrails: any hit makes autonomy human_gate, sticky.
    const evaluation = evaluateGuardrails(diff, config.guardrails);
    if (evaluation.gate) {
      autonomy = "human_gate";
      for (const reason of evaluation.reasons) {
        if (!gateReasons.includes(reason)) gateReasons.push(reason);
      }
      runLog.event("guardrails_gated", { n, reasons: evaluation.reasons });
    }
    // Oversized diff: the reviewer cannot run — escalate rather than truncate.
    if (diff.diffText.length > config.guardrails.maxDiffChars) {
      return escalate("diff exceeds review budget — human review required");
    }

    // 7. Checks. Any failure means the reviewer is NOT called.
    const checksReport = await deps.runChecks(config.checks, cwd);
    runLog.writeIterationFile(n, "checks.txt", formatChecksReport(checksReport));
    record.checksPassed = checksReport.passed;
    runLog.event("checks_finished", { n, passed: checksReport.passed });

    if (!checksReport.passed) {
      const failedChecks = checksReport.results.filter((result) => result.exitCode !== 0);
      const feedback = composeChecksFeedback(failedChecks);
      record.feedback = feedback;
      lastFeedback = feedback;
      runLog.writeIterationFile(n, "feedback.md", feedback);

      const signature = failureSignature(failedChecks);
      if (previousFailureSignature !== undefined && signature === previousFailureSignature) {
        return escalate("repeated identical failure");
      }
      previousFailureSignature = signature;
      runLog.event("iteration_failed", { n, reason: "checks_failed" });
      continue;
    }
    // Checks passed: the previous-iteration failure streak is broken.
    previousFailureSignature = undefined;

    // 8. Independent review (only reached when all checks are green).
    const verdict = await deps.review({
      spec,
      rubric: plan.reviewRubric,
      diff,
      checks: checksReport.results,
    });
    runLog.writeIterationFile(n, "verdict.json", verdict);
    record.reviewed = true;
    finalVerdict = verdict;
    const passed = isPassingVerdict(verdict);
    record.verdictPassed = passed;
    runLog.event("review_finished", { n, passed });

    if (passed) {
      runLog.event("passed", { n, totalCostUsd });
      return {
        status: "passed",
        iterations,
        totalCostUsd,
        finalVerdict: verdict,
        autonomy,
        gateReasons,
        ...(continuationToken !== undefined ? { lastContinuationToken: continuationToken } : {}),
      };
    }

    // Review failed: compose feedback and escalate the model exactly once,
    // after the FIRST failed review only (check/dev failures never escalate).
    const feedback = composeReviewFeedback(verdict);
    record.feedback = feedback;
    lastFeedback = feedback;
    runLog.writeIterationFile(n, "feedback.md", feedback);
    if (!modelEscalated) {
      currentModel = config.models.devEscalation;
      modelEscalated = true;
      runLog.event("model_escalated", { n, from: record.model, to: currentModel });
    }
    runLog.event("iteration_failed", { n, reason: "review_failed" });
  }

  // Iterations exhausted without a passing review.
  return escalate("iteration cap reached");
}
