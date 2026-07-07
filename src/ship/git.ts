import { randomBytes } from "node:crypto";
import { defaultExec } from "../exec/default-exec.js";
import type { ExecFn, ExecResult } from "../exec/types.js";
import { slugify } from "../run-log.js";
import type { DiffSummary } from "./types.js";

/**
 * Every git command in this module is invoked in execa's ARRAY form: a fixed
 * `"git"` binary plus an argv array whose elements are never shell-interpreted.
 * This is the orchestrator's own trusted control flow — no LLM output is ever
 * concatenated into a command string.
 */

/** Run a git subcommand, capturing output without rejecting on non-zero exit. */
async function git(exec: ExecFn, cwd: string, args: string[]): Promise<ExecResult> {
  return exec("git", args, { cwd, reject: false, all: true });
}

/** Best-effort tail of a result's output for inclusion in error messages. */
function outputTail(result: ExecResult): string {
  return (result.all ?? result.stderr ?? result.stdout ?? "").trim();
}

/** Whether a git result exited cleanly (exit code 0). */
function ok(result: ExecResult): boolean {
  return (result.exitCode ?? 1) === 0;
}

/**
 * Assert the working tree is clean (no staged, unstaged, or untracked changes).
 *
 * @param cwd - The repository root.
 * @param exec - Injectable executor (defaults to execa-backed).
 * @throws If `git status` fails, or if the working tree has any changes.
 */
export async function assertCleanWorkingTree(
  cwd: string,
  exec: ExecFn = defaultExec,
): Promise<void> {
  const result = await git(exec, cwd, ["status", "--porcelain"]);
  if (!ok(result)) {
    throw new Error(`Failed to inspect the working tree in ${cwd}: ${outputTail(result)}`);
  }
  if (result.stdout.trim().length > 0) {
    throw new Error(
      "Working tree is not clean. Commit or stash your changes before running devloop.",
    );
  }
}

/**
 * Assert an external binary is installed and runnable (via `<name> --version`).
 *
 * @param name - The binary name (e.g. `"claude"`, `"gh"`).
 * @param installHint - Actionable guidance shown when the binary is missing.
 * @param exec - Injectable executor (defaults to execa-backed).
 * @throws With an actionable message if the binary cannot be run.
 */
export async function assertBinaryAvailable(
  name: string,
  installHint: string,
  exec: ExecFn = defaultExec,
): Promise<void> {
  let result: ExecResult;
  try {
    result = await exec(name, ["--version"], { reject: false, all: true });
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(
      `Required binary "${name}" could not be run (${detail}). ${installHint}`,
    );
  }
  if (result.failed || !ok(result)) {
    throw new Error(
      `Required binary "${name}" was not found or is not runnable. ${installHint}`,
    );
  }
}

/** Generate ~6 hex characters of randomness for branch-name uniqueness. */
function shortId(): string {
  return randomBytes(3).toString("hex");
}

/**
 * Build a branch name of the form `<prefix><kebab-slug>-<shortid>`.
 *
 * @param prefix - The configured branch prefix (e.g. `"agent/"`).
 * @param title - A human title to slugify.
 * @returns A collision-resistant branch name.
 */
export function makeBranchName(prefix: string, title: string): string {
  return `${prefix}${slugify(title)}-${shortId()}`;
}

/**
 * Create and check out `branch` starting from `baseBranch`.
 *
 * @param cwd - The repository root.
 * @param branch - The new branch name.
 * @param baseBranch - The base ref to branch from.
 * @param exec - Injectable executor (defaults to execa-backed).
 * @throws With an actionable message if creation fails (e.g. base missing).
 */
export async function createBranch(
  cwd: string,
  branch: string,
  baseBranch: string,
  exec: ExecFn = defaultExec,
): Promise<void> {
  const result = await git(exec, cwd, ["checkout", "-b", branch, baseBranch]);
  if (!ok(result)) {
    throw new Error(
      `Failed to create branch "${branch}" from base "${baseBranch}". ` +
        `Ensure the base branch exists locally (e.g. \`git fetch\`). git said: ${outputTail(result)}`,
    );
  }
}

/**
 * Return the name of the currently checked-out branch.
 *
 * @param cwd - The repository root.
 * @param exec - Injectable executor (defaults to execa-backed).
 * @returns The current branch name.
 * @throws If the current branch cannot be determined.
 */
