import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { LanguageModelUsage } from "ai";
import { execa } from "execa";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { runInit } from "../src/cli.js";
import { CONFIG_FILENAME, Config } from "../src/config.js";
import type { GenerateFn } from "../src/llm/types.js";
import { runLoop as realRunLoop, type LoopOutcome, type RunLoopArgs } from "../src/pipeline/loop.js";
import { PullRequestError } from "../src/ship/pr.js";
import {
  defaultDeps,
  runCommand,
  type RunCommandDeps,
  type RunLogSurface,
} from "../src/run-command.js";
import {
  cleanDiff,
  checksFail,
  checksPass,
  devOk,
  passingVerdict,
  sampleSpec,
  samplePlan,
} from "./helpers/loop-fakes.js";

/** An in-memory {@link RunLogSurface} recording every write the command makes. */
class FakeRunLogSurface implements RunLogSurface {
  readonly dir = "/fake/run-dir";
  readonly events: Array<{ name: string; data: unknown }> = [];
  readonly iterFiles: Array<{ iteration: number; filename: string; content: unknown }> = [];
  handoff: string | undefined;
  spec: unknown;
  plan: unknown;
  result: unknown;

  event(name: string, data: unknown): void {
    this.events.push({ name, data });
  }
  writeIterationFile(iteration: number, filename: string, content: unknown): void {
    this.iterFiles.push({ iteration, filename, content });
  }
  writeHandoff(markdown: string): void {
    this.handoff = markdown;
  }
  writeSpec(spec: unknown): void {
    this.spec = spec;
  }
  writePlan(plan: unknown): void {
    this.plan = plan;
  }
  writeResult(result: unknown): void {
    this.result = result;
  }
}

function passedOutcome(overrides: Partial<LoopOutcome> = {}): LoopOutcome {
  return {
    status: "passed",
    iterations: [
      { n: 1, devOk: true, committed: true, checksPassed: true, reviewed: true, verdictPassed: true, costUsd: 1, model: "m" },
    ],
    totalCostUsd: 1.5,
    finalVerdict: passingVerdict(),
    autonomy: "auto",
    gateReasons: [],
    ...overrides,
  };
}

function escalatedOutcome(overrides: Partial<LoopOutcome> = {}): LoopOutcome {
  return {
    status: "escalated",
    escalationReason: "repeated identical failure",
    iterations: [],
    totalCostUsd: 2,
    autonomy: "auto",
    gateReasons: [],
    ...overrides,
  };
}

interface Harness {
  deps: RunCommandDeps;
  pushCalls: string[];
  prCalls: Array<{ title: string; body: string; base: string }>;
  gateCalls: number;
  stdout: string[];
  stderr: string[];
  runLog: FakeRunLogSurface;
}

function makeHarness(
  overrides: Partial<RunCommandDeps> = {},
  outcome: LoopOutcome = passedOutcome(),
): Harness {
  const pushCalls: string[] = [];
  const prCalls: Array<{ title: string; body: string; base: string }> = [];
  const stdout: string[] = [];
  const stderr: string[] = [];
  const runLog = new FakeRunLogSurface();
  let gateCalls = 0;

  const deps: RunCommandDeps = {
    loadConfig: () => Config.parse({}),
    assertBinaryAvailable: async () => {},
    assertCleanWorkingTree: async () => {},
    runIntake: async () => sampleSpec,
    runIntakeFromSpecFile: async () => sampleSpec,
    runTriage: async () => samplePlan,
    runReview: async () => passingVerdict(),
    // Echo the resolved starting autonomy so tests exercise mergeAutonomy.
    runLoop: async (args) => ({ ...outcome, autonomy: args.initialAutonomy }),
    makeBranchName: () => "agent/task-abc123",
    createBranch: async () => {},
    createRunLog: () => runLog,
    makeDevAgent: () => ({ run: async () => devOk() }),
    runChecks: async () => checksPass(),
    commitAll: async () => false,
    computeDiff: async () => cleanDiff(),
    confirmHumanGate: async () => {
      gateCalls += 1;
      return true;
    },
    push: async (_cwd, branch) => {
      pushCalls.push(branch);
    },
    createPullRequest: async (_cwd, input) => {
      prCalls.push(input);
      return "https://example.com/pull/1";
    },
    generate: (async () => {
      throw new Error("generate must not be called in this test");
    }) as GenerateFn,
    generateText: async () => ({ text: "feat: task title" }),
    readFile: () => "spec file text",
    write: (t) => stdout.push(t),
    writeErr: (t) => stderr.push(t),
    ...overrides,
  };

  return {
    deps,
    pushCalls,
    prCalls,
    stdout,
    stderr,
    runLog,
    get gateCalls() {
      return gateCalls;
    },
  } as Harness;
}

