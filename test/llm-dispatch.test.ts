import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

/**
 * Dispatch tests: prove `generateStructured` / `generateText` route
 * `claude-cli:*` specs to the CLI implementation and everything else through the
 * AI SDK path — with both sides mocked so NO real claude/binary/network is ever
 * touched. The real `CLAUDE_CLI_PREFIX` is preserved so the routing predicate is
 * exercised, not stubbed.
 */

const cliStructuredSpy = vi.fn();
const cliTextSpy = vi.fn();
vi.mock("../src/llm/claude-cli.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/llm/claude-cli.js")>();
  return {
    ...actual,
    generateStructuredViaClaudeCli: (...args: unknown[]) => cliStructuredSpy(...args),
    generateTextViaClaudeCli: (...args: unknown[]) => cliTextSpy(...args),
  };
});

const generateObjectSpy = vi.fn();
const aiGenerateTextSpy = vi.fn();
vi.mock("ai", async (importOriginal) => {
  const actual = await importOriginal<typeof import("ai")>();
  return {
    ...actual,
    generateObject: (...args: unknown[]) => generateObjectSpy(...args),
    generateText: (...args: unknown[]) => aiGenerateTextSpy(...args),
  };
});

const { generateStructured } = await import("../src/llm/registry.js");
const { generateText } = await import("../src/llm/generate-text.js");

const schema = z.object({ ok: z.boolean() });

beforeEach(() => {
  cliStructuredSpy.mockReset();
  cliTextSpy.mockReset();
  generateObjectSpy.mockReset();
  aiGenerateTextSpy.mockReset();
});

describe("generateStructured dispatch", () => {
  it("routes claude-cli:* specs to the CLI implementation", async () => {
    cliStructuredSpy.mockResolvedValue({ object: { ok: true }, usage: {}, costUsd: 0.02 });
    const result = await generateStructured({
      modelSpec: "claude-cli:claude-opus-4-8",
      schema,
      prompt: "x",
    });
    expect(cliStructuredSpy).toHaveBeenCalledOnce();
    expect(generateObjectSpy).not.toHaveBeenCalled();
    expect(result.costUsd).toBe(0.02);
  });

  it("routes anthropic:* specs through the AI SDK (generateObject), never the CLI", async () => {
    generateObjectSpy.mockResolvedValue({ object: { ok: true }, usage: { inputTokens: 1 } });
    await generateStructured({ modelSpec: "anthropic:claude-opus-4-8", schema, prompt: "x" });
    expect(generateObjectSpy).toHaveBeenCalledOnce();
    expect(cliStructuredSpy).not.toHaveBeenCalled();
  });
});

describe("generateText dispatch", () => {
  it("routes claude-cli:* specs to the CLI implementation", async () => {
    cliTextSpy.mockResolvedValue({ text: "chore: x", costUsd: 0.003 });
    const result = await generateText({ modelSpec: "claude-cli:claude-sonnet-4-6", prompt: "x" });
    expect(cliTextSpy).toHaveBeenCalledOnce();
    expect(aiGenerateTextSpy).not.toHaveBeenCalled();
    expect(result.costUsd).toBe(0.003);
  });

  it("routes anthropic:* specs through the AI SDK (generateText), never the CLI", async () => {
    aiGenerateTextSpy.mockResolvedValue({ text: "chore: x", usage: { inputTokens: 1 } });
    await generateText({ modelSpec: "anthropic:claude-opus-4-8", prompt: "x" });
    expect(aiGenerateTextSpy).toHaveBeenCalledOnce();
    expect(cliTextSpy).not.toHaveBeenCalled();
  });
});
