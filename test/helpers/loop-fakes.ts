import { Config } from "../../src/config.js";
import type { CheckResult, ChecksReport } from "../../src/exec/checks.js";
import type { DevAgent, DevRunInput, DevRunResult } from "../../src/exec/dev-agent.js";
import type { ReviewFn, RunLogLike } from "../../src/pipeline/loop.js";
import type { ReviewVerdict, TaskSpec, TriagePlan } from "../../src/schemas.js";
import type { DiffSummary } from "../../src/ship/types.js";

/** A validated default config (all defaults applied). */
export function makeConfig(overrides: Partial<Config> = {}): Config {
  return Config.parse({ ...overrides });
}

export const sampleSpec: TaskSpec = {
  title: "Add a health endpoint",
  goal: "Expose GET /health returning 200",
  context: "Existing express app",
  constraints: [],
  definitionOfDone: ["GET /health returns 200"],
  assumptions: ["The router is in src/app.ts"],
};

export const samplePlan: TriagePlan = {
  autonomy: "auto",
  devBrief: "Implement GET /health returning 200 in src/app.ts.",
  reviewRubric: "The endpoint must return 200 and be tested.",
  assumptions: ["Express is already configured"],
  riskNotes: ["Touches routing"],
};

/** A non-empty, guardrail-clean diff. */
export function cleanDiff(overrides: Partial<DiffSummary> = {}): DiffSummary {
  return {
    diffText: "diff --git a/src/app.ts b/src/app.ts\n+app.get('/health', ...)",
    changedFiles: ["src/app.ts"],
    insertions: 3,
    deletions: 0,
    totalLines: 3,
    ...overrides,
  };
}

/** An empty diff (no changes). */
export function emptyDiff(): DiffSummary {
  return { diffText: "", changedFiles: [], insertions: 0, deletions: 0, totalLines: 0 };
}

export function devOk(overrides: Partial<DevRunResult> = {}): DevRunResult {
  return { ok: true, costUsd: 1, raw: {}, ...overrides };
}

export function devFail(reason: string, overrides: Partial<DevRunResult> = {}): DevRunResult {
  return { ok: false, failureReason: reason, costUsd: 0.5, raw: {}, ...overrides };
}

export function check(overrides: Partial<CheckResult> = {}): CheckResult {
  return { name: "test", cmd: "npm test", exitCode: 0, output: "ok", durationMs: 1, ...overrides };
}

export function checksPass(): ChecksReport {
  return { passed: true, results: [check()] };
}

export function checksFail(output = "FAIL: expected 200"): ChecksReport {
  return { passed: false, results: [check({ exitCode: 1, output })] };
}

export function passingVerdict(): ReviewVerdict {
  return { summary: "Looks good", issues: [] };
}

export function failingVerdict(requiredChange = "Add a test for /health"): ReviewVerdict {
  return {
    summary: "Missing tests",
    issues: [
      { severity: "major", file: "src/app.ts", description: "No test coverage", requiredChange },
    ],
  };
}

/** A scripted dev agent that returns queued results and records every input. */
export function scriptedDevAgent(results: DevRunResult[]): {
  agent: DevAgent;
  calls: DevRunInput[];
} {
  const queue = [...results];
  const calls: DevRunInput[] = [];
  const agent: DevAgent = {
    run: async (input) => {
      calls.push(input);
      const next = queue.shift();
      if (next === undefined) throw new Error("scriptedDevAgent: over-called");
      return next;
    },
  };
  return { agent, calls };
}

/** A scripted check runner that returns queued reports and counts calls. */
export function scriptedChecks(reports: ChecksReport[]): {
  runChecks: (checks: readonly unknown[], cwd: string) => Promise<ChecksReport>;
  count: () => number;
} {
  const queue = [...reports];
  let count = 0;
  return {
    runChecks: async () => {
      count += 1;
      const next = queue.shift();
      if (next === undefined) throw new Error("scriptedChecks: over-called");
      return next;
    },
    count: () => count,
  };
}

/** A scripted reviewer returning queued verdicts and recording call args. */
export function scriptedReview(verdicts: ReviewVerdict[]): {
  review: ReviewFn;
  calls: Array<{ diff: DiffSummary; rubric: string }>;
} {
  const queue = [...verdicts];
  const calls: Array<{ diff: DiffSummary; rubric: string }> = [];
  const review: ReviewFn = async (args) => {
    calls.push({ diff: args.diff, rubric: args.rubric });
    const next = queue.shift();
    if (next === undefined) throw new Error("scriptedReview: over-called");
    return next;
  };
  return { review, calls };
}

/** A scripted diff producer (consumed once per successful dev run). */
export function scriptedDiffs(diffs: DiffSummary[]): {
  computeDiff: (cwd: string, base: string) => Promise<DiffSummary>;
  count: () => number;
} {
  const queue = [...diffs];
  let count = 0;
  return {
    computeDiff: async () => {
      count += 1;
      const next = queue.shift();
      if (next === undefined) throw new Error("scriptedDiffs: over-called");
      return next;
    },
    count: () => count,
  };
}

/** A commit fake recording messages; returns `true` (something committed). */
export function fakeCommit(returns = true): {
  commitAll: (cwd: string, message: string) => Promise<boolean>;
  messages: string[];
} {
  const messages: string[] = [];
  return {
    commitAll: async (_cwd: string, message: string) => {
      messages.push(message);
      return returns;
    },
    messages,
  };
}

/** An in-memory run log recording events, iteration files, and the handoff. */
export class FakeRunLog implements RunLogLike {
  readonly dir = "/fake/run-dir";
  readonly events: Array<{ name: string; data: unknown }> = [];
  readonly files: Array<{ iteration: number; filename: string; content: unknown }> = [];
  handoff: string | undefined;

  event(name: string, data: unknown): void {
    this.events.push({ name, data });
  }

  writeIterationFile(iteration: number, filename: string, content: unknown): void {
    this.files.push({ iteration, filename, content });
  }

  writeHandoff(markdown: string): void {
    this.handoff = markdown;
  }

  eventNames(): string[] {
    return this.events.map((e) => e.name);
  }

  file(iteration: number, filename: string): unknown {
    return this.files.find((f) => f.iteration === iteration && f.filename === filename)?.content;
  }
}
