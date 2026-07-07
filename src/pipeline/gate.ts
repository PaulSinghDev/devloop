import { confirm as clackConfirm, isCancel } from "@clack/prompts";
import type { ReviewVerdict } from "../schemas.js";
import type { DiffSummary } from "../ship/types.js";

/**
 * A narrow confirmation seam. Returns `true` to proceed, `false` to decline.
 * The default implementation wraps `@clack/prompts`'s `confirm` and maps a
 * cancel (Ctrl-C) to `false`. Tests inject a deterministic stub.
 */
export type ConfirmFn = (opts: { message: string }) => Promise<boolean>;

/** A narrow output seam so tests can capture what the gate prints. */
export type WriteFn = (text: string) => void;

/** Arguments to {@link confirmHumanGate}. */
export interface ConfirmHumanGateArgs {
  /** The computed diff being shipped. */
  diff: DiffSummary;
  /** The final review verdict (its summary and any minor issues are shown). */
  verdict: ReviewVerdict;
  /** Total cost accrued by the run so far, in USD. */
  totalCostUsd: number;
  /** The sticky gate reasons accumulated during the run. */
  gateReasons: string[];
  /** Injectable confirmation seam; defaults to an interactive clack prompt. */
  confirm?: ConfirmFn;
  /** Injectable output seam; defaults to `process.stdout`. */
  write?: WriteFn;
}

/** The default confirmation: an interactive clack prompt, cancel → `false`. */
const defaultConfirm: ConfirmFn = async ({ message }) => {
  const answer = await clackConfirm({ message });
  return isCancel(answer) ? false : answer;
};

/**
 * Present the human gate: print the diff stat, the sticky gate reasons, the
 * review summary, any minor issues, and the cost so far, then ask the operator
 * to confirm shipping. There is deliberately NO timeout — a human gate is
 * interactive by definition. A decline or a cancel both resolve to `false`.
 *
 * @param args - Diff, verdict, cost, gate reasons, and injectable seams.
 * @returns `true` to ship, `false` to decline (or on cancel).
 */
export async function confirmHumanGate(args: ConfirmHumanGateArgs): Promise<boolean> {
  const write = args.write ?? ((text) => void process.stdout.write(text));
  const confirm = args.confirm ?? defaultConfirm;

  const lines: string[] = [];
  lines.push("=== Human gate: review required before shipping ===");
  lines.push(
    `Diff: ${args.diff.changedFiles.length} file(s), ` +
      `+${args.diff.insertions} / -${args.diff.deletions} (${args.diff.totalLines} lines changed)`,
  );

  if (args.gateReasons.length > 0) {
    lines.push("Gate reasons:");
    for (const reason of args.gateReasons) lines.push(`  - ${reason}`);
  } else {
    lines.push("Gate reasons: (none recorded)");
  }

  lines.push(`Review summary: ${args.verdict.summary}`);

  const minorIssues = args.verdict.issues.filter((issue) => issue.severity === "minor");
  if (minorIssues.length > 0) {
    lines.push("Minor issues (non-blocking):");
    for (const issue of minorIssues) {
      const where = issue.file ? `${issue.file}: ` : "";
      lines.push(`  - ${where}${issue.description}`);
    }
  }

  lines.push(`Cost so far: $${args.totalCostUsd.toFixed(2)}`);
  write(`${lines.join("\n")}\n`);

  return confirm({ message: "Ship this change?" });
}
