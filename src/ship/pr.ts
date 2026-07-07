import { defaultExec } from "../exec/default-exec.js";
import type { ExecFn } from "../exec/types.js";
import type { PullRequestInput } from "./types.js";

/**
 * Thrown when `gh pr create` fails. Carries a DISPLAY-ONLY representation of the
 * command the user can run by hand — it is never executed by devloop.
 */
export class PullRequestError extends Error {
  /** A human-readable "run this manually" command. For display only. */
  readonly manualCommand: string;

  constructor(message: string, manualCommand: string) {
    super(message);
    this.name = "PullRequestError";
    this.manualCommand = manualCommand;
  }
}

/**
 * Render an argv as a single copy-pasteable command line. This output is for
 * HUMAN DISPLAY ONLY and is never fed back into a shell by devloop — quoting
 * here is presentational, not a security boundary.
 */
function renderManualCommand(file: string, args: readonly string[]): string {
  const quote = (part: string): string =>
    /^[A-Za-z0-9_./:@=-]+$/.test(part) ? part : `'${part.replace(/'/g, "'\\''")}'`;
  return [file, ...args].map(quote).join(" ");
}

/**
 * Open a pull request via `gh pr create`, in execa ARRAY form (title and body
 * are single argv elements, never shell-interpreted).
 *
 * @param cwd - The repository root.
 * @param input - The PR title, body, and base branch.
 * @param exec - Injectable executor (defaults to execa-backed).
 * @returns The created PR's URL (trimmed stdout).
 * @throws {PullRequestError} On failure, carrying a manual-command string.
 */
export async function createPullRequest(
  cwd: string,
  input: PullRequestInput,
  exec: ExecFn = defaultExec,
): Promise<string> {
  const args = [
    "pr",
    "create",
    "--title",
    input.title,
    "--body",
    input.body,
    "--base",
    input.base,
  ];
  const result = await exec("gh", args, { cwd, reject: false, all: true });
  if ((result.exitCode ?? 1) !== 0) {
    const manualCommand = renderManualCommand("gh", args);
    const detail = (result.all ?? result.stderr ?? result.stdout ?? "").trim();
    const exitLabel = result.exitCode === undefined ? "a signal" : `exit ${result.exitCode}`;
    throw new PullRequestError(
      `\`gh pr create\` failed (${exitLabel})${detail ? `: ${detail}` : ""}. ` +
        `You can open the PR manually (this command is NOT run automatically):\n  ${manualCommand}`,
      manualCommand,
    );
  }
  return result.stdout.trim();
}
