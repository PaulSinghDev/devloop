import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

/**
 * Convert an arbitrary string into a kebab-case slug, truncated to ~40 chars,
 * suitable for a filesystem run-directory name.
 *
 * @param input - The raw string (e.g. a task title).
 * @returns A kebab-case slug, never empty.
 */
export function slugify(input: string): string {
  const slug = input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/g, "");
  return slug.length > 0 ? slug : "run";
}

/**
 * Produce a sortable, filesystem-safe timestamp (e.g. `2026-07-07T10-30-00`).
 *
 * @param date - The date to format. Defaults to now.
 * @returns The formatted timestamp.
 */
export function timestamp(date = new Date()): string {
  return date.toISOString().replace(/\.\d+Z$/, "").replace(/:/g, "-");
}

/**
 * Writes run artifacts under `.devloop/runs/<timestamp>-<slug>/` in the target
 * repo. All writes are synchronous; the class is a thin, deterministic wrapper
 * over the filesystem.
 */
export class RunLog {
  /** Absolute path to this run's directory. */
  readonly dir: string;

  private constructor(dir: string) {
    this.dir = dir;
  }

  /**
   * Create (mkdir -p) a new run directory under `<repoRoot>/.devloop/runs/`.
   *
   * @param repoRoot - The root of the target repository.
   * @param slug - A human label (typically the task title) for the run dir.
   * @param now - Injectable clock for deterministic tests.
   * @returns A ready-to-use {@link RunLog}.
   */
  static create(repoRoot: string, slug: string, now = new Date()): RunLog {
    const name = `${timestamp(now)}-${slugify(slug)}`;
    const dir = path.join(repoRoot, ".devloop", "runs", name);
    mkdirSync(dir, { recursive: true });
    return new RunLog(dir);
  }

  /**
   * Append a single JSON line to `events.jsonl`.
   *
   * @param name - The event name.
   * @param data - Arbitrary structured payload.
   */
  event(name: string, data: unknown): void {
    const line = JSON.stringify({
      ts: new Date().toISOString(),
      event: name,
      data,
    });
    appendFileSync(path.join(this.dir, "events.jsonl"), `${line}\n`, "utf8");
  }

  /**
   * Write a pretty-printed JSON file at the run-dir root.
   *
   * @param filename - The file name (e.g. `spec.json`).
   * @param value - The value to serialize.
   */
  writeJson(filename: string, value: unknown): void {
    writeFileSync(
      path.join(this.dir, filename),
      `${JSON.stringify(value, null, 2)}\n`,
      "utf8",
    );
  }

  /** Write the task spec artifact. */
  writeSpec(spec: unknown): void {
    this.writeJson("spec.json", spec);
  }

  /** Write the triage plan artifact. */
  writePlan(plan: unknown): void {
    this.writeJson("plan.json", plan);
  }

  /** Write the final run result artifact. */
  writeResult(result: unknown): void {
    this.writeJson("result.json", result);
  }

  /**
   * Write a per-iteration file under `iteration-<n>/`.
   *
   * @param iteration - The 1-based iteration number.
   * @param filename - The file name (e.g. `dev-result.json`, `checks.txt`).
   * @param content - String content, or a value to pretty-print as JSON when
   *   the filename ends in `.json`.
   */
  writeIterationFile(iteration: number, filename: string, content: unknown): void {
    const iterDir = path.join(this.dir, `iteration-${iteration}`);
    mkdirSync(iterDir, { recursive: true });
    const body =
      typeof content === "string"
        ? content
        : `${JSON.stringify(content, null, 2)}\n`;
    writeFileSync(path.join(iterDir, filename), body, "utf8");
  }

  /**
   * Write the human-facing handoff document at the run-dir root.
   *
   * @param markdown - The `HANDOFF.md` contents.
   */
  writeHandoff(markdown: string): void {
    writeFileSync(path.join(this.dir, "HANDOFF.md"), markdown, "utf8");
  }
}
