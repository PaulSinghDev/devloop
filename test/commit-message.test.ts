import { describe, expect, it } from "vitest";
import type { GenerateTextFn } from "../src/llm/generate-text.js";
import { generateCommitMessage } from "../src/pipeline/commit-message.js";

const diffStat = "1 file(s) changed, +3/-0\n  src/app.ts";

describe("generateCommitMessage", () => {
  it("uses the model's text on the success path", async () => {
    const generateText: GenerateTextFn = async () => ({
      text: "feat: add health endpoint\n\nExpose GET /health returning 200.",
    });
    const events: Array<{ name: string; data: unknown }> = [];

    const message = await generateCommitMessage({
      diffStat,
      title: "Add a health endpoint",
      modelSpec: "anthropic:claude-opus-4-8",
      generateText,
      logEvent: (name, data) => events.push({ name, data }),
    });

    expect(message.title).toBe("feat: add health endpoint");
    expect(message.body).toContain("Expose GET /health");
    expect(message.usedFallback).toBe(false);
    expect(events.map((e) => e.name)).not.toContain("commit_message_fallback");
  });

  it("passes the diff stat and title into the prompt", async () => {
    let seenPrompt = "";
    const generateText: GenerateTextFn = async ({ prompt }) => {
      seenPrompt = prompt;
      return { text: "chore: tidy" };
    };
    await generateCommitMessage({
      diffStat,
      title: "Tidy things up",
      modelSpec: "anthropic:claude-opus-4-8",
      generateText,
    });
    expect(seenPrompt).toContain("Tidy things up");
    expect(seenPrompt).toContain("src/app.ts");
  });

  it("falls back to feat: <title> and logs an event when the model throws", async () => {
    const generateText: GenerateTextFn = async () => {
      throw new Error("provider exploded");
    };
    const events: Array<{ name: string; data: unknown }> = [];

    const message = await generateCommitMessage({
      diffStat,
      title: "Add a health endpoint",
      modelSpec: "anthropic:claude-opus-4-8",
      generateText,
      logEvent: (name, data) => events.push({ name, data }),
    });

    expect(message.title).toBe("feat: Add a health endpoint");
    expect(message.body).toBe("");
    expect(message.usedFallback).toBe(true);
    expect(events.map((e) => e.name)).toContain("commit_message_fallback");
  });

  it("falls back when the model returns only whitespace", async () => {
    const generateText: GenerateTextFn = async () => ({ text: "   \n  " });
    const message = await generateCommitMessage({
      diffStat,
      title: "Empty response case",
      modelSpec: "anthropic:claude-opus-4-8",
      generateText,
    });
    expect(message.title).toBe("feat: Empty response case");
    expect(message.usedFallback).toBe(true);
  });
});
