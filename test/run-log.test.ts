import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { RunLog, slugify, timestamp } from "../src/run-log.js";

let tmp: string;

beforeEach(() => {
  tmp = mkdtempSync(path.join(os.tmpdir(), "devloop-runlog-"));
});

afterEach(() => {
  rmSync(tmp, { recursive: true, force: true });
});

describe("slugify", () => {
  it("kebab-cases and truncates to ~40 chars", () => {
    const slug = slugify("Add a Really Long Feature Title That Exceeds The Limit!!");
    expect(slug).toMatch(/^[a-z0-9-]+$/);
    expect(slug.length).toBeLessThanOrEqual(40);
    expect(slug.endsWith("-")).toBe(false);
  });

  it("falls back to 'run' for empty input", () => {
    expect(slugify("!!!")).toBe("run");
  });
});

describe("timestamp", () => {
  it("is sortable and filesystem-safe", () => {
    const ts = timestamp(new Date("2026-07-07T10:30:00.000Z"));
    expect(ts).toBe("2026-07-07T10-30-00");
  });
});

describe("RunLog", () => {
  it("creates the run directory under .devloop/runs", () => {
    const log = RunLog.create(tmp, "My Task", new Date("2026-07-07T10:30:00Z"));
    expect(existsSync(log.dir)).toBe(true);
    expect(log.dir).toContain(path.join(".devloop", "runs"));
    expect(path.basename(log.dir)).toBe("2026-07-07T10-30-00-my-task");
  });

  it("appends parseable JSON lines to events.jsonl", () => {
    const log = RunLog.create(tmp, "task");
    log.event("started", { foo: 1 });
    log.event("finished", { ok: true });
    const raw = readFileSync(path.join(log.dir, "events.jsonl"), "utf8");
    const lines = raw.trim().split("\n");
    expect(lines).toHaveLength(2);
    for (const line of lines) {
      const parsed = JSON.parse(line);
      expect(typeof parsed.ts).toBe("string");
      expect(typeof parsed.event).toBe("string");
      expect("data" in parsed).toBe(true);
    }
    expect(JSON.parse(lines[0]!).event).toBe("started");
    expect(JSON.parse(lines[1]!).data).toEqual({ ok: true });
  });

  it("writes spec/plan/result as pretty JSON at the root", () => {
    const log = RunLog.create(tmp, "task");
    log.writeSpec({ title: "t" });
    log.writePlan({ autonomy: "auto" });
    log.writeResult({ ok: true });
    expect(JSON.parse(readFileSync(path.join(log.dir, "spec.json"), "utf8")).title).toBe("t");
    expect(JSON.parse(readFileSync(path.join(log.dir, "plan.json"), "utf8")).autonomy).toBe("auto");
    expect(JSON.parse(readFileSync(path.join(log.dir, "result.json"), "utf8")).ok).toBe(true);
    expect(readFileSync(path.join(log.dir, "spec.json"), "utf8")).toContain("\n  ");
  });

  it("writes per-iteration files into iteration-<n>/", () => {
    const log = RunLog.create(tmp, "task");
    log.writeIterationFile(1, "dev-result.json", { ok: false });
    log.writeIterationFile(1, "checks.txt", "typecheck: pass\n");
    log.writeIterationFile(2, "verdict.json", { summary: "s", issues: [] });
    expect(
      JSON.parse(readFileSync(path.join(log.dir, "iteration-1", "dev-result.json"), "utf8")).ok,
    ).toBe(false);
    expect(readFileSync(path.join(log.dir, "iteration-1", "checks.txt"), "utf8")).toContain(
      "typecheck: pass",
    );
    expect(existsSync(path.join(log.dir, "iteration-2", "verdict.json"))).toBe(true);
  });

  it("writes HANDOFF.md at the root", () => {
    const log = RunLog.create(tmp, "task");
    log.writeHandoff("# Handoff\n");
    expect(readFileSync(path.join(log.dir, "HANDOFF.md"), "utf8")).toBe("# Handoff\n");
  });
});
