import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { ClaudeConfig, Config } from "./config.js";
import { loadConfig as defaultLoadConfig } from "./config.js";
import { ClaudeCodeAgent } from "./exec/claude-code.js";
import { runChecks as defaultRunChecks } from "./exec/checks.js";
import type { ChecksReport } from "./exec/checks.js";
import type { DevAgent } from "./exec/dev-agent.js";
import { EXIT_ESCALATED, EXIT_HARD_ERROR, EXIT_SHIPPED } from "./exit-codes.js";
import { generateText as defaultGenerateText, type GenerateTextFn } from "./llm/generate-text.js";
import { generateStructured } from "./llm/registry.js";
import type { GenerateFn } from "./llm/types.js";
import { generateCommitMessage } from "./pipeline/commit-message.js";
import {
  confirmHumanGate as defaultConfirmHumanGate,
  type ConfirmHumanGateArgs,
} from "./pipeline/gate.js";
import { mergeAutonomy } from "./pipeline/guardrails.js";
import {
  IntakeCancelledError,
  runIntake as defaultRunIntake,
  runIntakeFromSpecFile as defaultRunIntakeFromSpecFile,
  type Prompter,
} from "./pipeline/intake.js";
import { runLoop as defaultRunLoop, type LoopDeps, type LoopOutcome, type ReviewFn, type RunLogLike } from "./pipeline/loop.js";
import { runReview as defaultRunReview } from "./pipeline/review.js";
import { runTriage as defaultRunTriage } from "./pipeline/triage.js";
import { RunLog } from "./run-log.js";
import type { TaskSpec, TriagePlan, ReviewVerdict } from "./schemas.js";
import {
  assertBinaryAvailable as defaultAssertBinaryAvailable,
  assertCleanWorkingTree as defaultAssertCleanWorkingTree,
  commitAll as defaultCommitAll,
  computeDiff as defaultComputeDiff,
  createBranch as defaultCreateBranch,
  makeBranchName as defaultMakeBranchName,
  push as defaultPush,
} from "./ship/git.js";
import { createPullRequest as defaultCreatePullRequest, PullRequestError } from "./ship/pr.js";
import type { DiffSummary, PullRequestInput } from "./ship/types.js";

/** The parsed `devloop run` options (from commander). */
export interface RunCommandOptions {
  /** The free-text task description (the required positional argument). */
  task: string;
  /** `--spec <file>`: path to a pre-written task spec file. */
  spec?: string;
  /** `--gate`: force a human gate before shipping. */
  gate?: boolean;
  /** `--auto`: ratify an autonomous ship (can only ever tighten, never loosen). */
  auto?: boolean;
  /** `--model <id>`: override the dev executor model id. */
  model?: string;
  /** `--config <path>`: path to the devloop config file. */
  config?: string;
  /** `--dry-run`: exercise the full pipeline with no API keys, binaries, or network. */
  dryRun?: boolean;
  /** The target repository root. Defaults to `process.cwd()` (overridable in tests). */
  cwd?: string;
}

/** The minimal run-log surface {@link runCommand} writes to (superset of {@link RunLogLike}). */
export interface RunLogSurface extends RunLogLike {
  writeSpec(spec: unknown): void;
  writePlan(plan: unknown): void;
  writeResult(result: unknown): void;
}

/**
 * Every effectful dependency of {@link runCommand}. Defaults resolve to the real
 * implementations (see {@link defaultDeps}); tests inject stubs/spies so the
 * orchestration runs with zero subprocess, LLM, or network access.
 */
