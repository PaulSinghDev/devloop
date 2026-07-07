import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  CONFIG_FILENAME,
  DEFAULT_CONFIG_JSONC,
  loadConfig,
  parseConfig,
} from "../src/config.js";

let tmp: string;

beforeEach(() => {
  tmp = mkdtempSync(path.join(os.tmpdir(), "devloop-config-"));
});

afterEach(() => {
  rmSync(tmp, { recursive: true, force: true });
});

function writeConfig(text: string): string {
  const file = path.join(tmp, CONFIG_FILENAME);
  writeFileSync(file, text, "utf8");
  return file;
}

describe("loadConfig", () => {
  it("applies defaults for a minimal config", () => {
    const file = writeConfig("{}");
    const config = loadConfig(file);
    expect(config.baseBranch).toBe("main");
    expect(config.branchPrefix).toBe("agent/");
    expect(config.models.intake).toBe("claude-cli:claude-sonnet-4-6");
    expect(config.models.triage).toBe("claude-cli:claude-opus-4-8");
    expect(config.models.review).toBe("claude-cli:claude-opus-4-8");
    expect(config.models.devDefault).toBe("claude-sonnet-4-6");
    expect(config.models.devEscalation).toBe("claude-opus-4-8");
    expect(config.claude.maxBudgetUsd).toBe(5);
    expect(config.checks).toHaveLength(3);
    expect(config.guardrails.dependencyChangesRequireGate).toBe(true);
    expect(config.loop.maxIterations).toBe(3);
  });

  it("accepts commented JSON (JSONC)", () => {
    const file = writeConfig(`{
      // a comment
      "baseBranch": "develop"
    }`);
    const config = loadConfig(file);
    expect(config.baseBranch).toBe("develop");
  });

  it("rejects invalid types with a useful field-naming error", () => {
    const file = writeConfig('{ "loop": { "maxIterations": "lots" } }');
    expect(() => loadConfig(file)).toThrow(/maxIterations/);
  });

  it("throws an actionable error mentioning `devloop init` when missing", () => {
    const missing = path.join(tmp, "does-not-exist.json");
    expect(() => loadConfig(missing)).toThrow(/devloop init/);
  });
});

describe("DEFAULT_CONFIG_JSONC", () => {
  it("round-trips through the loader's parse path", () => {
    const config = parseConfig(DEFAULT_CONFIG_JSONC, "default");
    expect(config.baseBranch).toBe("main");
    expect(config.models.intake).toBe("claude-cli:claude-sonnet-4-6");
    expect(config.models.triage).toBe("claude-cli:claude-opus-4-8");
    expect(config.models.review).toBe("claude-cli:claude-opus-4-8");
    expect(config.models.devEscalation).toBe("claude-opus-4-8");
    expect(config.claude.maxBudgetUsd).toBe(5);
    expect(config.guardrails.protectedPaths).toContain("**/auth/**");
  });

  it("round-trips when written to disk and loaded", () => {
    const file = writeConfig(DEFAULT_CONFIG_JSONC);
    const config = loadConfig(file);
    expect(config.loop.budgetUsd).toBe(10);
  });
});
