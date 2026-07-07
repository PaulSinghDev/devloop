import os from "node:os";
import { describe, expect, it } from "vitest";
import { runChecks, tail } from "../src/exec/checks.js";

const cwd = os.tmpdir();

describe("runChecks", () => {
  it("passes when every check exits 0 and captures output", async () => {
    const report = await runChecks(
      [
        { name: "a", cmd: 'node -e "console.log(\'hello-a\')"' },
        { name: "b", cmd: 'node -e "console.log(\'hello-b\')"' },
      ],
      cwd,
    );
    expect(report.passed).toBe(true);
    expect(report.results).toHaveLength(2);
    expect(report.results[0]!.exitCode).toBe(0);
    expect(report.results[0]!.output).toContain("hello-a");
    expect(report.results[1]!.output).toContain("hello-b");
    expect(report.results[0]!.durationMs).toBeGreaterThanOrEqual(0);
  });

  it("fails the aggregate when any check exits non-zero and captures stderr", async () => {
    const report = await runChecks(
      [
        { name: "ok", cmd: 'node -e "process.exit(0)"' },
        { name: "boom", cmd: "node -e \"console.error('boom');process.exit(1)\"" },
      ],
      cwd,
    );
    expect(report.passed).toBe(false);
    expect(report.results[0]!.exitCode).toBe(0);
    expect(report.results[1]!.exitCode).toBe(1);
    expect(report.results[1]!.output).toContain("boom");
  });

  it("runs checks sequentially in declaration order", async () => {
    const order: string[] = [];
    await runChecks(
      [
        { name: "first", cmd: "true" },
        { name: "second", cmd: "true" },
        { name: "third", cmd: "true" },
      ],
      cwd,
      {
        exec: async (file, _args, _options) => {
          order.push(file);
          return {
            exitCode: 0,
            timedOut: false,
            failed: false,
            stdout: "",
            stderr: "",
            all: "",
          };
        },
      },
    );
    expect(order).toEqual(["true", "true", "true"]);
    expect(order).toHaveLength(3);
  });

  it("treats a check that cannot spawn as a failed check, not a crash", async () => {
    const report = await runChecks([{ name: "explode", cmd: "whatever" }], cwd, {
      exec: async () => {
        throw new Error("spawn ENOENT");
      },
    });
    expect(report.passed).toBe(false);
    expect(report.results[0]!.exitCode).toBe(1);
    expect(report.results[0]!.output).toContain("spawn ENOENT");
  });

  it("bounds stored output to the configured cap", async () => {
    const big = "x".repeat(50_000);
    const report = await runChecks([{ name: "big", cmd: "big" }], cwd, {
      maxOutputBytes: 1024,
      exec: async () => ({
        exitCode: 0,
        timedOut: false,
        failed: false,
        stdout: big,
        stderr: "",
        all: big,
      }),
    });
    expect(report.results[0]!.output.length).toBeLessThan(2000);
    expect(report.results[0]!.output).toContain("truncated");
  });
});

describe("tail", () => {
  it("returns the whole string when under the limit", () => {
    expect(tail("short", 8)).toBe("short");
  });

  it("returns only the trailing bytes when over the limit", () => {
    const text = "a".repeat(1000) + "END";
    const result = tail(text, 0.001); // ~1 byte window
    expect(result.length).toBeLessThan(text.length);
    expect(text.endsWith(result)).toBe(true);
  });
});
