import { describe, expect, it } from "vitest";
import { createPullRequest, PullRequestError } from "../src/ship/pr.js";
import type { ExecFn, ExecOptions, ExecResult } from "../src/exec/types.js";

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

describe("createPullRequest", () => {
  it("invokes gh in array form and returns the PR URL", async () => {
    const url = "https://github.com/owner/repo/pull/42";
    const { exec, calls } = stubExec(makeResult({ stdout: `${url}\n` }));

    const result = await createPullRequest(
      "/repo",
      {
        title: "My title; with $pecial chars",
        body: "Body\nwith newlines and `backticks`",
        base: "main",
      },
      exec,
    );

    expect(result).toBe(url);
    expect(calls).toHaveLength(1);
    const call = calls[0]!;
    expect(call.file).toBe("gh");
    expect(call.args).toEqual([
      "pr",
      "create",
      "--title",
      "My title; with $pecial chars",
      "--body",
      "Body\nwith newlines and `backticks`",
      "--base",
      "main",
    ]);
    // No shell interpretation.
    expect(call.options?.shell).toBeUndefined();
    expect(call.options?.cwd).toBe("/repo");
  });

  it("throws a PullRequestError carrying a manual command on failure", async () => {
    const { exec } = stubExec(
      makeResult({ exitCode: 1, failed: true, stderr: "gh: not authenticated" }),
    );

    await expect(
      createPullRequest("/repo", { title: "T", body: "B", base: "main" }, exec),
    ).rejects.toBeInstanceOf(PullRequestError);

    try {
      await createPullRequest("/repo", { title: "T", body: "B", base: "main" }, exec);
      expect.unreachable("should have thrown");
    } catch (error) {
      expect(error).toBeInstanceOf(PullRequestError);
      const prError = error as PullRequestError;
      expect(prError.manualCommand).toContain("gh pr create");
      expect(prError.manualCommand).toContain("--title");
      expect(prError.message).toContain("not authenticated");
      expect(prError.message).toMatch(/NOT run automatically/i);
    }
  });
});