export interface RunCommandDeps {
  loadConfig: (configPath?: string) => Config;
  assertBinaryAvailable: (name: string, hint: string) => Promise<void>;
  assertCleanWorkingTree: (cwd: string) => Promise<void>;
  runIntake: typeof defaultRunIntake;
  runIntakeFromSpecFile: typeof defaultRunIntakeFromSpecFile;
  runTriage: typeof defaultRunTriage;
  runReview: typeof defaultRunReview;
  runLoop: typeof defaultRunLoop;
  makeBranchName: (prefix: string, title: string) => string;
  createBranch: (cwd: string, branch: string, base: string) => Promise<void>;
  createRunLog: (repoRoot: string, slug: string) => RunLogSurface;
  makeDevAgent: (claude: ClaudeConfig) => DevAgent;
  runChecks: LoopDeps["runChecks"];
  commitAll: LoopDeps["commitAll"];
  computeDiff: LoopDeps["computeDiff"];
  confirmHumanGate: (args: ConfirmHumanGateArgs) => Promise<boolean>;
  push: (cwd: string, branch: string) => Promise<void>;
  createPullRequest: (cwd: string, input: PullRequestInput) => Promise<string>;
  generate: GenerateFn;
  generateText: GenerateTextFn;
  readFile: (filePath: string) => string;
  write: (text: string) => void;
  writeErr: (text: string) => void;
  /** Injectable intake prompter (interactive intake only). */
  prompter?: Prompter;
}

/** Build the default (fully-real) dependency set. */
export function defaultDeps(): RunCommandDeps {
  return {
    loadConfig: defaultLoadConfig,
    assertBinaryAvailable: (name, hint) => defaultAssertBinaryAvailable(name, hint),
    assertCleanWorkingTree: (cwd) => defaultAssertCleanWorkingTree(cwd),
    runIntake: defaultRunIntake,
    runIntakeFromSpecFile: defaultRunIntakeFromSpecFile,
    runTriage: defaultRunTriage,
    runReview: defaultRunReview,
    runLoop: defaultRunLoop,
    makeBranchName: defaultMakeBranchName,
    createBranch: (cwd, branch, base) => defaultCreateBranch(cwd, branch, base),
    createRunLog: (repoRoot, slug) => RunLog.create(repoRoot, slug),
    makeDevAgent: (claude) => new ClaudeCodeAgent(claude),
    runChecks: (checks, cwd) => defaultRunChecks(checks, cwd),
    commitAll: (cwd, message) => defaultCommitAll(cwd, message),
    computeDiff: (cwd, base) => defaultComputeDiff(cwd, base),
    confirmHumanGate: defaultConfirmHumanGate,
    push: (cwd, branch) => defaultPush(cwd, branch),
    createPullRequest: (cwd, input) => defaultCreatePullRequest(cwd, input),
    generate: generateStructured,
    generateText: defaultGenerateText,
    readFile: (filePath) => readFileSync(filePath, "utf8"),
    write: (text) => void process.stdout.write(text),
    writeErr: (text) => void process.stderr.write(text),
  };
}

const CLAUDE_HINT =
  "Install Claude Code and run `claude` once to authenticate (https://docs.claude.com/claude-code).";
const GH_HINT = "Install the GitHub CLI and run `gh auth login` (https://cli.github.com).";

/** Extract a human-readable message from an unknown thrown value. */
function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Render a bounded, human-readable diff stat for the commit-message prompt. */
function renderDiffStat(diff: DiffSummary): string {
  const files = diff.changedFiles.map((file) => `  ${file}`).join("\n");
  const header = `${diff.changedFiles.length} file(s) changed, +${diff.insertions}/-${diff.deletions}`;
  return files.length > 0 ? `${header}\n${files}` : header;
}

