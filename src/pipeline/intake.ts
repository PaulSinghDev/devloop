import { isCancel, text } from "@clack/prompts";
import { generateStructured } from "../llm/registry.js";
import type { GenerateFn } from "../llm/types.js";
import { IntakeResult, TaskSpec } from "../schemas.js";

/**
 * The hard cap on interactive clarification rounds. After this many rounds of
 * asking the user questions, intake forces a final spec rather than looping.
 */
const MAX_INTERACTIVE_ROUNDS = 2;

/**
 * Sentinel returned by a {@link Prompter} when the user cancels a prompt
 * (e.g. Ctrl-C). Callers translate this into a clean {@link IntakeCancelledError}.
 */
export const PROMPT_CANCELLED = Symbol("devloop.intake.prompt-cancelled");

/**
 * A narrow prompt abstraction so intake never hard-depends on a concrete TUI and
 * tests can inject a scripted prompter.
 */
export interface Prompter {
  /**
   * Ask the user a single question.
   *
   * @param question - The question text.
   * @returns The user's answer, or {@link PROMPT_CANCELLED} if they cancelled.
   */
  ask(question: string): Promise<string | typeof PROMPT_CANCELLED>;
}

/** Thrown when the user cancels an interactive intake prompt. */
export class IntakeCancelledError extends Error {
  constructor() {
    super("Intake was cancelled by the user.");
    this.name = "IntakeCancelledError";
  }
}

/** The default prompter: a @clack/prompts text input with cancel handling. */
export const defaultPrompter: Prompter = {
  async ask(question) {
    const answer = await text({ message: question });
    if (isCancel(answer)) return PROMPT_CANCELLED;
    return answer;
  },
};

/** A single asked-and-answered clarification. */
interface QaPair {
  question: string;
  answer: string;
}

/** Options for {@link runIntake}. */
export interface RunIntakeOptions {
  /** The `provider:modelId` string for the intake model. */
  modelSpec: string;
  /** Injectable generation seam; defaults to the live implementation. */
  generate?: GenerateFn;
  /** Injectable prompter; defaults to the @clack/prompts text input. */
  prompter?: Prompter;
}

/** Options for {@link runIntakeFromSpecFile}. */
export interface RunIntakeFromSpecFileOptions {
  /** The `provider:modelId` string for the intake model. */
  modelSpec: string;
  /** Injectable generation seam; defaults to the live implementation. */
  generate?: GenerateFn;
}

const INTAKE_SYSTEM = [
  "You are the intake analyst for an autonomous software-development loop.",
  "Your job is to decide whether a task, as stated, is buildable without further",
  "clarification, and if not, to gather exactly the missing context.",
  "",
  "Return a structured result:",
  "- If the task is buildable as stated, set `ready` to true and produce a complete",
  "  `spec` (title, goal, context, constraints, definitionOfDone with at least one",
  "  concrete acceptance criterion, and assumptions).",
  "- If it is not yet buildable, set `ready` to false and ask AT MOST 5 targeted,",
  "  answerable questions that would unblock you. Do not ask questions you can",
  "  reasonably answer yourself; fold reasonable defaults into `assumptions` later.",
].join("\n");

/** Render the running task + Q&A context into a user prompt. */
function composePrompt(taskText: string, qaPairs: readonly QaPair[]): string {
  const sections = [`TASK (as stated by the user):\n${taskText}`];
  if (qaPairs.length > 0) {
    const transcript = qaPairs
      .map((pair, index) => `Q${index + 1}: ${pair.question}\nA${index + 1}: ${pair.answer}`)
      .join("\n\n");
    sections.push(`CLARIFICATIONS GATHERED SO FAR:\n${transcript}`);
  }
  sections.push(
    "Decide whether you now have enough to produce a complete, buildable spec. If so",
    "set `ready` true and return the spec; otherwise ask only the still-missing questions.",
  );
  return sections.join("\n\n");
}

/** The forced final prompt: no more questions permitted, must produce a spec. */
function composeForcedPrompt(taskText: string, qaPairs: readonly QaPair[]): string {
  return [
    composePrompt(taskText, qaPairs),
    "You have reached the clarification limit. You MUST now set `ready` to true and",
    "return a complete spec, making reasonable assumptions for anything still unknown.",
    "Do not ask any further questions.",
  ].join("\n\n");
}

/**
 * Call the intake model exactly once, with exactly ONE retry on failure. This is
 * the only retry policy in the intake phase: a second failure aborts loudly.
 */
async function callIntakeWithRetry(
  generate: GenerateFn,
  modelSpec: string,
  prompt: string,
): Promise<IntakeResult> {
  try {
    const { object } = await generate({ modelSpec, schema: IntakeResult, system: INTAKE_SYSTEM, prompt });
    return object;
  } catch (firstError) {
    try {
      const { object } = await generate({ modelSpec, schema: IntakeResult, system: INTAKE_SYSTEM, prompt });
      return object;
    } catch (secondError) {
      const detail = secondError instanceof Error ? secondError.message : String(secondError);
      throw new Error(`Intake LLM call failed after one retry: ${detail}`);
    }
  }
}

