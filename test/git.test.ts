import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { execa } from "execa";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  assertBinaryAvailable,
  assertCleanWorkingTree,
  commitAll,
  computeDiff,
  createBranch,
  currentBranch,
  makeBranchName,
} from "../src/ship/git.js";

let repo: string;

/** Run git in the temp repo (real git; never touches this project's repo). */
async function git(args: string[], cwd = repo): Promise<void> {
  await execa("git", args, { cwd });
}

function write(file: string, content: string): void {
  writeFileSync(path.join(repo, file), content, "utf8");
}

beforeEach(async () => {
  repo = mkdtempSync(path.join(os.tmpdir(), "devloop-git-"));
  await git(["init", "-b", "main"]);
  await git(["config", "user.email", "test@example.com"]);
  await git(["config", "user.name", "Test User"]);
  write("README.md", "hello\n");
  await git(["add", "-A"]);
  await git(["commit", "-m", "initial commit"]);
});

afterEach(() => {
  rmSync(repo, { recursive: true, force: true });
});

describe("assertCleanWorkingTree", () => {
  it("passes on a clean tree", async () => {
    await expect(assertCleanWorkingTree(repo)).resolves.toBeUndefined();
  });

  it("throws when the tree is dirty", async () => {
    write("README.md", "changed\n");
    await expect(assertCleanWorkingTree(repo)).rejects.toThrow(/not clean/i);
  });

  it("throws on an untracked file", async () => {
    write("new.txt", "untracked\n");
    await expect(assertCleanWorkingTree(repo)).rejects.toThrow(/not clean/i);
  });
});

describe("assertBinaryAvailable", () => {
  it("passes for an installed binary", async () => {
    await expect(assertBinaryAvailable("node", "Install Node.")).resolves.toBeUndefined();
  });

  it("throws an actionable error for a missing binary", async () => {
    await expect(
      assertBinaryAvailable("definitely-not-a-real-binary-xyz", "Please install it."),
    ).rejects.toThrow(/Please install it\./);
  });
});

describe("makeBranchName", () => {
  it("produces <prefix><kebab-slug>-<shortid>", () => {
    const name = makeBranchName("agent/", "Add a Cool Feature!");
    expect(name).toMatch(/^agent\/add-a-cool-feature-[0-9a-f]{6}$/);
  });

  it("is unique across calls", () => {
    const a = makeBranchName("agent/", "same title");
    const b = makeBranchName("agent/", "same title");
    expect(a).not.toBe(b);
  });
});

describe("createBranch / currentBranch", () => {
  it("creates a branch from the base and checks it out", async () => {
    await createBranch(repo, "agent/work-abc123", "main");
    expect(await currentBranch(repo)).toBe("agent/work-abc123");
  });

  it("throws an actionable error when the base is missing", async () => {
    await expect(createBranch(repo, "agent/x", "no-such-base")).rejects.toThrow(
      /base branch exists/i,
    );
  });
});

describe("commitAll", () => {
  it("commits staged changes and returns true", async () => {
    write("file.txt", "content\n");
    const committed = await commitAll(repo, "add file.txt");
    expect(committed).toBe(true);
    expect(await currentBranch(repo)).toBe("main");
  });

  it("returns false when there is nothing to commit", async () => {
    const committed = await commitAll(repo, "no-op commit");
    expect(committed).toBe(false);
  });
});

describe("computeDiff", () => {
  it("reports changed files and correct line counts against a base", async () => {
    await createBranch(repo, "agent/change", "main");
    write("added.txt", "line1\nline2\nline3\n");
    write("README.md", "hello\nworld\n");
    await commitAll(repo, "make changes");

    const diff = await computeDiff(repo, "main");
    expect(diff.changedFiles.sort()).toEqual(["README.md", "added.txt"]);
    // added.txt: +3 ; README.md: +1 (appended "world")
    expect(diff.insertions).toBe(4);
    expect(diff.deletions).toBe(0);
    expect(diff.totalLines).toBe(4);
    expect(diff.diffText).toContain("added.txt");
    expect(diff.diffText).toContain("+line1");
  });

  it("returns an empty summary when base and HEAD match", async () => {
    await createBranch(repo, "agent/empty", "main");
    const diff = await computeDiff(repo, "main");
    expect(diff.changedFiles).toEqual([]);
    expect(diff.totalLines).toBe(0);
  });
});
