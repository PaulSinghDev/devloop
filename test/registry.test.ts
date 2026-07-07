import { describe, expect, it } from "vitest";
import { resolveModel } from "../src/llm/registry.js";

describe("resolveModel", () => {
  it("resolves an anthropic spec to a model exposing the model id", () => {
    const model = resolveModel("anthropic:claude-opus-4-8");
    expect(model).toBeTruthy();
    expect((model as { modelId: string }).modelId).toBe("claude-opus-4-8");
  });

  it("resolves an openai spec", () => {
    const model = resolveModel("openai:gpt-5");
    expect(model).toBeTruthy();
    expect((model as { modelId: string }).modelId).toBe("gpt-5");
  });

  it("resolves a google spec", () => {
    const model = resolveModel("google:gemini-2.5-pro");
    expect(model).toBeTruthy();
    expect((model as { modelId: string }).modelId).toBe("gemini-2.5-pro");
  });

  it("throws an actionable error for an unknown provider", () => {
    expect(() => resolveModel("foo:bar")).toThrowError(/Unknown model provider "foo"/);
    expect(() => resolveModel("foo:bar")).toThrowError(/anthropic:|openai:|google:/);
  });

  it("throws an actionable error for a spec without a colon", () => {
    expect(() => resolveModel("nocolon")).toThrowError(/Malformed model spec "nocolon"/);
    expect(() => resolveModel("nocolon")).toThrowError(/provider:modelId/);
  });

  it("rejects an empty provider or empty model id", () => {
    expect(() => resolveModel(":bar")).toThrowError(/Malformed model spec/);
    expect(() => resolveModel("anthropic:")).toThrowError(/Malformed model spec/);
  });
});
