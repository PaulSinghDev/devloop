import { describe, expect, it } from "vitest";
import type { Config } from "../src/config.js";
import { runLoop, type LoopDeps, type RunLoopArgs } from "../src/pipeline/loop.js";
import {
  checksFail,
  checksPass,
  cleanDiff,
  devFail,
  devOk,
  emptyDiff,
  fakeCommit,
  failingVerdict,
  FakeRunLog,
  makeConfig,
  passingVerdict,
  samplePlan,
  sampleSpec,
  scriptedChecks,
  scriptedDevAgent,
  scriptedDiffs,
  scriptedReview,
} from "./helpers/loop-fakes.js";

/** Assemble runLoop args from injected deps, with sane run-context defaults. */
function makeArgs(
  deps: LoopDeps,
  runLog: FakeRunLog,
  config: Config,
  overrides: Partial<RunLoopArgs> = {},
): RunLoopArgs {
  return {
    spec: sampleSpec,
    plan: samplePlan,
    config,
    cwd: "/repo",
    baseBranch: "main",
    branch: "agent/health-abc123",
    initialAutonomy: "auto",
    devModel: config.models.devDefault,
    runLog,
    deps,
    ...overrides,
  };
}

describe("runLoop", () => {
  it("1. passes on the first try", async () => {
    const config = makeConfig();
    const { agent, calls: devCalls } = scriptedDevAgent([devOk()]);
    const { runChecks } = scriptedChecks([checksPass()]);
    const { review, calls: reviewCalls } = scriptedReview([passingVerdict()]);
    const { computeDiff } = scriptedDiffs([cleanDiff()]);
    const { commitAll } = fakeCommit();
    const runLog = new FakeRunLog();

    const outcome = await runLoop(
      makeArgs({ devAgent: agent, runChecks, review, commitAll, computeDiff }, runLog, config),
    );

    expect(outcome.status).toBe("passed");
    expect(outcome.iterations).toHaveLength(1);
    expect(outcome.finalVerdict).toEqual(passingVerdict());
    expect(outcome.autonomy).toBe("auto");
    expect(devCalls).toHaveLength(1);
    expect(reviewCalls).toHaveLength(1);
    expect(runLog.file(1, "verdict.json")).toEqual(passingVerdict());
    expect(runLog.eventNames()).toContain("passed");
    expect(runLog.handoff).toBeUndefined();
  });

  it("2. failing checks skip review; next iteration passes without model escalation", async () => {
    const config = makeConfig();
    const { agent, calls: devCalls } = scriptedDevAgent([devOk(), devOk()]);
    const { runChecks } = scriptedChecks([checksFail("boom: expected 200"), checksPass()]);
    const { review, calls: reviewCalls } = scriptedReview([passingVerdict()]);
    const { computeDiff } = scriptedDiffs([cleanDiff(), cleanDiff()]);
    const { commitAll } = fakeCommit();
    const runLog = new FakeRunLog();

    const outcome = await runLoop(
      makeArgs({ devAgent: agent, runChecks, review, commitAll, computeDiff }, runLog, config),
    );

    expect(outcome.status).toBe("passed");
    expect(reviewCalls).toHaveLength(1); // reviewer NOT called in iteration 1
    // Model was NOT escalated (checks failures do not escalate).
    expect(devCalls[1]?.model).toBe(config.models.devDefault);
    // Iteration-1 feedback contains the failing check output tail.
    expect(outcome.iterations[0]?.feedback).toContain("boom: expected 200");
    expect(runLog.file(1, "verdict.json")).toBeUndefined();
  });

  it("3. failing review escalates the model once and reuses the continuation token", async () => {
    const config = makeConfig();
    const { agent, calls: devCalls } = scriptedDevAgent([
      devOk({ continuationToken: "tok-1" }),
      devOk({ continuationToken: "tok-2" }),
    ]);
    const { runChecks } = scriptedChecks([checksPass(), checksPass()]);
    const { review } = scriptedReview([
      failingVerdict("Add a /health test in src/app.test.ts"),
      passingVerdict(),
    ]);
    const { computeDiff } = scriptedDiffs([cleanDiff(), cleanDiff()]);
    const { commitAll } = fakeCommit();
    const runLog = new FakeRunLog();

    const outcome = await runLoop(
      makeArgs({ devAgent: agent, runChecks, review, commitAll, computeDiff }, runLog, config),
    );

    expect(outcome.status).toBe("passed");
    expect(devCalls).toHaveLength(2);
    // Iteration 2 uses the escalation model and the token from iteration 1.
    expect(devCalls[1]?.model).toBe(config.models.devEscalation);
    expect(devCalls[1]?.continuationToken).toBe("tok-1");
    // Iteration-2 brief carries the reviewer's requiredChange text.
    expect(devCalls[1]?.brief).toContain("Add a /health test in src/app.test.ts");
    expect(runLog.eventNames()).toContain("model_escalated");
  });

  it("4. cap exhausted (review always fails) escalates with a complete handoff", async () => {
    const config = makeConfig({ loop: { maxIterations: 3, devTimeoutMinutes: 30, budgetUsd: 100 } });
    const { agent, calls: devCalls } = scriptedDevAgent([devOk(), devOk(), devOk()]);
    const { runChecks } = scriptedChecks([checksPass(), checksPass(), checksPass()]);
    const { review } = scriptedReview([
      failingVerdict("fix one"),
      failingVerdict("fix two"),
      failingVerdict("fix three"),
    ]);
    const { computeDiff } = scriptedDiffs([cleanDiff(), cleanDiff(), cleanDiff()]);
    const { commitAll } = fakeCommit();
    const runLog = new FakeRunLog();

    const outcome = await runLoop(
      makeArgs({ devAgent: agent, runChecks, review, commitAll, computeDiff }, runLog, config),
    );

    expect(outcome.status).toBe("escalated");
    expect(outcome.escalationReason).toBe("iteration cap reached");
    expect(devCalls).toHaveLength(3); // exactly maxIterations dev runs
    expect(runLog.handoff).toBeDefined();
    expect(runLog.handoff).toContain("agent/health-abc123"); // branch
    expect(runLog.handoff).toContain("fix three"); // last feedback
    expect(runLog.handoff).toContain("| n | model | devOk | checksPassed | verdictPassed | cost |");
  });

  it("5. budget abort before a second dev run", async () => {
    const config = makeConfig({ loop: { maxIterations: 3, devTimeoutMinutes: 30, budgetUsd: 2 } });
    const { agent, calls: devCalls } = scriptedDevAgent([
      devOk({ costUsd: 5 }), // blows the $2 budget in iteration 1
      devOk({ costUsd: 5 }),
    ]);
    const { runChecks } = scriptedChecks([checksPass()]);
    const { review } = scriptedReview([failingVerdict()]);
    const { computeDiff } = scriptedDiffs([cleanDiff()]);
    const { commitAll } = fakeCommit();
    const runLog = new FakeRunLog();

    const outcome = await runLoop(
      makeArgs({ devAgent: agent, runChecks, review, commitAll, computeDiff }, runLog, config),
    );

    expect(outcome.status).toBe("escalated");
    expect(outcome.escalationReason).toContain("budget");
    expect(devCalls).toHaveLength(1); // second dev run never happened
  });

  it("6. repeated identical check failure escalates after the second", async () => {
    const config = makeConfig({ loop: { maxIterations: 5, devTimeoutMinutes: 30, budgetUsd: 100 } });
    const { agent, calls: devCalls } = scriptedDevAgent([devOk(), devOk(), devOk()]);
    const { runChecks } = scriptedChecks([checksFail("same tail"), checksFail("same tail")]);
    const { review, calls: reviewCalls } = scriptedReview([]);
    const { computeDiff } = scriptedDiffs([cleanDiff(), cleanDiff()]);
    const { commitAll } = fakeCommit();
    const runLog = new FakeRunLog();

    const outcome = await runLoop(
      makeArgs({ devAgent: agent, runChecks, review, commitAll, computeDiff }, runLog, config),
    );

    expect(outcome.status).toBe("escalated");
    expect(outcome.escalationReason).toBe("repeated identical failure");
    expect(devCalls).toHaveLength(2);
    expect(reviewCalls).toHaveLength(0);
  });

  it("7. sticky gate: a guardrail hit forces human_gate even when the run passes later", async () => {
    const config = makeConfig();
    const { agent } = scriptedDevAgent([devOk(), devOk()]);
    const { runChecks } = scriptedChecks([checksPass(), checksPass()]);
    const { review } = scriptedReview([failingVerdict(), passingVerdict()]);
    const gatedDiff = cleanDiff({ changedFiles: ["src/auth/session.ts"] });
    const { computeDiff } = scriptedDiffs([gatedDiff, cleanDiff()]);
    const { commitAll } = fakeCommit();
    const runLog = new FakeRunLog();

    const outcome = await runLoop(
      makeArgs({ devAgent: agent, runChecks, review, commitAll, computeDiff }, runLog, config),
    );

    expect(outcome.status).toBe("passed");
    expect(outcome.autonomy).toBe("human_gate");
    expect(outcome.gateReasons.some((r) => r.includes("src/auth/session.ts"))).toBe(true);
  });

  it("8. oversized diff escalates immediately without calling review", async () => {
    const config = makeConfig();
    const { agent } = scriptedDevAgent([devOk()]);
    const { runChecks, count: checkCount } = scriptedChecks([]);
    const { review, calls: reviewCalls } = scriptedReview([]);
    const huge = cleanDiff({ diffText: "x".repeat(config.guardrails.maxDiffChars + 1) });
    const { computeDiff } = scriptedDiffs([huge]);
    const { commitAll } = fakeCommit();
    const runLog = new FakeRunLog();

    const outcome = await runLoop(
      makeArgs({ devAgent: agent, runChecks, review, commitAll, computeDiff }, runLog, config),
    );

    expect(outcome.status).toBe("escalated");
    expect(outcome.escalationReason).toContain("diff exceeds review budget");
    expect(reviewCalls).toHaveLength(0);
    expect(checkCount()).toBe(0); // checks not run either
  });

  it("9. dev run ok:false relays the failure reason and continues", async () => {
    const config = makeConfig();
    const { agent, calls: devCalls } = scriptedDevAgent([
      devFail("timed out after 30m"),
      devOk(),
    ]);
    const { runChecks } = scriptedChecks([checksPass()]);
    const { review } = scriptedReview([passingVerdict()]);
    const { computeDiff, count: diffCount } = scriptedDiffs([cleanDiff()]);
    const { commitAll, messages } = fakeCommit();
    const runLog = new FakeRunLog();

    const outcome = await runLoop(
      makeArgs({ devAgent: agent, runChecks, review, commitAll, computeDiff }, runLog, config),
    );

    expect(outcome.status).toBe("passed");
    expect(devCalls).toHaveLength(2);
    expect(outcome.iterations[0]?.feedback).toContain("timed out after 30m");
    // Iteration 1 still committed (auditability) but never computed a diff.
    expect(messages).toContain("wip: iteration 1");
    expect(diffCount()).toBe(1); // only iteration 2 computed a diff
  });

  it("10. empty diff with ok:true is a failed iteration, not a pass", async () => {
    const config = makeConfig();
    const { agent } = scriptedDevAgent([devOk(), devOk()]);
    const { runChecks } = scriptedChecks([checksPass()]);
    const { review } = scriptedReview([passingVerdict()]);
    const { computeDiff } = scriptedDiffs([emptyDiff(), cleanDiff()]);
    const { commitAll } = fakeCommit();
    const runLog = new FakeRunLog();

    const outcome = await runLoop(
      makeArgs({ devAgent: agent, runChecks, review, commitAll, computeDiff }, runLog, config),
    );

    expect(outcome.status).toBe("passed");
    expect(outcome.iterations[0]?.feedback).toContain("no changes");
    expect(outcome.iterations).toHaveLength(2);
  });

  it("12. writes iteration artifacts and emits transition events", async () => {
    const config = makeConfig();
    const { agent } = scriptedDevAgent([devOk()]);
    const { runChecks } = scriptedChecks([checksPass()]);
    const { review } = scriptedReview([passingVerdict()]);
    const { computeDiff } = scriptedDiffs([cleanDiff()]);
    const { commitAll } = fakeCommit();
    const runLog = new FakeRunLog();

    await runLoop(
      makeArgs({ devAgent: agent, runChecks, review, commitAll, computeDiff }, runLog, config),
    );

    expect(runLog.file(1, "dev-result.json")).toBeDefined();
    expect(runLog.file(1, "checks.txt")).toBeDefined();
    expect(runLog.file(1, "verdict.json")).toBeDefined();
    const names = runLog.eventNames();
    for (const name of [
      "iteration_start",
      "dev_finished",
      "committed",
      "checks_finished",
      "review_finished",
      "passed",
    ]) {
      expect(names).toContain(name);
    }
  });

  it("seeds the running total (and budget) with extraCostUsd", async () => {
    const config = makeConfig({ loop: { maxIterations: 2, devTimeoutMinutes: 30, budgetUsd: 3 } });
    const { agent, calls: devCalls } = scriptedDevAgent([devOk({ costUsd: 1 })]);
    const { runChecks } = scriptedChecks([]);
    const { review } = scriptedReview([]);
    const { computeDiff } = scriptedDiffs([]);
    const { commitAll } = fakeCommit();
    const runLog = new FakeRunLog();

    const outcome = await runLoop(
      makeArgs({ devAgent: agent, runChecks, review, commitAll, computeDiff }, runLog, config, {
        extraCostUsd: 5, // already over the $3 budget before any dev run
      }),
    );

    expect(outcome.status).toBe("escalated");
    expect(outcome.escalationReason).toContain("budget");
    expect(devCalls).toHaveLength(0);
    expect(outcome.totalCostUsd).toBe(5);
  });
});
