import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  generateStructuredViaClaudeCli,
  generateTextViaClaudeCli,
} from "../src/llm/claude-cli.js";
import type { ExecFn, ExecOptions, ExecResult } from "../src/exec/types.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const structuredFixture = readFileSync(
  path.join(here, "fixtures", "claude-structured-result.json"),
  "utf8",
);

/** The schema that MATCHES the fixture's structured_output. */
const matchingSchema = z.object({
  category: z.string(),
  difficulty: z.number(),
});

/** A schema the fixture's structured_output does NOT satisfy (wrong type). */
const mismatchingSchema = z.object({
  category: z.number(),
  difficulty: z.string(),
});

function makeResult(overrides: Partial<ExecResult> = {}): ExecResult {
  return {
    exitCode: 0,
    timedOut: false,
    failed: false,
    stdout: "",
    stderr: "",
    all: undefined,
    ...overrides,
  };
}

/** A recording stub exec that returns a fixed result. */
function stubExec(result: ExecResult): {
  exec: ExecFn;
  calls: { file: string; args: readonly string[]; options?: ExecOptions }[];
} {
  const calls: { file: string; args: readonly string[]; options?: ExecOptions }[] = [];
  const exec: ExecFn = async (file, args = [], options) => {
    calls.push({ file, args, options });
    return result;
  };
  return { exec, calls };
}

describe("generateStructuredViaClaudeCli argv construction", () => {
  it("builds the probed argv: model prefix stripped, prompt + schema single elements, no --bare", async () => {
    const { exec, calls } = stubExec(makeResult({ stdout: structuredFixture }));
    await generateStructuredViaClaudeCli(
      {
        modelSpec: "claude-cli:claude-opus-4-8",
        schema: matchingSchema,
        system: "You are a classifier.",
        prompt: "Classify this task.",
      },
      { exec },
    );

    expect(calls).toHaveLength(1);
    const call = calls[0]!;
    expect(call.file).toBe("claude");
    const { args } = call;

    // -p prompt is a single element, system composed first.
    const pIndex = args.indexOf("-p");
    expect(pIndex).toBeGreaterThanOrEqual(0);
    expect(args[pIndex + 1]).toBe("You are a classifier.\n\nClassify this task.");

    // Model prefix stripped for --model.
    expect(args[args.indexOf("--model") + 1]).toBe("claude-opus-4-8");

    // JSON output + schema present; schema is a single stringified JSON element.
    expect(args[args.indexOf("--output-format") + 1]).toBe("json");
    const schemaIndex = args.indexOf("--json-schema");
    expect(schemaIndex).toBeGreaterThanOrEqual(0);
    const schemaArg = args[schemaIndex + 1]!;
    const parsedSchema = JSON.parse(schemaArg) as { properties: Record<string, unknown> };
    expect(parsedSchema.properties).toHaveProperty("category");
    expect(parsedSchema.properties).toHaveProperty("difficulty");

    // --setting-sources "" and --tools "" are each a flag followed by an empty
    // string element.
    const ssIndex = args.indexOf("--setting-sources");
    expect(ssIndex).toBeGreaterThanOrEqual(0);
    expect(args[ssIndex + 1]).toBe("");
    const toolsIndex = args.indexOf("--tools");
    expect(toolsIndex).toBeGreaterThanOrEqual(0);
    expect(args[toolsIndex + 1]).toBe("");

    // NEVER --bare (it breaks subscription-auth keychain reads).
    expect(args).not.toContain("--bare");

    // reject:false so failures surface as data; a timeout is wired.
    expect(call.options?.reject).toBe(false);
    expect(typeof call.options?.timeout).toBe("number");
  });

  it("uses the prompt alone when no system prompt is given", async () => {
    const { exec, calls } = stubExec(makeResult({ stdout: structuredFixture }));
    await generateStructuredViaClaudeCli(
      { modelSpec: "claude-cli:claude-opus-4-8", schema: matchingSchema, prompt: "Just the prompt." },
      { exec },
    );
    const { args } = calls[0]!;
    expect(args[args.indexOf("-p") + 1]).toBe("Just the prompt.");
  });

  it("honors a binary and timeout override", async () => {
    const { exec, calls } = stubExec(makeResult({ stdout: structuredFixture }));
    await generateStructuredViaClaudeCli(
      { modelSpec: "claude-cli:claude-opus-4-8", schema: matchingSchema, prompt: "x" },
      { exec, binary: "claude-next", timeoutMs: 1234 },
    );
    expect(calls[0]!.file).toBe("claude-next");
    expect(calls[0]!.options?.timeout).toBe(1234);
  });
});

