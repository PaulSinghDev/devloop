import { generateText as defaultGenerateText, type GenerateTextFn } from "../llm/generate-text.js";

/** Arguments to {@link generateCommitMessage}. */
export interface GenerateCommitMessageArgs {
  /** A short, human-readable diff stat (changed-file count, +/-, file list). */
  diffStat: string;
  /** The task title, used both in the prompt and as the deterministic fallback. */
  title: string;
  /** The `provider:modelId` string for the text model. */
  modelSpec: string;
  /** Injectable text-generation seam; defaults to the live implementation. */
  generateText?: GenerateTextFn;
  /**
   * Optional structured-event sink. When the model call fails and the code falls
   * back to `feat: <title>`, a `commit_message_fallback` event is emitted here —
   * the fallback is DOCUMENTED, never a silent retry.
   */
  logEvent?: (name: string, data: unknown) => void;
}

/** A conventional-commit message split into its subject line and body. */
export interface CommitMessage {
  /** The subject line (conventional-commit style). Also used as the PR title. */
  title: string;
  /** The commit body (may be empty). */
  body: string;
  /** True iff the deterministic fallback was used instead of the model output. */
  usedFallback: boolean;
}

const COMMIT_SYSTEM = [
  "You write a single Conventional Commits message describing a completed code",
  "change. Output ONLY the commit message: a subject line (type: summary, <=72",
  "chars, imperative mood, no trailing period) optionally followed by a blank line",
  "and a short body. Do not add code fences, quotes, or any commentary.",
].join("\n");

/** Split raw model text into a subject line and body, trimming surrounding noise. */
function splitMessage(text: string): { title: string; body: string } {
  const lines = text.trim().split(/\r?\n/);
  const title = (lines[0] ?? "").trim();
  const body = lines.slice(1).join("\n").trim();
  return { title, body };
}

/**
 * Produce a conventional-commit message from a diff stat and the task title with
 * a SINGLE model call. This is the only free-text LLM call in the ship path.
 *
 * The diff stat and title are the only inputs (never the raw diff — the stat is
 * enough to name the change and keeps the prompt bounded). On ANY failure —
 * the model throwing, or returning empty/whitespace text — the function falls
 * back deterministically to `feat: <title>`, emits a `commit_message_fallback`
 * event via `logEvent` (if provided), and sets {@link CommitMessage.usedFallback}.
 * There is deliberately no retry: the fallback is always available and always
 * documented.
 *
 * @param args - Diff stat, title, model spec, and injectable seams.
 * @returns The commit message (subject + body) and whether the fallback was used.
 */
export async function generateCommitMessage(
  args: GenerateCommitMessageArgs,
): Promise<CommitMessage> {
  const generateText = args.generateText ?? defaultGenerateText;

  const prompt = [
    "Write a Conventional Commits message for the following completed change.",
    "",
    `Task title: ${args.title}`,
    "",
    "Diff stat:",
    args.diffStat,
  ].join("\n");

  try {
    const { text } = await generateText({ modelSpec: args.modelSpec, system: COMMIT_SYSTEM, prompt });
    const { title, body } = splitMessage(text);
    if (title.length === 0) {
      throw new Error("model returned an empty subject line");
    }
    return { title, body, usedFallback: false };
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    args.logEvent?.("commit_message_fallback", { reason: detail, fallbackTitle: `feat: ${args.title}` });
    return { title: `feat: ${args.title}`, body: "", usedFallback: true };
  }
}
