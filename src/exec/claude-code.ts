import { z } from "zod";
import type { ClaudeConfig } from "../config.js";
import type { DevRunResult } from "../schemas.js";
import { tail } from "./checks.js";
import { defaultExec } from "./default-exec.js";
import type { DevAgent, DevRunInput } from "./dev-agent.js";
import type { ExecFn, ExecResult } from "./types.js";

/**
 * Lenient schema over the fields we read from `claude --output-format json`.
 * Every field is optional and unknown extra fields are ignored (zod strips
 * them), so a future CLI version adding keys will not break parsing. The full
 * parsed object is preserved separately as `raw`.
 */
const ClaudeJsonResult = z.object({
  subtype: z.string().optional(),
  is_error: z.boolean().optional(),
  result: z.string().optional(),
  session_id: z.string().optional(),
  total_cost_usd: z.number().optional(),
});
type ClaudeJsonResult = z.infer<typeof ClaudeJsonResult>;

/** Construction options for {@link ClaudeCodeAgent}. */
export interface ClaudeCodeAgentOptions {
  /** Injectable executor; defaults to execa-backed {@link defaultExec}. */
  exec?: ExecFn;
  /** Override the binary name (default `"claude"`). */
  binary?: string;
}

const STDERR_TAIL_KB = 8;

/**
 * A {@link DevAgent} that drives the headless Claude Code CLI. All executor
 * specifics (flags, session ids, JSON shape) are confined here so the
 * {@link DevAgent} boundary stays provider-agnostic.
 */
export class ClaudeCodeAgent implements DevAgent {
  private readonly config: ClaudeConfig;
  private readonly exec: ExecFn;
  private readonly binary: string;

  /**
   * @param config - The `claude` config section (allowedTools, permissionMode,
   *   maxBudgetUsd).
   * @param options - Injectable exec and binary-name overrides for testing.
   */
  constructor(config: ClaudeConfig, options: ClaudeCodeAgentOptions = {}) {
    this.config = config;
    this.exec = options.exec ?? defaultExec;
    this.binary = options.binary ?? "claude";
  }

  /** @inheritdoc */
  async run(input: DevRunInput): Promise<DevRunResult> {
    const args = this.buildArgs(input);
    const result = await this.exec(this.binary, args, {
      cwd: input.cwd,
      timeout: input.timeoutMs,
      // reject:false so a failed run surfaces as data; timeout KILLS the child.
      reject: false,
      all: true,
    });
    return this.mapResult(result, input);
  }

  /**
   * Build the headless argv. Every dynamic value (brief, model, token) is a
   * single argv element — nothing is ever shell-interpreted.
   */
  private buildArgs(input: DevRunInput): string[] {
    const args = [
      // `-p <brief>`: the brief (or, on later iterations, the feedback prompt)
      // is a SINGLE positional argv element.
      "-p",
      input.brief,
      "--model",
      input.model,
      "--output-format",
      "json",
      "--permission-mode",
      this.config.permissionMode,
      // --allowedTools is variadic (space-separated); one argv element per tool.
      "--allowedTools",
      ...this.config.allowedTools,
      // The installed CLI has no --max-turns; --max-budget-usd is the spend cap.
      "--max-budget-usd",
      String(this.config.maxBudgetUsd),
    ];
    if (input.continuationToken !== undefined && input.continuationToken !== "") {
      // Resume the prior session; combined with the new -p prompt this is the
      // follow-up turn for iterations > 1.
      args.push("--resume", input.continuationToken);
    }
    // NOTE: we deliberately do NOT pass `--bare`. `--bare` skips CLAUDE.md and
    // skills auto-discovery in the target repo, but loading that project context
    // into the dev agent is the whole point of running Claude Code here.
    return args;
  }

  /** Map a raw {@link ExecResult} onto the typed {@link DevRunResult} contract. */
  private mapResult(result: ExecResult, input: DevRunInput): DevRunResult {
    if (result.timedOut) {
      return {
        ok: false,
        failureReason: `Claude Code dev run timed out after ${input.timeoutMs}ms and was killed before producing a result.`,
        raw: result.all ?? result.stdout ?? result.stderr ?? "",
      };
    }

    const stdout = result.stdout ?? "";
    let parsed: unknown;
    let parseOk = false;
    try {
      parsed = JSON.parse(stdout);
      parseOk = true;
    } catch {
      parseOk = false;
    }

    const exitCode = result.exitCode;

    if (parseOk) {
      const validated = ClaudeJsonResult.safeParse(parsed);
      if (validated.success) {
        const data = validated.data;
        const succeeded =
          exitCode === 0 && data.is_error === false && data.subtype === "success";
        if (succeeded) {
          return {
            ok: true,
            continuationToken: data.session_id,
            summary: data.result,
            costUsd: data.total_cost_usd,
            raw: parsed,
          };
        }
        // Exit 0 with is_error, or a non-zero exit whose JSON we could still
        // parse: derive the reason from the structured output, never the code.
        return {
          ok: false,
          failureReason: this.structuredFailureReason(data),
          raw: parsed,
        };
      }
    }

    // Exit 0 but stdout is not the JSON we expected: fail LOUDLY rather than
    // silently treating a malformed result as success.
    if (exitCode === 0) {
      return {
        ok: false,
        failureReason: `Claude Code exited 0 but its --output-format json stdout could not be parsed as JSON. First 500 chars: ${stdout.slice(0, 500)}`,
        raw: stdout,
      };
    }

    // Non-zero exit with unparseable stdout: fall back to a stderr tail. Never
    // fabricate a reason from the exit code alone.
    const stderrTail = tail(result.stderr ?? result.all ?? stdout, STDERR_TAIL_KB).trim();
    const exitLabel = exitCode === undefined ? "was terminated by a signal" : `exited ${exitCode}`;
    const detail = stderrTail.length > 0 ? ` stderr tail: ${stderrTail}` : " No output was captured.";
    return {
      ok: false,
      failureReason: `Claude Code ${exitLabel}.${detail}`,
      raw: result.all ?? stdout,
    };
  }

  /** Derive a failure reason from structured output (subtype/result). */
  private structuredFailureReason(data: ClaudeJsonResult): string {
    const parts: string[] = [];
    if (data.subtype !== undefined && data.subtype !== "success") {
      parts.push(`subtype=${data.subtype}`);
    }
    if (data.result !== undefined && data.result !== "") {
      parts.push(data.result);
    }
    if (parts.length === 0) {
      return "Claude Code reported an error (is_error=true) with no further detail.";
    }
    return `Claude Code reported an error: ${parts.join(" — ")}`;
  }
}
