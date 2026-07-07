import { z } from "zod";

/**
 * A fully specified task, produced by the intake step once enough context has
 * been gathered from the user. This is the deterministic input to triage.
 */
export const TaskSpec = z.object({
  title: z.string(),
  goal: z.string(),
  context: z.string(),
  constraints: z.array(z.string()),
  definitionOfDone: z.array(z.string()).min(1),
  assumptions: z.array(z.string()),
});
export type TaskSpec = z.infer<typeof TaskSpec>;

/**
 * The triage output: how autonomous the run may be, plus the dev brief and
 * review rubric that downstream steps consume.
 */
export const TriagePlan = z.object({
  autonomy: z.enum(["auto", "human_gate"]),
  devBrief: z.string(),
  reviewRubric: z.string(),
  assumptions: z.array(z.string()),
  riskNotes: z.array(z.string()),
});
export type TriagePlan = z.infer<typeof TriagePlan>;

/**
 * A single issue raised by the independent review step. Severity drives the
 * pass/fail decision (see {@link isPassingVerdict}).
 */
export const ReviewIssue = z.object({
  severity: z.enum(["blocker", "major", "minor"]),
  file: z.string().optional(),
  description: z.string(),
  requiredChange: z.string(),
});
export type ReviewIssue = z.infer<typeof ReviewIssue>;

/**
 * The complete verdict from the review step. There is deliberately no `passed`
 * field: pass/fail is derived purely from {@link isPassingVerdict}.
 */
export const ReviewVerdict = z.object({
  summary: z.string(),
  issues: z.array(ReviewIssue),
});
export type ReviewVerdict = z.infer<typeof ReviewVerdict>;

/**
 * The result of an intake turn. When `ready` is true the caller is guaranteed a
 * `spec`; otherwise `questions` holds the clarifications still needed.
 */
export const IntakeResult = z
  .object({
    ready: z.boolean(),
    questions: z.array(z.string()).max(5),
    spec: TaskSpec.optional(),
  })
  .refine((value) => !value.ready || value.spec !== undefined, {
    message: "When `ready` is true a `spec` must be provided",
    path: ["spec"],
  });
export type IntakeResult = z.infer<typeof IntakeResult>;

/**
 * The structured result of a single headless Claude Code dev run. `raw` retains
 * the untyped payload for logging/debugging.
 */
export const DevRunResult = z.object({
  ok: z.boolean(),
  continuationToken: z.string().optional(),
  summary: z.string().optional(),
  costUsd: z.number().optional(),
  failureReason: z.string().optional(),
  raw: z.unknown(),
});
export type DevRunResult = z.infer<typeof DevRunResult>;

/**
 * Decide whether a review verdict passes. A verdict passes iff every issue is of
 * severity `"minor"` (an empty issues array trivially passes). Pass/fail is
 * derived ONLY from the issues array — there is no `passed` field.
 *
 * @param verdict - The review verdict to evaluate.
 * @returns `true` if the verdict passes, `false` otherwise.
 */
export function isPassingVerdict(verdict: ReviewVerdict): boolean {
  return verdict.issues.every((issue) => issue.severity === "minor");
}
