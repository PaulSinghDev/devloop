import { describe, expect, expectTypeOf, it } from "vitest";
import type { CheckResult } from "../src/exec/checks.js";
import { runReview, type RunReviewArgs } from "../src/pipeline/review.js";
import type { ReviewVerdict, TaskSpec } from "../src/schemas.js";
import type { DiffSummary } from "../src/ship/types.js";
import { queueGenerate } from "./helpers/mock-generate.js";

const MODEL = "anthropic:claude-opus-4-8";

const spec: TaskSpec = {
  title: "Add health endpoint",
  goal: "Expose /health returning 200",
  context: "Existing express app",
  constraints: [],
  definitionOfDone: ["GET /health returns 200"],
  assumptions: [],
};

const diff: DiffSummary = {
  diffText: "diff --git a/src/health.ts b/src/health.ts\n+export const health = () => 200;",
  changedFiles: ["src/health.ts"],
  insertions: 1,
  deletions: 0,
  totalLines: 1,
};

const checks: CheckResult[] = [
  { name: "test", cmd: "npm test", exitCode: 0, output: "all green", durationMs: 5 },
];

const verdict: ReviewVerdict = { summary: "Looks good", issues: [] };

function baseArgs(overrides: Partial<RunReviewArgs> = {}): RunReviewArgs {
  return {
    spec,
    rubric: "Health endpoint returns 200",
    diff,
    checks,
    modelSpec: MODEL,
    maxDiffChars: 60000,
    ...overrides,
  };
}

describe("runReview", () => {
  it("returns a validated ReviewVerdict", async () => {
    const { generate } = queueGenerate([verdict]);
    const result = await runReview(baseArgs({ generate }));
    expect(result).toEqual(verdict);
  });

  it("assembles the prompt in strict evidence order", async () => {
    const { generate, calls } = queueGenerate([verdict]);
    await runReview(baseArgs({ generate }));
    const { prompt } = calls[0]!;

    const iRole = prompt.indexOf("== ROLE ==");
    const iSpec = prompt.indexOf("== TASK SPEC ==");
    const iRubric = prompt.indexOf("== REVIEW RUBRIC ==");
    const iDiff = prompt.indexOf("== UNIFIED DIFF ==");
    const iChecks = prompt.indexOf("== DETERMINISTIC CHECK RESULTS ==");
    const iFiles = prompt.indexOf("== CHANGED FILES (computed from git) ==");

    expect(iRole).toBeGreaterThanOrEqual(0);
    expect(iRole).toBeLessThan(iSpec);
    expect(iSpec).toBeLessThan(iRubric);
    expect(iRubric).toBeLessThan(iDiff);
    expect(iDiff).toBeLessThan(iChecks);
    expect(iChecks).toBeLessThan(iFiles);

    // Independence framing present.
    expect(prompt).toContain("INDEPENDENT reviewer");
    expect(prompt).toContain("have NOT seen the developer's process");
    // File list is the git-computed one.
    expect(prompt).toContain("src/health.ts");
  });

  it("throws loudly rather than truncating an oversized diff", async () => {
    const big: DiffSummary = { ...diff, diffText: "x".repeat(101) };
    const { generate, calls } = queueGenerate([verdict]);
    await expect(runReview(baseArgs({ diff: big, maxDiffChars: 100, generate }))).rejects.toThrow(
      /Refusing to review/,
    );
    // The model must not have been called.
    expect(calls).toHaveLength(0);
  });

  it("exposes no channel for a dev transcript or self-assessment", () => {
    // Type-level guarantee: RunReviewArgs cannot carry developer claims.
    expectTypeOf<keyof RunReviewArgs>().not.toEqualTypeOf<"transcript">();
    const forbidden: "transcript" extends keyof RunReviewArgs ? true : false = false;
    expect(forbidden).toBe(false);
  });
});