describe("runCommand (injected deps)", () => {
  it("ships on the auto path: pushes, opens a PR, writes result, exit 0", async () => {
    const h = makeHarness();
    const { exitCode } = await runCommand({ task: "do the thing" }, h.deps);

    expect(exitCode).toBe(0);
    expect(h.pushCalls).toEqual(["agent/task-abc123"]);
    expect(h.prCalls).toHaveLength(1);
    expect(h.prCalls[0]?.base).toBe("main");
    expect(h.gateCalls).toBe(0);
    const result = h.runLog.result as { status: string; prUrl: string };
    expect(result.status).toBe("shipped");
    expect(result.prUrl).toBe("https://example.com/pull/1");
    expect(h.stdout.join("")).toContain("Total dev cost: $1.50");
  });

  it("declines at the human gate: writes a handoff + result, exit 2, no push", async () => {
    const h = makeHarness({ confirmHumanGate: async () => false });
    const { exitCode } = await runCommand({ task: "risky change", gate: true }, h.deps);

    expect(exitCode).toBe(2);
    expect(h.pushCalls).toHaveLength(0);
    expect(h.prCalls).toHaveLength(0);
    expect(h.runLog.handoff).toBeDefined();
    expect(h.runLog.handoff).toContain("declined");
    expect((h.runLog.result as { status: string }).status).toBe("gate_declined");
    expect(h.stdout.join("")).toContain("Total dev cost:");
  });

  it("escalation from the loop: exit 2, result.json status escalated, no PR", async () => {
    const h = makeHarness({}, escalatedOutcome());
    const { exitCode } = await runCommand({ task: "hard task" }, h.deps);

    expect(exitCode).toBe(2);
    expect(h.prCalls).toHaveLength(0);
    const result = h.runLog.result as { status: string; reason: string };
    expect(result.status).toBe("escalated");
    expect(result.reason).toContain("repeated identical failure");
    expect(h.stdout.join("")).toContain("Total dev cost: $2.00");
  });

  it("PR failure: exit 1, manual command printed, result.json written", async () => {
    const manual = "gh pr create --title 'feat: x' --base main";
    const h = makeHarness({
      createPullRequest: async () => {
        throw new PullRequestError("gh exploded", manual);
      },
    });
    const { exitCode } = await runCommand({ task: "ship me" }, h.deps);

    expect(exitCode).toBe(1);
    expect(h.pushCalls).toEqual(["agent/task-abc123"]);
    expect(h.stderr.join("")).toContain(manual);
    const result = h.runLog.result as { status: string; stage: string };
    expect(result.status).toBe("ship_failed");
    expect(result.stage).toBe("pr");
    expect(h.stdout.join("")).toContain("Total dev cost:");
  });

  it("push failure: exit 1, manual git push printed, result.json written", async () => {
    const h = makeHarness({
      push: async () => {
        throw new Error("no remote configured");
      },
    });
    const { exitCode } = await runCommand({ task: "ship me" }, h.deps);

    expect(exitCode).toBe(1);
    expect(h.prCalls).toHaveLength(0);
    expect(h.stderr.join("")).toContain("git push -u origin agent/task-abc123");
    expect((h.runLog.result as { status: string }).status).toBe("ship_failed");
  });

  it("failing checks via the REAL loop: escalates and NEVER calls the PR fn", async () => {
    const h = makeHarness({
      runLoop: realRunLoop,
      makeDevAgent: () => ({ run: async () => devOk() }),
      runChecks: async () => checksFail(),
      computeDiff: async () => cleanDiff(),
      commitAll: async () => true,
    });
    const { exitCode } = await runCommand({ task: "make it green" }, h.deps);

    expect(exitCode).toBe(2);
    expect(h.prCalls).toHaveLength(0);
    expect(h.pushCalls).toHaveLength(0);
    expect((h.runLog.result as { status: string }).status).toBe("escalated");
  });

  it("--gate forces a human gate even when triage recommends auto", async () => {
    const h = makeHarness();
    // triage (samplePlan) recommends auto; --gate must still engage the gate.
    const { exitCode } = await runCommand({ task: "auto but gated", gate: true }, h.deps);

    expect(exitCode).toBe(0);
    expect(h.gateCalls).toBe(1);
  });

  it("does NOT engage the gate when triage says auto and no --gate", async () => {
    const h = makeHarness();
    await runCommand({ task: "auto ship" }, h.deps);
    expect(h.gateCalls).toBe(0);
  });

  it("clean intake cancellation exits 1 without shipping", async () => {
    const { IntakeCancelledError } = await import("../src/pipeline/intake.js");
    const h = makeHarness({
      runIntake: async () => {
        throw new IntakeCancelledError();
      },
    });
    const { exitCode } = await runCommand({ task: "cancel me" }, h.deps);
    expect(exitCode).toBe(1);
    expect(h.pushCalls).toHaveLength(0);
    expect(h.stdout.join("")).toContain("cancelled");
  });
});