export async function currentBranch(
  cwd: string,
  exec: ExecFn = defaultExec,
): Promise<string> {
  const result = await git(exec, cwd, ["rev-parse", "--abbrev-ref", "HEAD"]);
  if (!ok(result)) {
    throw new Error(`Failed to determine the current branch in ${cwd}: ${outputTail(result)}`);
  }
  return result.stdout.trim();
}

/**
 * Stage all changes and commit them. The message is passed as a single argv
 * element (never shell-interpreted).
 *
 * @param cwd - The repository root.
 * @param message - The commit message.
 * @param exec - Injectable executor (defaults to execa-backed).
 * @returns `true` if a commit was created, `false` if there was nothing to commit.
 * @throws If `git add` fails, or `git commit` fails for a reason other than an
 *   empty index.
 */
export async function commitAll(
  cwd: string,
  message: string,
  exec: ExecFn = defaultExec,
): Promise<boolean> {
  const add = await git(exec, cwd, ["add", "-A"]);
  if (!ok(add)) {
    throw new Error(`\`git add -A\` failed in ${cwd}: ${outputTail(add)}`);
  }
  const commit = await git(exec, cwd, ["commit", "-m", message]);
  if (ok(commit)) {
    return true;
  }
  const combined = `${commit.stdout}\n${commit.stderr}`.toLowerCase();
  if (
    combined.includes("nothing to commit") ||
    combined.includes("nothing added to commit") ||
    combined.includes("no changes added to commit")
  ) {
    return false;
  }
  throw new Error(`\`git commit\` failed in ${cwd}: ${outputTail(commit)}`);
}

/** Sum the numeric columns of a `git diff --numstat` line (binary rows use `-`). */
function accumulateNumstat(text: string): { insertions: number; deletions: number } {
  let insertions = 0;
  let deletions = 0;
  for (const rawLine of text.split("\n")) {
    const line = rawLine.trim();
    if (line.length === 0) continue;
    const [added, removed] = line.split("\t");
    const addedCount = Number.parseInt(added ?? "", 10);
    const removedCount = Number.parseInt(removed ?? "", 10);
    if (Number.isFinite(addedCount)) insertions += addedCount;
    if (Number.isFinite(removedCount)) deletions += removedCount;
  }
  return { insertions, deletions };
}

/**
 * Compute the diff between `base` and HEAD (three-dot / merge-base semantics).
 *
 * @param cwd - The repository root.
 * @param base - The base ref to diff against.
 * @param exec - Injectable executor (defaults to execa-backed).
 * @returns A {@link DiffSummary} with text, changed files, and line counts.
 * @throws If any of the underlying git diff invocations fail.
 */
export async function computeDiff(
  cwd: string,
  base: string,
  exec: ExecFn = defaultExec,
): Promise<DiffSummary> {
  const range = `${base}...HEAD`;
  const diff = await git(exec, cwd, ["diff", range]);
  const names = await git(exec, cwd, ["diff", "--name-only", range]);
  const numstat = await git(exec, cwd, ["diff", "--numstat", range]);
  for (const [result, label] of [
    [diff, "git diff"],
    [names, "git diff --name-only"],
    [numstat, "git diff --numstat"],
  ] as const) {
    if (!ok(result)) {
      throw new Error(`\`${label} ${range}\` failed in ${cwd}: ${outputTail(result)}`);
    }
  }

  const changedFiles = names.stdout
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  const { insertions, deletions } = accumulateNumstat(numstat.stdout);

  return {
    diffText: diff.stdout,
    changedFiles,
    insertions,
    deletions,
    totalLines: insertions + deletions,
  };
}

/**
 * Push `branch` to `origin`, setting upstream. Never invoked for real in tests.
 *
 * @param cwd - The repository root.
 * @param branch - The branch to push.
 * @param exec - Injectable executor (defaults to execa-backed).
 * @throws With an actionable message if the push fails.
 */
export async function push(
  cwd: string,
  branch: string,
  exec: ExecFn = defaultExec,
): Promise<void> {
  const result = await git(exec, cwd, ["push", "-u", "origin", branch]);
  if (!ok(result)) {
    throw new Error(`Failed to push branch "${branch}" to origin: ${outputTail(result)}`);
  }
}
