import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { Command } from "commander";
import { DEFAULT_CONFIG_JSONC, CONFIG_FILENAME } from "./config.js";
import { EXIT_HARD_ERROR } from "./exit-codes.js";

/** The gitignore entry ensuring run artifacts are never committed. */
const GITIGNORE_ENTRY = ".devloop/";

/** The raw options commander parses for `devloop run` (camelCased flags). */
interface RunCliOptions {
  spec?: string;
  gate?: boolean;
  auto?: boolean;
  model?: string;
  config?: string;
  dryRun?: boolean;
}

/**
 * Ensure `.devloop/` is ignored in the target repo's `.gitignore`, creating the
 * file if absent and not duplicating an existing entry.
 *
 * @param cwd - The target repository root.
 */
export function ensureGitignore(cwd: string): void {
  const gitignorePath = path.join(cwd, ".gitignore");
  let current = "";
  if (existsSync(gitignorePath)) {
    current = readFileSync(gitignorePath, "utf8");
    const lines = current.split(/\r?\n/).map((line) => line.trim());
    if (lines.includes(GITIGNORE_ENTRY) || lines.includes(".devloop")) {
      return;
    }
  }
  const prefix = current.length > 0 && !current.endsWith("\n") ? "\n" : "";
  appendFileSync(gitignorePath, `${prefix}${GITIGNORE_ENTRY}\n`, "utf8");
}

/** Result of running `devloop init`, for programmatic callers and tests. */
export interface InitResult {
  configPath: string;
  created: boolean;
}

/**
 * Implement `devloop init`: write the default config and ensure `.devloop/` is
 * gitignored. Refuses to overwrite an existing config file.
 *
 * @param cwd - The target repository root. Defaults to the process cwd.
 * @returns The config path and whether it was newly created.
 * @throws If a config file already exists (it is left untouched).
 */
export function runInit(cwd: string = process.cwd()): InitResult {
  const configPath = path.join(cwd, CONFIG_FILENAME);
  if (existsSync(configPath)) {
    throw new Error(
      `${CONFIG_FILENAME} already exists at ${configPath}; refusing to overwrite.`,
    );
  }
  writeFileSync(configPath, DEFAULT_CONFIG_JSONC, "utf8");
  ensureGitignore(cwd);
  return { configPath, created: true };
}

/**
 * Build the commander program. Kept separate from execution so tests can
 * inspect it without side effects.
 *
 * @returns The configured commander {@link Command}.
 */
export function buildProgram(): Command {
  const program = new Command();

  program
    .name("devloop")
    .description(
      "A scripted agentic dev loop: intake -> triage -> dev agent -> checks -> independent review -> PR",
    )
    .version("0.1.0");

  program
    .command("run")
    .description("Run the end-to-end dev loop for a task")
    .argument("<task>", "The task description")
    .option("--spec <file>", "Path to a pre-written task spec file")
    .option("--gate", "Force a human gate before shipping")
    .option("--auto", "Allow autonomous shipping without a human gate")
    .option("--model <id>", "Override the dev executor model id")
    .option("--config <path>", "Path to the devloop config file")
    .option("--dry-run", "Exercise the pipeline with no API keys, binaries, or network")
    .action(async (task: string, opts: RunCliOptions) => {
      const { runCommand } = await import("./run-command.js");
      try {
        const { exitCode } = await runCommand({
          task,
          ...(opts.spec !== undefined ? { spec: opts.spec } : {}),
          ...(opts.gate !== undefined ? { gate: opts.gate } : {}),
          ...(opts.auto !== undefined ? { auto: opts.auto } : {}),
          ...(opts.model !== undefined ? { model: opts.model } : {}),
          ...(opts.config !== undefined ? { config: opts.config } : {}),
          ...(opts.dryRun !== undefined ? { dryRun: opts.dryRun } : {}),
        });
        process.exitCode = exitCode;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        process.stderr.write(`devloop run failed: ${message}\n`);
        process.exitCode = EXIT_HARD_ERROR;
      }
    });

  program
    .command("init")
    .description("Write a default devloop.config.json into the current directory")
    .action(() => {
      try {
        const { configPath } = runInit(process.cwd());
        process.stdout.write(`Created ${configPath}\n`);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        process.stderr.write(`${message}\n`);
        process.exitCode = EXIT_HARD_ERROR;
      }
    });

  return program;
}

/**
 * CLI entry point.
 *
 * @param argv - The full process argv (`process.argv`).
 */
export async function main(argv: string[]): Promise<void> {
  const program = buildProgram();
  await program.parseAsync(argv);
}
