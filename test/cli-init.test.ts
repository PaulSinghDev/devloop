import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ensureGitignore, runInit } from "../src/cli.js";
import { CONFIG_FILENAME, loadConfig } from "../src/config.js";

let tmp: string;

beforeEach(() => {
  tmp = mkdtempSync(path.join(os.tmpdir(), "devloop-init-"));
});

afterEach(() => {
  rmSync(tmp, { recursive: true, force: true });
});

describe("runInit", () => {
  it("writes a config that parses through loadConfig", () => {
    const { configPath, created } = runInit(tmp);
    expect(created).toBe(true);
    expect(configPath).toBe(path.join(tmp, CONFIG_FILENAME));
    const config = loadConfig(configPath);
    expect(config.baseBranch).toBe("main");
    expect(config.claude.maxBudgetUsd).toBe(5);
  });

  it("adds .devloop/ to a fresh .gitignore", () => {
    runInit(tmp);
    const gitignore = readFileSync(path.join(tmp, ".gitignore"), "utf8");
    expect(gitignore).toContain(".devloop/");
  });

  it("refuses to overwrite an existing config and leaves it untouched", () => {
    const configPath = path.join(tmp, CONFIG_FILENAME);
    writeFileSync(configPath, '{ "baseBranch": "custom" }', "utf8");
    expect(() => runInit(tmp)).toThrow(/already exists/);
    expect(readFileSync(configPath, "utf8")).toBe('{ "baseBranch": "custom" }');
  });
});

describe("ensureGitignore", () => {
  it("does not duplicate an existing entry", () => {
    const gitignorePath = path.join(tmp, ".gitignore");
    writeFileSync(gitignorePath, "node_modules/\n.devloop/\n", "utf8");
    ensureGitignore(tmp);
    const contents = readFileSync(gitignorePath, "utf8");
    expect(contents.match(/\.devloop\//g)).toHaveLength(1);
  });

  it("creates .gitignore when absent", () => {
    ensureGitignore(tmp);
    expect(existsSync(path.join(tmp, ".gitignore"))).toBe(true);
  });

  it("appends a newline when the file lacks a trailing one", () => {
    const gitignorePath = path.join(tmp, ".gitignore");
    writeFileSync(gitignorePath, "node_modules/", "utf8");
    ensureGitignore(tmp);
    expect(readFileSync(gitignorePath, "utf8")).toBe("node_modules/\n.devloop/\n");
  });
});
