import type { DevRunResult } from "../schemas.js";

/**
 * The structured result of a single dev run. Re-exported from the schema module
 * so provider implementations and callers share one contract.
 */
export type { DevRunResult };

/**
 * Input to a single dev run. Deliberately provider-agnostic: it carries a
 * generic {@link DevRunInput.continuationToken} rather than any executor-specific
 * concept (no "session", no CLI flags leak through this boundary).
 */
export interface DevRunInput {
  /** The full brief on iteration 1, or the feedback prompt on later iterations. */
  brief: string;
  /** Working directory the dev run operates in (the target repo). */
  cwd: string;
  /** The executor model id to use for this run. */
  model: string;
  /**
   * An opaque handle, owned and interpreted solely by the implementation, that
   * lets a follow-up run continue from a previous one. Absent on the first run.
   */
  continuationToken?: string;
  /** Hard wall-clock limit for the run, in milliseconds. Expiry kills the run. */
  timeoutMs: number;
}

/**
 * A provider-agnostic executor that performs one dev run and returns a typed
 * {@link DevRunResult}. Implementations (e.g. `ClaudeCodeAgent`) hide all
 * tool-specific details behind this interface.
 */
export interface DevAgent {
  /**
   * Perform a single dev run.
   *
   * @param input - The run input (brief/feedback, cwd, model, token, timeout).
   * @returns The structured result. Implementations must never throw for an
   *   ordinary failed run — failure is reported via `ok: false`.
   */
  run(input: DevRunInput): Promise<DevRunResult>;
}