/** Compose the PR body: goal, DoD, review summary, minor issues, checks, run info. */
function composePrBody(args: {
  spec: TaskSpec;
  verdict: ReviewVerdict;
  config: Config;
  outcome: LoopOutcome;
  runDir: string;
  branch: string;
}): string {
  const dod = args.spec.definitionOfDone.map((item) => `- ${item}`).join("\n");
  const minor = args.verdict.issues.filter((issue) => issue.severity === "minor");
  const minorText =
    minor.length > 0
      ? minor.map((issue) => `- ${issue.file ? `${issue.file}: ` : ""}${issue.description}`).join("\n")
      : "- (none)";
  const checkNames = args.config.checks.map((check) => check.name).join(", ") || "(none configured)";
  const lastIteration = args.outcome.iterations[args.outcome.iterations.length - 1];
  const checkStatus = lastIteration?.checksPassed ? "all passed" : "see run artifacts";

  return [
    "## Goal",
    args.spec.goal,
    "",
    "## Definition of done",
    dod,
    "",
    "## Review summary",
    args.verdict.summary,
    "",
    "## Remaining minor issues",
    minorText,
    "",
    "## Checks",
    `${checkNames} — ${checkStatus}`,
    "",
    "## Run",
    `- Run id: ${path.basename(args.runDir)}`,
    `- Artifacts: ${args.runDir}`,
    `- Branch: ${args.branch}`,
    "",
    "_Opened by devloop._",
  ].join("\n");
}

/** Build the short human handoff written when the operator DECLINES a gate. */
function buildDeclineHandoff(args: {
  spec: TaskSpec;
  branch: string;
  runDir: string;
  totalCostUsd: number;
  gateReasons: readonly string[];
  verdict: ReviewVerdict;
}): string {
  const dod = args.spec.definitionOfDone.map((item) => `- ${item}`).join("\n");
  const gateReasons =
    args.gateReasons.length > 0 ? args.gateReasons.map((reason) => `- ${reason}`).join("\n") : "- (none recorded)";
  return [
    "# devloop handoff — human declined the gate",
    "",
    "The review passed but the operator declined to ship at the human gate.",
    "Nothing was pushed and no pull request was opened. The branch and run",
    "artifacts are preserved for inspection.",
    "",
    `**Branch:** \`${args.branch}\``,
    `**Total cost:** $${args.totalCostUsd.toFixed(2)}`,
    `**Run artifacts:** ${args.runDir}`,
    "",
    "## Task",
    `**Title:** ${args.spec.title}`,
    "",
    `**Goal:** ${args.spec.goal}`,
    "",
    "**Definition of done:**",
    dod,
    "",
    "## Gate reasons",
    gateReasons,
    "",
    "## Review summary",
    args.verdict.summary,
    "",
    "## How to continue",
    "```sh",
    `git checkout ${args.branch}`,
    "```",
    "Inspect the diff, then either ship it by hand or discard the branch.",
    "",
  ].join("\n");
}

/**
 * A dry-run {@link DevAgent}: writes/updates a marker file in the target repo so a
 * REAL diff exists for the rest of the (real) loop to commit and review, then
 * reports success with a fake continuation token and a small fake cost. It never
 * spawns a subprocess or touches the network.
 */
function dryRunDevAgent(): DevAgent {
  return {
    run: async (input) => {
      const marker = path.join(input.cwd, "devloop-dry-run.md");
      const body = [
        "# devloop dry run",
        "",
        "This file was written by `devloop run --dry-run` to produce a real diff",
        "without invoking the dev executor or any LLM.",
        "",
        "## Brief",
        "",
        input.brief,
        "",
        `Generated at: ${new Date().toISOString()}`,
        "",
      ].join("\n");
      writeFileSync(marker, body, "utf8");
      return {
        ok: true,
        continuationToken: "dry-run-session",
        summary: "Wrote devloop-dry-run.md (dry run).",
        costUsd: 0.01,
        raw: { dryRun: true },
      };
    },
  };
}

/** Canned green checks report for `--dry-run` (the target's real checks never run). */
function dryRunChecks(): ChecksReport {
  return {
    passed: true,
    results: [
      {
        name: "dry-run",
        cmd: "(skipped in --dry-run)",
        exitCode: 0,
        output: "(dry run) deterministic checks were skipped",
        durationMs: 0,
      },
    ],
  };
}

