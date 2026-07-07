import { execa, type Options } from "execa";
import type { ExecFn, ExecResult } from "./types.js";

/**
 * The default {@link ExecFn}, backed by execa. Commands are always invoked in
 * execa's ARRAY form (fixed binary name + argv array) so that no argument value
 * is ever interpreted by a shell — the sole exception is the checks runner,
 * which explicitly opts in via `options.shell` for trusted user config.
 *
 * @param file - The binary to run, or (with `options.shell`) the full command.
 * @param args - The argument vector; each element is a single argv entry.
 * @param options - Narrow execution options (see {@link ExecOptions}).
 * @returns A normalized {@link ExecResult}. Never throws for non-zero exits:
 *   callers always pass `reject: false`, so failures surface as data.
 */
export const defaultExec: ExecFn = async (file, args = [], options = {}) => {
  const result = await execa(file, args, options as Options);
  return {
    exitCode: result.exitCode,
    timedOut: result.timedOut,
    failed: result.failed,
    stdout: typeof result.stdout === "string" ? result.stdout : "",
    stderr: typeof result.stderr === "string" ? result.stderr : "",
    all: typeof result.all === "string" ? result.all : undefined,
    shortMessage: result.shortMessage,
  } satisfies ExecResult;
};