describe("runCommand judgment-cost accounting (claude-cli-style priced generate)", () => {
  const fakeUsage: LanguageModelUsage = {
    inputTokens: 1,
    outputTokens: 1,
    totalTokens: 2,
    inputTokenDetails: { noCacheTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0 },
    outputTokenDetails: { textTokens: 1, reasoningTokens: 0 },
  };

  it("feeds intake+triage into the loop budget and adds review+commit to the final total", async () => {
    // Every judgment structured call is priced at $0.10; the commit-message text
    // call at $0.05. Intake + triage (before the loop) must seed extraCostUsd;
    // review (in the loop) + commit (after) must land in the final total.
    const pricedGenerate: GenerateFn = async () => ({
      object: {} as never,
      usage: fakeUsage,
      costUsd: 0.1,
    });

    let capturedExtra: number | undefined;

    const h = makeHarness({
      generate: pricedGenerate,
      // intake/triage/review each actually call the injected generate so the tap
      // accumulates real cost.
      runIntake: async (_task, opts) => {
        await opts.generate?.({ modelSpec: opts.modelSpec, schema: z.object({}), prompt: "x" });
        return sampleSpec;
      },
      runTriage: async (_spec, opts) => {
        await opts.generate?.({ modelSpec: opts.modelSpec, schema: z.object({}), prompt: "x" });
        return samplePlan;
      },
      runReview: async (args) => {
        await args.generate?.({ modelSpec: args.modelSpec, schema: z.object({}), prompt: "x" });
        return passingVerdict();
      },
      // Real loop so extraCostUsd is applied and review is invoked; capture the
      // seed it received.
      runLoop: async (args: RunLoopArgs) => {
        capturedExtra = args.extraCostUsd;
        return realRunLoop(args);
      },
      makeDevAgent: () => ({ run: async () => devOk({ costUsd: 1 }) }),
      runChecks: async () => checksPass(),
      computeDiff: async () => cleanDiff(),
      commitAll: async () => true,
      // Priced commit-message text call.
      generateText: async () => ({ text: "feat: task title", usage: fakeUsage, costUsd: 0.05 }),
    });

    const { exitCode } = await runCommand({ task: "priced task" }, h.deps);

    expect(exitCode).toBe(0);
    // intake ($0.10) + triage ($0.10) seed the loop.
    expect(capturedExtra).toBeCloseTo(0.2, 6);

    // Final total = dev ($1.00) + all judgment ($0.10*3 + $0.05 = $0.35) = $1.35.
    const result = h.runLog.result as { costUsd: number; judgmentCostUsd: number };
    expect(result.judgmentCostUsd).toBeCloseTo(0.35, 6);
    expect(result.costUsd).toBeCloseTo(1.35, 6);

    // Printed line shows the priced breakdown, not the unpriced caveat.
    const printed = h.stdout.join("");
    expect(printed).toContain("Total cost: $1.35");
    expect(printed).toContain("dev $1.00");
    expect(printed).toContain("judgment $0.35");
    expect(printed).not.toContain("unpriced");
  });
});

