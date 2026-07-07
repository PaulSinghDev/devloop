import { describe, expect, it } from "vitest";
import { confirmHumanGate } from "../src/pipeline/gate.js";
import type { ReviewVerdict } from "../src/schemas.js";
import type { DiffSummary } from "../src/ship/types.js";

const diff: DiffSummary = {
  diffText: "diff",
  changedFiles: ["src/a.ts", "src/b.ts"],
  insertions: 12,
  deletions: 4,
  totalLines: 16,
};

const verdict: ReviewVerdict = {
  summary: "Ready to ship with minor nits",
  issues: [
    { severity: "minor", file: "src/a.ts", description: "prefer const", requiredChange: "use const" },
  ],
};

function capture() {
  const chunks: string[] = [];
  return { write: (t: string) => void chunks.push(t), text: () => chunks.join("") };
}

describe("confirmHumanGate", () => {
  it("returns true when the operator accepts", async () => {
    const out = capture();
    const result = await confirmHumanGate({
      diff,
      verdict,
      totalCostUsd: 3.5,
      gateReasons: ["Protected path changed: src/a.ts"],
      confirm: async () => true,
      write: out.write,
    });
    expect(result).toBe(true);
  });

  it("returns false when the operator declines", async () => {
    const result = await confirmHumanGate({
      diff,
      verdict,
      totalCostUsd: 0,
      gateReasons: [],
      confirm: async () => false,
      write: () => {},
    });
    expect(result).toBe(false);
  });

  it("returns false when the prompt is cancelled (confirm resolves false)", async () => {
    // The default confirm maps a clack cancel to false; a stub models that here.
    const result = await confirmHumanGate({
      diff,
      verdict,
      totalCostUsd: 0,
      gateReasons: [],
      confirm: async () => false,
      write: () => {},
    });
    expect(result).toBe(false);
  });

  it("prints the diff stat, gate reasons, summary, minor issues, and cost", async () => {
    const out = capture();
    await confirmHumanGate({
      diff,
      verdict,
      totalCostUsd: 3.5,
      gateReasons: ["Protected path changed: src/a.ts"],
      confirm: async () => true,
      write: out.write,
    });
    const printed = out.text();
    expect(printed).toContain("2 file(s)");
    expect(printed).toContain("+12 / -4");
    expect(printed).toContain("16 lines");
    expect(printed).toContain("Protected path changed: src/a.ts");
    expect(printed).toContain("Ready to ship with minor nits");
    expect(printed).toContain("prefer const");
    expect(printed).toContain("$3.50");
  });
});
