import { defaultExec } from "./default-exec.js";
import type { ExecFn } from "./types.js";

/** A single named check, as declared in the user's devloop config. */
export interface CheckDefinition {
  name: string;
  cmd: string;
}

/** The outcome of running one check. */
export interface CheckResult {
  name: string;
  cmd: string;
  /** Exit code, or `null` when the process was killed / could not be spawned. */
  exitCode: number | null;
  /** Interleaved stdout+stderr, bounded to at most `maxOutputBytes`. */
  output: string;
  durationMs: number;
}

/** The aggregate result of running a list of checks. */
export interface ChecksReport {
  /** True iff every check exited 0. */
  passed: boolean;
  results: CheckResult[];
}

/** Options for {@link runChecks}. */
export interface RunChecksOptions {
  /** Injectable executor; defaults to execa-backed {@link defaultExec}. */
  exec?: ExecFn;
  /** Cap on stored output per check, in bytes. Defaults to ~512 KB. */
  maxOutputBytes?: number;
}

const DEFAULT_MAX_OUTPUT_BYTES = 512 * 1024;
const DEFAULT_TAIL_KB = 8;

/**
 * Return the last `kb` kilobytes of `output` (whole string if shorter), for
 * assembling compact feedback. Truncation is byte-based on the UTF-8 encoding.
 *
 * @param output - The full captured output.
 * @param kb - Size of the tail window in kilobytes. Defaults to ~8 KB.
 * @returns The trailing slice of the output.
 */
export function tail(output: string, kb: number = DEFAULT_TAIL_KB): string {
  const maxBytes = Math.max(0, Math.floor(kb * 1024));
  const buf = Buffer.from(output, "utf8");
  if (buf.byteLength <= maxBytes) return output;
  return buf.subarray(buf.byteLength - maxBytes).toString("utf8");
}

/**
 * Bound stored output to at most `maxBytes`, keeping the tail (the most
 * recently produced, and usually most diagnostic, portion).
 */
function boundOutput(output: string, maxBytes: number): string {
  const buf = Buffer.from(output, "utf8");
  if (buf.byteLength <= maxBytes) return output;
  const kept = buf.subarray(buf.byteLength - maxBytes).toString("utf8");
  return `[...truncated to last ${Math.round(maxBytes / 1024)} KB...]\n${kept}`;
}

/**
 * Run a list of checks sequentially, in order, capturing each one's exit code,
 * bounded interleaved output, and duration.
 *
 * @param checks - The checks to run, in order.
 * @param cwd - Working directory for every check.
 * @param opts - Optional executor override and output cap.
 * @returns A {@link ChecksReport}; `passed` is true iff all checks exited 0.
 */
export async function runChecks(
  checks: readonly CheckDefinition[],
  cwd: string,
  opts: RunChecksOptions = {},
): Promise<ChecksReport> {
  const exec = opts.exec ?? defaultExec;
  const maxBytes = opts.maxOutputBytes ?? DEFAULT_MAX_OUTPUT_BYTES;
  const results: CheckResult[] = [];

  for (const check of checks) {
    const start = Date.now();
    let output = "";
    let exitCode: number | null = null;
    try {
      // SECURITY: check.cmd is executed WITH shell interpretation (shell: true).
      // This is the ONLY place in devloop where a shell string is permitted,
      // because check commands come exclusively from the user's OWN trusted
      // devloop config — never from LLM output. Every other subprocess uses the
      // array form so no argument is ever shell-interpreted.
      const result = await exec(check.cmd, [], {
        cwd,
        shell: true,
        reject: false,
        all: true,
      });
      output = boundOutput(result.all ?? result.stdout ?? "", maxBytes);
      exitCode = result.exitCode ?? (result.failed ? 1 : 0);
    } catch (error) {
      // A check that fails to even spawn is a FAILED check, not a crash.
      output = error instanceof Error ? error.message : String(error);
      exitCode = 1;
    }
    results.push({
      name: check.name,
      cmd: check.cmd,
      exitCode,
      output,
      durationMs: Date.now() - start,
    });
  }

  const passed = results.every((result) => result.exitCode === 0);
  return { passed, results };
}
