import { describe, expect, it } from "vitest";
import type { Config } from "../src/config.js";
import { evaluateGuardrails, mergeAutonomy } from "../src/pipeline/guardrails.js";
import type { DiffSummary } from "../src/ship/types.js";

const guardrails: Config["guardrails"] = {
  protectedPaths: ["**/auth/**", "**/migrations/**", ".github/**", "**/*.tf", "**/Dockerfile"],
  maxDiffLines: 500,
  maxDiffChars: 60000,
  dependencyChangesRequireGate: true,
};

/** Build a DiffSummary from changed files, defaulting to a small, clean diff. */
function diff(partial: Partial<DiffSummary> & { changedFiles: string[] }): DiffSummary {
  const changedFiles = partial.changedFiles;
  return {
    changedFiles,
    diffText: partial.diffText ?? "small diff",
    insertions: partial.insertions ?? 10,
    deletions: partial.deletions ?? 0,
    totalLines: partial.totalLines ?? 10,
  };
}

describe("evaluateGuardrails — protected paths", () => {
  it("gates a GitHub workflow change via .github/** with dot matching", () => {
    const result = evaluateGuardrails(diff({ changedFiles: [".github/workflows/x.yml"] }), guardrails);
    expect(result.gate).toBe(true);
    expect(result.reasons.some((r) => r.includes(".github/workflows/x.yml"))).toBe(true);
  });

  it("gates a nested auth file via **/auth/**", () => {
    const result = evaluateGuardrails(diff({ changedFiles: ["src/auth/session.ts"] }), guardrails);
    expect(result.gate).toBe(true);
    expect(result.reasons.some((r) => r.includes("src/auth/session.ts"))).toBe(true);
  });

  it("does not gate an ordinary source change", () => {
    const result = evaluateGuardrails(diff({ changedFiles: ["src/index.ts"] }), guardrails);
    expect(result.gate).toBe(false);
    expect(result.reasons).toEqual([]);
  });
});

describe("evaluateGuardrails — budgets", () => {
  it("gates when the line budget is exceeded", () => {
    const result = evaluateGuardrails(
      diff({ changedFiles: ["src/index.ts"], totalLines: 501 }),
      guardrails,
    );
    expect(result.gate).toBe(true);
    expect(result.reasons.some((r) => r.includes("line budget"))).toBe(true);
  });

  it("gates when the character budget is exceeded", () => {
    const result = evaluateGuardrails(
      diff({ changedFiles: ["src/index.ts"], diffText: "x".repeat(61000) }),
      guardrails,
    );
    expect(result.gate).toBe(true);
    expect(result.reasons.some((r) => r.includes("character budget"))).toBe(true);
  });
});

describe("evaluateGuardrails — dependency manifests", () => {
  const manifests = [
    "package.json",
    "package-lock.json",
    "npm-shrinkwrap.json",
    "yarn.lock",
    "pnpm-lock.yaml",
    "bun.lockb",
    "requirements.txt",
    "Pipfile",
    "Pipfile.lock",
    "pyproject.toml",
    "poetry.lock",
    "go.mod",
    "go.sum",
    "Cargo.toml",
    "Cargo.lock",
    "Gemfile",
    "Gemfile.lock",
  ];

  for (const manifest of manifests) {
    it(`gates a change to ${manifest} at any depth`, () => {
      const result = evaluateGuardrails(
        diff({ changedFiles: [`services/api/${manifest}`] }),
        guardrails,
      );
      expect(result.gate).toBe(true);
      expect(result.reasons.some((r) => r.includes(manifest))).toBe(true);
    });
  }

  it("does not gate manifests when dependency gating is disabled", () => {
    const result = evaluateGuardrails(diff({ changedFiles: ["package.json"] }), {
      ...guardrails,
      dependencyChangesRequireGate: false,
    });
    expect(result.gate).toBe(false);
  });
});

describe("evaluateGuardrails — multiple triggers", () => {
  it("reports every distinct trigger at once", () => {
    const result = evaluateGuardrails(
      diff({
        changedFiles: ["src/auth/x.ts", "package.json"],
        totalLines: 600,
        diffText: "y".repeat(61000),
      }),
      guardrails,
    );
    expect(result.gate).toBe(true);
    // protected path + line budget + char budget + dependency manifest.
    expect(result.reasons.length).toBeGreaterThanOrEqual(4);
  });
});

describe("mergeAutonomy — tighten only", () => {
  it("triage auto with no flags stays auto", () => {
    expect(mergeAutonomy({ triage: "auto", forceGate: false, acceptAuto: false })).toBe("auto");
  });

  it("--gate forces a human gate even when triage says auto", () => {
    expect(mergeAutonomy({ triage: "auto", forceGate: true, acceptAuto: false })).toBe("human_gate");
  });

  it("--auto cannot loosen a triage human_gate", () => {
    expect(mergeAutonomy({ triage: "human_gate", forceGate: false, acceptAuto: true })).toBe(
      "human_gate",
    );
  });

  it("triage auto ratified by --auto stays auto", () => {
    expect(mergeAutonomy({ triage: "auto", forceGate: false, acceptAuto: true })).toBe("auto");
  });

  it("a protected-path guardrail hit forces the gate even when triage said auto and --auto was passed", () => {
    const hit = evaluateGuardrails(diff({ changedFiles: ["src/auth/session.ts"] }), guardrails);
    expect(mergeAutonomy({ triage: "auto", forceGate: hit.gate, acceptAuto: true })).toBe(
      "human_gate",
    );
  });
});