describe("generateStructuredViaClaudeCli result mapping", () => {
  it("maps the fixture: object === structured_output, real costUsd, re-validation passes", async () => {
    const { exec } = stubExec(makeResult({ stdout: structuredFixture }));
    const result = await generateStructuredViaClaudeCli(
      { modelSpec: "claude-cli:claude-opus-4-8", schema: matchingSchema, prompt: "x" },
      { exec },
    );
    expect(result.object).toEqual({ category: "Backend Development", difficulty: 2 });
    expect(result.costUsd).toBeCloseTo(0.017153, 6);
    expect(result.usage.inputTokens).toBe(10);
    expect(result.usage.outputTokens).toBe(431);
  });
});

describe("generateStructuredViaClaudeCli error paths", () => {
  const args = {
    modelSpec: "claude-cli:claude-opus-4-8",
    schema: matchingSchema,
    prompt: "x",
  } as const;

  it("throws on is_error true (the Not logged in shape)", async () => {
    const notLoggedIn = JSON.stringify({
      type: "result",
      subtype: "error_during_execution",
      is_error: true,
      result: "Not logged in · Please run /login",
    });
    const { exec } = stubExec(makeResult({ exitCode: 1, failed: true, stdout: notLoggedIn }));
    await expect(generateStructuredViaClaudeCli(args, { exec })).rejects.toThrow(
      /claude-opus-4-8.*Not logged in/s,
    );
  });

  it("throws loudly when structured_output is missing", async () => {
    const noStructured = JSON.stringify({
      type: "result",
      subtype: "success",
      is_error: false,
      result: "{\"category\":\"x\",\"difficulty\":1}",
    });
    const { exec } = stubExec(makeResult({ exitCode: 0, stdout: noStructured }));
    await expect(generateStructuredViaClaudeCli(args, { exec })).rejects.toThrow(
      /no structured_output/i,
    );
  });

  it("throws on garbage (unparseable) stdout despite a zero exit", async () => {
    const { exec } = stubExec(makeResult({ exitCode: 0, stdout: "not json at all {" }));
    await expect(generateStructuredViaClaudeCli(args, { exec })).rejects.toThrow(
      /could not be parsed as JSON/i,
    );
  });

  it("falls back to a stderr tail on a non-zero exit with garbage stdout", async () => {
    const { exec } = stubExec(
      makeResult({
        exitCode: 2,
        failed: true,
        stdout: "junk",
        stderr: "fatal: the CLI exploded",
      }),
    );
    await expect(generateStructuredViaClaudeCli(args, { exec })).rejects.toThrow(
      /the CLI exploded/,
    );
  });

  it("reports a timeout explicitly", async () => {
    const { exec } = stubExec(
      makeResult({ exitCode: undefined, timedOut: true, failed: true, stdout: "" }),
    );
    await expect(
      generateStructuredViaClaudeCli(args, { exec, timeoutMs: 4321 }),
    ).rejects.toThrow(/timed out after 4321ms/i);
  });

  it("throws loudly when structured_output does not satisfy the schema (defense in depth)", async () => {
    const { exec } = stubExec(makeResult({ stdout: structuredFixture }));
    await expect(
      generateStructuredViaClaudeCli(
        { modelSpec: "claude-cli:claude-opus-4-8", schema: mismatchingSchema, prompt: "x" },
        { exec },
      ),
    ).rejects.toThrow(/does not satisfy the request schema.*claude-cli:claude-opus-4-8/s);
  });
});

describe("generateTextViaClaudeCli", () => {
  it("returns the result string and cost, with no --json-schema flag", async () => {
    const textEnvelope = JSON.stringify({
      type: "result",
      subtype: "success",
      is_error: false,
      result: "chore: tidy up the config",
      total_cost_usd: 0.004,
      usage: { input_tokens: 5, output_tokens: 12 },
    });
    const { exec, calls } = stubExec(makeResult({ stdout: textEnvelope }));
    const result = await generateTextViaClaudeCli(
      { modelSpec: "claude-cli:claude-sonnet-4-6", system: "Commit writer.", prompt: "Write it." },
      { exec },
    );

    expect(result.text).toBe("chore: tidy up the config");
    expect(result.costUsd).toBeCloseTo(0.004, 6);
    // No schema flag for the text variant.
    expect(calls[0]!.args).not.toContain("--json-schema");
    // Same prompt composition + no --bare.
    const { args } = calls[0]!;
    expect(args[args.indexOf("-p") + 1]).toBe("Commit writer.\n\nWrite it.");
    expect(args).not.toContain("--bare");
  });

  it("throws loudly on a failed run", async () => {
    const errEnvelope = JSON.stringify({
      type: "result",
      subtype: "error_during_execution",
      is_error: true,
      result: "boom",
    });
    const { exec } = stubExec(makeResult({ exitCode: 1, failed: true, stdout: errEnvelope }));
    await expect(
      generateTextViaClaudeCli({ modelSpec: "claude-cli:claude-sonnet-4-6", prompt: "x" }, { exec }),
    ).rejects.toThrow(/claude-sonnet-4-6.*boom/s);
  });
});
