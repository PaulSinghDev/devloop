/**
 * Minimal, provider-agnostic subprocess abstraction shared by every module that
 * spawns a process (dev agent, checks, git, gh). Keeping our own narrow types
 * (rather than importing execa's generics everywhere) means callers depend only
 * on the fields we actually use, and tests can supply a plain async stub without
 * ever spawning a real binary.
 */

/** The subset of subprocess options devloop ever needs. */
export interface ExecOptions {
  /** Working directory for the subprocess. */
  cwd?: string;
  /** Wall-clock timeout in milliseconds; on expiry the subprocess is killed. */
  timeout?: number;
  /** When `false`, a non-zero exit resolves (does not reject) with the result. */
  reject?: boolean;
  /** When `true`, interleaved stdout+stderr is available on `all`. */
  all?: boolean;
  /**
   * When `true`, the command is interpreted by a shell. Only ever set for the
   * trusted checks runner (see `src/exec/checks.ts`), never for LLM-derived
   * input.
   */
  shell?: boolean;
  /** Maximum bytes buffered per stream before the subprocess is aborted. */
  maxBuffer?: number;
}

/** The normalized result of a subprocess execution. */
export interface ExecResult {
  /** Numeric exit code, or `undefined` when killed by a signal / failed to spawn. */
  exitCode?: number;
  /** Whether the subprocess was killed because it exceeded its timeout. */
  timedOut: boolean;
  /** Whether the subprocess failed to run (non-zero exit, signal, or spawn error). */
  failed: boolean;
  /** Buffered stdout. */
  stdout: string;
  /** Buffered stderr. */
  stderr: string;
  /** Interleaved stdout+stderr when the `all` option was set. */
  all?: string;
  /** A short human-friendly failure message when the subprocess failed. */
  shortMessage?: string;
}

/**
 * The injectable execution function. The default implementation
 * (`src/exec/default-exec.ts`) wraps execa; tests pass a stub so no real binary
 * is ever spawned.
 */
export type ExecFn = (
  file: string,
  args?: readonly string[],
  options?: ExecOptions,
) => Promise<ExecResult>;
