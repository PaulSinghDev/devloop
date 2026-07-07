import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { ClaudeConfig } from "../src/config.js";
import { ClaudeCodeAgent } from "../src/exec/claude-code.js";
import type { DevRunInput } from "../src/exec/dev-agent.js";
import type { ExecFn, ExecOptions, ExecResult } from "../src/exec/types.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const fixture = readFileSync(path.join(here, "fixtures", "claude-result.json"), "utf8");

const config = ClaudeConfig.parse({});

function baseInput(overrides: Partial<DevRunInput> = {}): DevRunInput {
  return {
    brief: "Implement the widget",
    cwd: "/repo",
    model: "claude-sonnet-4-6",
    timeoutMs: 60_000,
    ...overrides,
  };
}

function makeResult(overrides: Partial<ExecResult> = {}): ExecResult {
  return {
    exitCode: 0,
    timedOut: false,
    failed: false,
    stdout: "",
    stderr: "",
    all: undefined,
    ...overrides,
  };
}

/** A recording stub exec that returns a fixed result. */
function stubExec(result: ExecResult): {
  exec: ExecFn;
  calls: { file: string; args: readonly string[]; options?: ExecOptions }[];
} {
  const calls: { file: string; args: readonly string[]; options?: ExecOptions }[] = [];
  const exec: ExecFn = async (file, args = [], options) => {
    calls.push({ file, args, options });
    return result;
  };
  return { exec, calls };
}

describe("ClaudeCodeAgent argv construction", () => {
  it("builds the expected argv with the brief as a single element and no --bare", async () => {
    const { exec, calls } = stubExec(makeResult({ stdout: fixture }));
    const agent = new ClaudeCodeAgent(config, { exec });
    await agent.run(baseInput({ brief: "brief with spaces and \"quotes\"" }));

    expect(calls).toHaveLength(1);
    const call = calls[0]!;
    expect(call.file).toBe("claude");
    const { args } = call;

    // Brief is a single argv element following -p.
    const pIndex = args.indexOf("-p");
    expect(pIndex).toBeGreaterThanOrEqual(0);
    expect(args[pIndex + 1]).toBe("brief with spaces and \"quotes\"");

    // Fixed flags present.
    expect(args).toContain("--output-format");
    expect(args[args.indexOf("--output-format") + 1]).toBe("json");
    expect(args[args.indexOf("--model") + 1]).toBe("claude-sonnet-4-6");
    expect(args[args.indexOf("--permission-mode") + 1]).toBe(config.permissionMode);

    // allowedTools + maxBudgetUsd come from config.
    for (const tool of config.allowedTools) {
      expect(args).toContain(tool);
    }
    expect(args[args.indexOf("--max-budget-usd") + 1]).toBe(String(config.maxBudgetUsd));

    // --bare must be ABSENT; --resume absent without a token.
    expect(args).not.toContain("--bare");
    expect(args).not.toContain("--resume");

    // Timeout is wired to kill the child.
    expect(call.options?.timeout).toBe(60_000);
    expect(call.options?.reject).toBe(false);
  });

  it("adds --resume with the continuation token only when one is provided", async () => {
    const { exec, calls } = stubExec(makeResult({ stdout: fixture }));
    const agent = new ClaudeCodeAgent(config, { exec });
    await agent.run(baseInput({ continuationToken: "sess-123", brief: "feedback prompt" }));

    const { args } = calls[0]!;
    const resumeIndex = args.indexOf("--resume");
    expect(resumeIndex).toBeGreaterThanOrEqual(0);
    expect(args[resumeIndex + 1]).toBe("sess-123");
    // The feedback prompt is still a single -p element.
    expect(args[args.indexOf("-p") + 1]).toBe("feedback prompt");
  });

  it("honors a binary override", async () => {
    const { exec, calls } = stubExec(makeResult({ stdout: fixture }));
    const agent = new ClaudeCodeAgent(config, { exec, binary: "claude-next" });
    await agent.run(baseInput());
    expect(calls[0]!.file).toBe("claude-next");
  });
});

describe("ClaudeCodeAgent result mapping", () => {
  it("maps a successful fixture run", async () => {
    const { exec } = stubExec(makeResult({ stdout: fixture }));
    const agent = new ClaudeCodeAgent(config, { exec });
    const result = await agent.run(baseInput());

    expect(result.ok).toBe(true);
    expect(result.continuationToken).toBe("8a6843ed-f203-4e82-8221-27f4777289fa");
    expect(result.summary).toBe("OK");
    expect(result.costUsd).toBeCloseTo(0.051709, 6);
    expect(result.failureReason).toBeUndefined();
    expect((result.raw as { session_id: string }).session_id).toBe(
      "8a6843ed-f203-4e82-8221-27f4777289fa",
    );
  });

  it("fails with a structured reason on non-zero exit with parseable error JSON", async () => {
    const errorJson = JSON.stringify({
      type: "result",
      subtype: "error_max_budget",
      is_error: true,
      result: "Budget exceeded before completing the task",
      session_id: "abc",
    });
    const { exec } = stubExec(makeResult({ exitCode: 1, failed: true, stdout: errorJson }));
    const agent = new ClaudeCodeAgent(config, { exec });
    const result = await agent.run(baseInput());

    expect(result.ok).toBe(false);
    expect(result.failureReason).toMatch(/error_max_budget/);
    expect(result.failureReason).toMatch(/Budget exceeded/);
    // Reason is derived from output, not fabricated from the exit code.
    expect(result.failureReason).not.toMatch(/exit(ed)? 1/);
  });

  it("falls back to a stderr tail on non-zero exit with garbage stdout", async () => {
    const { exec } = stubExec(
      makeResult({
        exitCode: 2,
        failed: true,
        stdout: "not json at all {",
        stderr: "fatal: something exploded",
      }),
    );
    const agent = new ClaudeCodeAgent(config, { exec });
    const result = await agent.run(baseInput());

    expect(result.ok).toBe(false);
    expect(result.failureReason).toMatch(/something exploded/);
  });

  it("fails loudly on unparseable stdout despite a zero exit", async () => {
    const { exec } = stubExec(makeResult({ exitCode: 0, stdout: "totally not json" }));
    const agent = new ClaudeCodeAgent(config, { exec });
    const result = await agent.run(baseInput());

    expect(result.ok).toBe(false);
    expect(result.failureReason).toMatch(/could not be parsed as JSON/i);
    expect(result.raw).toBe("totally not json");
  });

  it("reports a timeout explicitly and preserves partial output", async () => {
    const { exec } = stubExec(
      makeResult({
        exitCode: undefined,
        timedOut: true,
        failed: true,
        stdout: "",
        all: "partial output before kill",
      }),
    );
    const agent = new ClaudeCodeAgent(config, { exec });
    const result = await agent.run(baseInput({ timeoutMs: 1234 }));

    expect(result.ok).toBe(false);
    expect(result.failureReason).toMatch(/timed out/i);
    expect(result.failureReason).toMatch(/1234ms/);
    expect(result.raw).toBe("partial output before kill");
  });
});