/**
 * Ask the user every question in `questions`, collecting Q&A pairs.
 *
 * @throws {IntakeCancelledError} If the user cancels any prompt.
 */
async function gatherAnswers(
  prompter: Prompter,
  questions: readonly string[],
): Promise<QaPair[]> {
  const pairs: QaPair[] = [];
  for (const question of questions) {
    const answer = await prompter.ask(question);
    if (answer === PROMPT_CANCELLED) {
      throw new IntakeCancelledError();
    }
    pairs.push({ question, answer });
  }
  return pairs;
}

/**
 * Deterministically fold any still-unanswered questions into the spec's
 * assumptions. This is done IN CODE — the model is not trusted to comply with a
 * "please include these" instruction.
 */
function mergeUnansweredIntoAssumptions(spec: TaskSpec, unanswered: readonly string[]): TaskSpec {
  if (unanswered.length === 0) return spec;
  const merged = [...spec.assumptions];
  for (const question of unanswered) {
    const note = `Unresolved clarification (assumed default): ${question}`;
    if (!merged.includes(note)) merged.push(note);
  }
  return { ...spec, assumptions: merged };
}

/**
 * Run interactive intake: turn a free-text task into a complete {@link TaskSpec}.
 *
 * The model decides buildability. When it is not ready it may ask up to five
 * questions; those are put to the user via `prompter` and the answers fed back
 * in. Interactive clarification is hard-capped at {@link MAX_INTERACTIVE_ROUNDS}
 * rounds, after which a forced call produces the final spec and any questions
 * that were never answered are merged into `assumptions` in code.
 *
 * @param taskText - The user's free-text task description.
 * @param options - Model spec plus injectable `generate` and `prompter`.
 * @returns The finished {@link TaskSpec}.
 * @throws {IntakeCancelledError} If the user cancels a prompt.
 * @throws If the intake model fails twice, or the forced call yields no spec.
 */
export async function runIntake(
  taskText: string,
  options: RunIntakeOptions,
): Promise<TaskSpec> {
  const generate = options.generate ?? generateStructured;
  const prompter = options.prompter ?? defaultPrompter;
  const { modelSpec } = options;

  const qaPairs: QaPair[] = [];
  let result = await callIntakeWithRetry(generate, modelSpec, composePrompt(taskText, qaPairs));

  let round = 0;
  while (!result.ready && round < MAX_INTERACTIVE_ROUNDS) {
    const newPairs = await gatherAnswers(prompter, result.questions);
    qaPairs.push(...newPairs);
    round += 1;
    result = await callIntakeWithRetry(generate, modelSpec, composePrompt(taskText, qaPairs));
  }

  if (result.ready && result.spec) {
    return result.spec;
  }

  // Cap reached and still not ready: force a final spec and code-merge the
  // questions we never got to answer.
  const unanswered = [...result.questions];
  const forced = await callIntakeWithRetry(
    generate,
    modelSpec,
    composeForcedPrompt(taskText, qaPairs),
  );
  if (!forced.spec) {
    throw new Error(
      "Intake failed: the forced final call did not return a spec despite being instructed to.",
    );
  }
  return mergeUnansweredIntoAssumptions(forced.spec, unanswered);
}

const SPEC_FILE_SYSTEM = [
  "You are the intake analyst for an autonomous software-development loop.",
  "You are given a written task/spec document. Structure it faithfully into a",
  "complete TaskSpec (title, goal, context, constraints, definitionOfDone with at",
  "least one concrete acceptance criterion, and assumptions). Do not invent scope;",
  "record anything the document leaves open as an explicit assumption.",
].join("\n");

/**
 * Non-interactive intake: structure an existing spec document into a
 * {@link TaskSpec} with a single model call (no prompter, no clarification loop).
 * The one-retry failure policy still applies.
 *
 * @param fileText - The raw text of the spec document.
 * @param options - Model spec plus injectable `generate`.
 * @returns The structured {@link TaskSpec}.
 * @throws If the model fails twice.
 */
export async function runIntakeFromSpecFile(
  fileText: string,
  options: RunIntakeFromSpecFileOptions,
): Promise<TaskSpec> {
  const generate = options.generate ?? generateStructured;
  const prompt = `SPEC DOCUMENT:\n${fileText}`;

  try {
    const { object } = await generate({
      modelSpec: options.modelSpec,
      schema: TaskSpec,
      system: SPEC_FILE_SYSTEM,
      prompt,
    });
    return object;
  } catch {
    try {
      const { object } = await generate({
        modelSpec: options.modelSpec,
        schema: TaskSpec,
        system: SPEC_FILE_SYSTEM,
        prompt,
      });
      return object;
    } catch (secondError) {
      const detail = secondError instanceof Error ? secondError.message : String(secondError);
      throw new Error(`Intake (spec file) LLM call failed after one retry: ${detail}`);
    }
  }
}