/** Synthesize a plausible {@link TaskSpec} from free text without any LLM call. */
function dryRunSpec(sourceText: string): TaskSpec {
  const trimmed = sourceText.trim();
  const firstLine = trimmed.split(/\r?\n/)[0] ?? trimmed;
  const title = firstLine.length > 80 ? `${firstLine.slice(0, 77)}...` : firstLine || "Dry run task";
  return {
    title,
    goal: trimmed || "Exercise the devloop pipeline in dry-run mode.",
    context: "(dry run) synthesized locally without an intake LLM call.",
    constraints: [],
    definitionOfDone: ["(dry run) the described change is present in the diff"],
    assumptions: ["(dry run) no clarifying questions were asked"],
  };
}

/** Build the `--dry-run` deps: stub every LLM/dev/checks seam, keep the rest real. */
function withDryRunDeps(deps: RunCommandDeps): RunCommandDeps {
  return {
    ...deps,
    runIntake: async (taskText) => dryRunSpec(taskText),
    runIntakeFromSpecFile: async (fileText) => dryRunSpec(fileText),
    runTriage: async (spec) => ({
      autonomy: "auto",
      devBrief: `(dry run) Implement: ${spec.goal}`,
      reviewRubric: "(dry run) the change matches the task description",
      assumptions: [],
      riskNotes: [],
    }),
    runReview: async () => ({ summary: "(dry run) approved without a review LLM call", issues: [] }),
    makeDevAgent: () => dryRunDevAgent(),
    runChecks: async () => dryRunChecks(),
    generate: async () => {
      throw new Error("dry-run: the structured LLM generator must not be called");
    },
    generateText: async () => ({ text: "chore: apply dry-run change" }),
  };
}

/** The three quantities the cost line and result.json cost fields are built from. */
interface CostBreakdown {
  /** Dev-executor spend only (the loop total minus the pre-loop judgment seed). */
  devCostUsd: number;
  /** Priced judgment spend (every `claude-cli:*` call reporting real dollars). */
  judgmentCostUsd: number;
  /** True iff any judgment call reported token usage but no dollar price (AI SDK). */
  hasUnpricedJudgment: boolean;
}

/**
 * Print the cost line. Emitted on every terminal path after the loop runs.
 *
 * When any judgment call was priced (a `claude-cli:*` slot reporting real
 * dollars), the line shows the grand total with a dev + judgment breakdown. When
 * every judgment call went through the AI SDK (token usage but no price), the
 * historical "unpriced tokens" caveat is kept instead.
 */
function printCost(write: (text: string) => void, cost: CostBreakdown): void {
  const { devCostUsd, judgmentCostUsd, hasUnpricedJudgment } = cost;
  if (judgmentCostUsd > 0) {
    const total = devCostUsd + judgmentCostUsd;
    const caveat = hasUnpricedJudgment
      ? " (some judgment-call token usage is recorded, unpriced, in events.jsonl)"
      : "";
    write(
      `Total cost: $${total.toFixed(2)} ` +
        `(dev $${devCostUsd.toFixed(2)} + judgment $${judgmentCostUsd.toFixed(2)})${caveat}\n`,
    );
    return;
  }
  const caveat = hasUnpricedJudgment
    ? " (judgment-call token usage is recorded, unpriced, in events.jsonl)"
    : "";
  write(`Total dev cost: $${devCostUsd.toFixed(2)}${caveat}\n`);
}

/**
 * The deterministic `devloop run` orchestration: preconditions → intake → triage
 * → branch → run log → bounded loop → outcome (escalate / human gate / ship).
 * Every side effect is injected via {@link RunCommandDeps}, so this whole flow is
 * unit-testable with no subprocess, LLM, or network. It never calls
 * `process.exit`; it returns the exit code for the CLI to apply.
 *
 * @param options - The parsed CLI options.
 * @param deps - Injected effects (defaults to the real implementations).
 * @returns The process exit code (see `src/exit-codes.ts`).
 */