describe("runCommand --dry-run (real temp git repo)", () => {
  let repo: string;
  let configPath: string;

  async function git(args: string[]): Promise<{ stdout: string }> {
    const result = await execa("git", args, { cwd: repo });
    return { stdout: result.stdout };
  }

  beforeEach(async () => {
    repo = mkdtempSync(path.join(os.tmpdir(), "devloop-run-"));
    await git(["init", "-b", "main"]);
    await git(["config", "user.email", "test@example.com"]);
    await git(["config", "user.name", "Test User"]);
    runInit(repo);
    configPath = path.join(repo, CONFIG_FILENAME);
    writeFileSync(path.join(repo, "README.md"), "hello\n", "utf8");
    await git(["add", "-A"]);
    await git(["commit", "-m", "initial commit"]);
  });

  afterEach(() => {
    rmSync(repo, { recursive: true, force: true });
  });

  it("runs end-to-end with no push/PR, real branch+commit+diff+run dir, exit 0", async () => {
    const base = defaultDeps();
    const pushCalls: string[] = [];
    const prCalls: unknown[] = [];
    const out: string[] = [];
    const deps: RunCommandDeps = {
      ...base,
      push: async (_cwd, branch) => {
        pushCalls.push(branch);
      },
      createPullRequest: async (_cwd, input) => {
        prCalls.push(input);
        return "https://example.com/never";
      },
      write: (t) => out.push(t),
      writeErr: (t) => out.push(t),
    };

    const { exitCode } = await runCommand(
      { task: "Add a marker file", dryRun: true, cwd: repo, config: configPath },
      deps,
    );

    expect(exitCode).toBe(0);
    // Ship stubbed: neither the push nor the PR spy was ever called.
    expect(pushCalls).toHaveLength(0);
    expect(prCalls).toHaveLength(0);

    // The marker file is a real, committed diff on the agent branch.
    const branch = (await git(["rev-parse", "--abbrev-ref", "HEAD"])).stdout;
    expect(branch).toMatch(/^agent\//);
    const tracked = (await git(["ls-files", "devloop-dry-run.md"])).stdout;
    expect(tracked).toBe("devloop-dry-run.md");

    // Full run directory with all artifacts.
    const runsDir = path.join(repo, ".devloop", "runs");
    const runDirs = readdirSync(runsDir);
    expect(runDirs).toHaveLength(1);
    const runDir = path.join(runsDir, runDirs[0] as string);
    expect(existsSync(path.join(runDir, "spec.json"))).toBe(true);
    expect(existsSync(path.join(runDir, "plan.json"))).toBe(true);
    expect(existsSync(path.join(runDir, "events.jsonl"))).toBe(true);
    expect(existsSync(path.join(runDir, "iteration-1", "dev-result.json"))).toBe(true);
    expect(existsSync(path.join(runDir, "iteration-1", "checks.txt"))).toBe(true);
    expect(existsSync(path.join(runDir, "iteration-1", "verdict.json"))).toBe(true);

    const result = JSON.parse(readFileSync(path.join(runDir, "result.json"), "utf8")) as {
      status: string;
    };
    expect(result.status).toBe("dry-run-shipped");

    const output = out.join("");
    expect(output).toContain("[dry-run] would run: git push -u origin");
    expect(output).toContain("[dry-run] would run: gh pr create");
    expect(output).toContain("Total dev cost:");
    expect(output).toContain("Cleanup when done: git checkout main");
  });
});
