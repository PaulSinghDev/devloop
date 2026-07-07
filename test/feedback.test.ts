import { describe, expect, it } from "vitest";
import type { CheckResult } from "../src/exec/checks.js";
import {
  composeChecksFeedback,
  composeDevFailureFeedback,
  composeReviewFeedback,
} from "../src/pipeline/feedback.js";
import type { ReviewVerdict } from "../src/schemas.js";

describe("composeReviewFeedback", () => {
  const verdict: ReviewVerdict = {
    summary: "Needs work",
    issues: [
      {
        severity: "blocker",
        file: "src/app.ts",
        description: "Endpoint missing",
        requiredChange: "Add GET /health",
      },
      { severity: "minor", description: "naming nit", requiredChange: "rename foo" },
    ],
  };

  it("lists every issue with severity, file, description, and required change", () => {
    const out = composeReviewFeedback(verdict);
    expect(out).toContain("Needs work");
    expect(out).toContain("(blocker)");
    expect(out).toContain("[src/app.ts]");
    expect(out).toContain("Endpoint missing");
    expect(out).toContain("Add GET /health");
    expect(out).toContain("(minor)");
  });

  it("instructs the agent not to commit", () => {
    expect(composeReviewFeedback(verdict)).toContain("Do NOT create any git commits");
  });

  it("is deterministic", () => {
    expect(composeReviewFeedback(verdict)).toBe(composeReviewFeedback(verdict));
  });
});

describe("composeChecksFeedback", () => {
  const failed: CheckResult[] = [
    { name: "test", cmd: "npm test", exitCode: 1, output: "AssertionError: expected 200", durationMs: 3 },
  ];

  it("lists each failing check with name, exit code, and output tail", () => {
    const out = composeChecksFeedback(failed);
    expect(out).toContain("test");
    expect(out).toContain("exit 1");
    expect(out).toContain("npm test");
    expect(out).toContain("AssertionError: expected 200");
    expect(out).toContain("Do NOT create any git commits");
  });
});

describe("composeDevFailureFeedback", () => {
  it("relays the failure reason and asks the agent to continue", () => {
    const out = composeDevFailureFeedback("timed out after 30m");
    expect(out).toContain("timed out after 30m");
    expect(out).toContain("Continue");
    expect(out).toContain("Do NOT create any git commits");
  });
});