export async function runCommand(
  options: RunCommandOptions,
  deps: RunCommandDeps = defaultDeps(),
): Promise<{ exitCode: number }> {
  const cwd = options.cwd ?? process.cwd();
  const dryRun = options.dryRun === true;
  const { write, writeErr } = deps;
  // Stub the LLM/dev/checks seams in dry-run; ship spies (push/PR) stay REAL so a
  // test can assert they are never called — the dry-run ship path prints instead.
  const d = dryRun ? withDryRunDeps(deps) : deps;

  // 1. Preconditions.
  let config: Config;
  try {
    config = d.loadConfig(options.config);
  } catch (error) {
    writeErr(`${messageOf(error)}\n`);
    return { exitCode: EXIT_HARD_ERROR };
  }

  try {
    if (!dryRun) {
      await d.assertBinaryAvailable("claude", CLAUDE_HINT);
      await d.assertBinaryAvailable("gh", GH_HINT);
    }
    await d.assertCleanWorkingTree(cwd);
  } catch (error) {
    writeErr(`${messageOf(error)}\n`);
    return { exitCode: EXIT_HARD_ERROR };
  }

  // Usage tap: judgment-call token usage is logged and, when the provider prices
  // the call (the `claude-cli:*` path reports `total_cost_usd`), its dollar cost
  // is accumulated. Calls made before the run log exists (intake/triage) are
  // buffered and flushed on create. `judgmentCostUsd` accrues ALL priced judgment
  // spend (intake + triage + review + commit-message); `extraCostUsd` is snapshot
  // just before the loop so intake+triage feed the loop budget, and the remainder
  // (review + commit) lands in the final printed/recorded total.
  const usageBuffer: Array<{ step: string; modelSpec: string; usage: unknown }> = [];
  let runLog: RunLogSurface | undefined;
  let judgmentCostUsd = 0;
  let hasUnpricedJudgment = false;
  const logUsage = (step: string, modelSpec: string, usage: unknown): void => {
    const payload = { step, modelSpec, usage };
    if (runLog) runLog.event("judgment_usage", payload);
    else usageBuffer.push(payload);
  };
  const recordCost = (costUsd: number | undefined, hadUsage: boolean): void => {
    if (typeof costUsd === "number") judgmentCostUsd += costUsd;
    else if (hadUsage) hasUnpricedJudgment = true;
  };
  const tappedGenerate: GenerateFn = async (args) => {
    const result = await d.generate(args);
    logUsage("generate", args.modelSpec, result.usage);
    recordCost(result.costUsd, result.usage !== undefined);
    return result;
  };
  const tappedGenerateText: GenerateTextFn = async (args) => {
    const result = await d.generateText(args);
    logUsage("generateText", args.modelSpec, result.usage);
    recordCost(result.costUsd, result.usage !== undefined);
    return result;
  };

  // 2. Intake.
  let spec: TaskSpec;
  try {
    if (options.spec !== undefined) {
      const fileText = d.readFile(options.spec);
      spec = await d.runIntakeFromSpecFile(fileText, {
        modelSpec: config.models.intake,
        generate: tappedGenerate,
      });
    } else {
      spec = await d.runIntake(options.task, {
        modelSpec: config.models.intake,
        generate: tappedGenerate,
        ...(d.prompter ? { prompter: d.prompter } : {}),
      });
    }
  } catch (error) {
    if (error instanceof IntakeCancelledError) {
      write("Intake cancelled — nothing was changed.\n");
      return { exitCode: EXIT_HARD_ERROR };
    }
    writeErr(`Intake failed: ${messageOf(error)}\n`);
    return { exitCode: EXIT_HARD_ERROR };
  }

  // 3. Triage + starting autonomy.
  let plan: TriagePlan;
  try {
    plan = await d.runTriage(spec, { modelSpec: config.models.triage, generate: tappedGenerate });
  } catch (error) {
    writeErr(`Triage failed: ${messageOf(error)}\n`);
    return { exitCode: EXIT_HARD_ERROR };
  }
  const initialAutonomy = mergeAutonomy({
    triage: plan.autonomy,
    forceGate: options.gate === true,
    acceptAuto: options.auto === true,
  });

  // 4. Branch.
  const branch = d.makeBranchName(config.branchPrefix, spec.title);
  try {
    await d.createBranch(cwd, branch, config.baseBranch);
  } catch (error) {
    writeErr(`${messageOf(error)}\n`);
    return { exitCode: EXIT_HARD_ERROR };
  }

  // 5. Run log.
  runLog = d.createRunLog(cwd, spec.title);
  for (const buffered of usageBuffer) runLog.event("judgment_usage", buffered);
  usageBuffer.length = 0;
  runLog.writeSpec(spec);
  runLog.writePlan(plan);
  runLog.event("run_started", { branch, autonomy: initialAutonomy, dryRun });

  // 6. Loop.
  const devModel = options.model ?? config.models.devDefault;
  const reviewFn: ReviewFn = (reviewArgs) =>
    d.runReview({
      spec: reviewArgs.spec,
      rubric: reviewArgs.rubric,
      diff: reviewArgs.diff,
      checks: reviewArgs.checks,
      modelSpec: config.models.review,
      maxDiffChars: config.guardrails.maxDiffChars,
      generate: tappedGenerate,
    });
  const loopDeps: LoopDeps = {
    devAgent: d.makeDevAgent(config.claude),
    runChecks: d.runChecks,
    review: reviewFn,
    commitAll: d.commitAll,
    computeDiff: d.computeDiff,
  };

  // Snapshot the judgment spend accrued so far (intake + triage): it seeds the
  // loop's running total and counts against the budget.
  const extraCostUsd = judgmentCostUsd;

  let outcome: LoopOutcome;
  try {
    outcome = await d.runLoop({
      spec,
      plan,
      config,
      cwd,
      baseBranch: config.baseBranch,
      branch,
      initialAutonomy,
      devModel,
      runLog,
      deps: loopDeps,
      extraCostUsd,
    });
  } catch (error) {
    writeErr(`The dev loop failed unexpectedly: ${messageOf(error)}\n`);
    runLog.event("loop_error", { message: messageOf(error) });
    printCost(write, { devCostUsd: 0, judgmentCostUsd, hasUnpricedJudgment });
    return { exitCode: EXIT_HARD_ERROR };
  }

  // Dev-executor spend is the loop total minus the intake+triage seed. Judgment
  // cost keeps growing (review during the loop, commit-message after), so the
  // breakdown is built fresh at each print/write site.
  const totalCostUsd = outcome.totalCostUsd;
  const devCostUsd = totalCostUsd - extraCostUsd;
  const costLine = (): CostBreakdown => ({ devCostUsd, judgmentCostUsd, hasUnpricedJudgment });
  const costFields = (): { costUsd: number; judgmentCostUsd: number } => ({
    costUsd: devCostUsd + judgmentCostUsd,
    judgmentCostUsd,
  });

  // 7a. Escalated.
  if (outcome.status === "escalated") {
    const reason = outcome.escalationReason ?? "escalated without a stated reason";
    runLog.event("outcome_escalated", { reason });
    runLog.writeResult({ status: "escalated", reason, ...costFields(), runDir: runLog.dir, branch });
    write(`Escalated: ${reason}\n`);
    write(`Handoff: ${path.join(runLog.dir, "HANDOFF.md")}\n`);
    write(`Branch \`${branch}\` and run artifacts are preserved for inspection.\n`);
    printCost(write, costLine());
    return { exitCode: EXIT_ESCALATED };
  }

  // Passed: compute the final diff once for the gate, commit message, and PR.
  const verdict: ReviewVerdict = outcome.finalVerdict ?? { summary: "(no verdict recorded)", issues: [] };
  const finalDiff = await d.computeDiff(cwd, config.baseBranch);

  // 7b. Human gate (passed + autonomy human_gate).
  if (outcome.autonomy === "human_gate") {
    const proceed = await d.confirmHumanGate({
      diff: finalDiff,
      verdict,
      totalCostUsd,
      gateReasons: outcome.gateReasons,
      write,
    });
    if (!proceed) {
      runLog.event("gate_declined", {});
      runLog.writeHandoff(
        buildDeclineHandoff({
          spec,
          branch,
          runDir: runLog.dir,
          totalCostUsd: devCostUsd + judgmentCostUsd,
          gateReasons: outcome.gateReasons,
          verdict,
        }),
      );
      runLog.writeResult({ status: "gate_declined", ...costFields(), runDir: runLog.dir, branch });
      write("Human gate declined — nothing was shipped.\n");
      write(`Branch \`${branch}\` and run artifacts are preserved.\n`);
      printCost(write, costLine());
      return { exitCode: EXIT_ESCALATED };
    }
    runLog.event("gate_accepted", {});
  }

  // 8. Ship (auto, or gate accepted).
  const diffStat = renderDiffStat(finalDiff);
  const commit = await generateCommitMessage({
    diffStat,
    title: spec.title,
    modelSpec: config.models.review,
    generateText: tappedGenerateText,
    logEvent: (name, data) => runLog.event(name, data),
  });
  const fullMessage = commit.body.length > 0 ? `${commit.title}\n\n${commit.body}` : commit.title;
  // Defensive: the loop already wip-commits per iteration, so this normally has
  // nothing to attach — but if anything is uncommitted, capture it here.
  await d.commitAll(cwd, fullMessage);

  const prBody = composePrBody({ spec, verdict, config, outcome, runDir: runLog.dir, branch });

  // 8a. Dry-run ship: never push / open a PR — print what WOULD run.
  if (dryRun) {
    write(`[dry-run] would run: git push -u origin ${branch}\n`);
    write(`[dry-run] would run: gh pr create --title ${JSON.stringify(commit.title)} --base ${config.baseBranch}\n`);
    runLog.event("dry_run_shipped", { branch });
    runLog.writeResult({ status: "dry-run-shipped", ...costFields(), runDir: runLog.dir, branch });
    write("[dry-run] no push or pull request was performed.\n");
    printCost(write, costLine());
    write(`Cleanup when done: git checkout ${config.baseBranch} && git branch -D ${branch}\n`);
    return { exitCode: EXIT_SHIPPED };
  }

  // 8b. Real ship: push, then open the PR. Either failure keeps everything intact.
  try {
    await d.push(cwd, branch);
  } catch (error) {
    const manual = `git push -u origin ${branch}`;
    writeErr(`Push failed: ${messageOf(error)}\n`);
    writeErr(`Run this manually (NOT run automatically):\n  ${manual}\n`);
    runLog.event("ship_failed", { stage: "push", message: messageOf(error) });
    runLog.writeResult({ status: "ship_failed", stage: "push", ...costFields(), runDir: runLog.dir, branch });
    printCost(write, costLine());
    return { exitCode: EXIT_HARD_ERROR };
  }

  let prUrl: string;
  try {
    prUrl = await d.createPullRequest(cwd, { title: commit.title, body: prBody, base: config.baseBranch });
  } catch (error) {
    const manual =
      error instanceof PullRequestError
        ? error.manualCommand
        : `gh pr create --title ${JSON.stringify(commit.title)} --base ${config.baseBranch}`;
    writeErr(`Opening the pull request failed: ${messageOf(error)}\n`);
    writeErr(`Run this manually (NOT run automatically):\n  ${manual}\n`);
    runLog.event("ship_failed", { stage: "pr", message: messageOf(error) });
    runLog.writeResult({ status: "ship_failed", stage: "pr", ...costFields(), runDir: runLog.dir, branch });
    printCost(write, costLine());
    return { exitCode: EXIT_HARD_ERROR };
  }

  runLog.event("shipped", { prUrl });
  runLog.writeResult({ status: "shipped", prUrl, ...costFields(), runDir: runLog.dir, branch });
  write(`Shipped: ${prUrl}\n`);
  printCost(write, costLine());
  return { exitCode: EXIT_SHIPPED };
}
