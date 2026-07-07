import { generateStructured } from "../llm/registry.js";
import type { GenerateFn } from "../llm/types.js";
import { TaskSpec, TriagePlan } from "../schemas.js";

/** Options for {@link runTriage}. */
export interface RunTriageOptions {
  /** The `provider:modelId` string for the triage model. */
  modelSpec: string;
  /** Injectable generation seam; defaults to the live implementation. */
  generate?: GenerateFn;
}

const TRIAGE_SYSTEM = [
  "You are the triage planner for an autonomous software-development loop.",
  "Given a fully-specified task, you produce a plan the rest of the loop executes:",
  "a dev brief for the coding agent, a review rubric for an INDEPENDENT reviewer,",
  "an autonomy recommendation, assumptions, and risk notes.",
  "",
  "Critical constraints on what you produce:",
  "- The review rubric is written NOW, BEFORE any code exists. It must therefore be",
  "  derived from the TaskSpec alone, and every criterion must be concrete and",
  "  checkable against the eventual diff (no references to code that does not exist yet).",
  "- The dev brief governs an agent working in an already-checked-out branch.",
].join("\n");

/**
 * The explicit, non-negotiable instructions the dev brief must relay to the
 * coding agent. Embedded verbatim so the requirement is auditable and testable.
 */
const DEV_BRIEF_REQUIREMENTS = [
  "The `devBrief` you produce MUST explicitly instruct the dev agent to:",
  "1. Work ONLY in the current, already-checked-out branch.",
  "2. NEVER commit, push, or create pull requests — the orchestrator owns git state.",
  "3. Run the relevant tests locally while working to validate changes.",
  "4. Finish with a concise summary of the changes made.",
].join("\n");

/**
 * Run triage: turn a {@link TaskSpec} into a {@link TriagePlan} with one
 * structured model call.
 *
 * The composed prompt embeds the TaskSpec verbatim (including its definition of
 * done), requires the dev brief to carry the no-commit / current-branch / run-
 * tests / summarise instructions, requires the review rubric to be concrete
 * criteria derived from the spec alone (written before any code exists), and
 * requests an autonomy recommendation plus assumptions and risk notes.
 *
 * @param spec - The fully-specified task.
 * @param options - Model spec plus injectable `generate`.
 * @returns The validated {@link TriagePlan}.
 */
export async function runTriage(spec: TaskSpec, options: RunTriageOptions): Promise<TriagePlan> {
  const generate = options.generate ?? generateStructured;
  const specJson = JSON.stringify(TaskSpec.parse(spec), null, 2);

  const prompt = [
    "TASK SPEC (verbatim JSON — treat every field, including definitionOfDone, as binding):",
    specJson,
    "",
    DEV_BRIEF_REQUIREMENTS,
    "",
    "The `reviewRubric` MUST be concrete, checkable criteria derived from the TaskSpec",
    "ALONE. It is written before any code exists, so it must not reference specific",
    "code, files, or symbols that do not yet exist — only observable outcomes and the",
    "task's definition of done.",
    "",
    "Recommend `autonomy`: `auto` if this change is safe to ship without a human gate,",
    "or `human_gate` if a human should review before shipping. Also list the",
    "`assumptions` you are making and any `riskNotes`.",
  ].join("\n");

  const { object } = await generate({ modelSpec: options.modelSpec, schema: TriagePlan, system: TRIAGE_SYSTEM, prompt });
  return object;
}
