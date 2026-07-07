import { describe, expect, it } from "vitest";
import {
  IntakeResult,
  ReviewIssue,
  ReviewVerdict,
  isPassingVerdict,
  type TaskSpec,
} from "../src/schemas.js";

const validSpec: TaskSpec = {
  title: "t",
  goal: "g",
  context: "c",
  constraints: [],
  definitionOfDone: ["done"],
  assumptions: [],
};

describe("IntakeResult refine", () => {
  it("rejects ready=true without a spec", () => {
    const result = IntakeResult.safeParse({ ready: true, questions: [] });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.some((i) => i.path.includes("spec"))).toBe(true);
    }
  });

  it("accepts ready=true with a spec", () => {
    const result = IntakeResult.safeParse({
      ready: true,
      questions: [],
      spec: validSpec,
    });
    expect(result.success).toBe(true);
  });

  it("accepts ready=false without a spec", () => {
    const result = IntakeResult.safeParse({
      ready: false,
      questions: ["what framework?"],
    });
    expect(result.success).toBe(true);
  });

  it("rejects more than 5 questions", () => {
    const result = IntakeResult.safeParse({
      ready: false,
      questions: ["a", "b", "c", "d", "e", "f"],
    });
    expect(result.success).toBe(false);
  });
});

describe("severity enums", () => {
  it("rejects unknown ReviewIssue severity", () => {
    const result = ReviewIssue.safeParse({
      severity: "catastrophic",
      description: "d",
      requiredChange: "r",
    });
    expect(result.success).toBe(false);
  });

  it("accepts a known severity and optional file", () => {
    const result = ReviewIssue.safeParse({
      severity: "major",
      file: "src/x.ts",
      description: "d",
      requiredChange: "r",
    });
    expect(result.success).toBe(true);
  });
});

describe("isPassingVerdict", () => {
  const verdict = (severities: Array<ReviewVerdict["issues"][number]["severity"]>): ReviewVerdict => ({
    summary: "s",
    issues: severities.map((severity) => ({
      severity,
      description: "d",
      requiredChange: "r",
    })),
  });

  it("passes with empty issues", () => {
    expect(isPassingVerdict(verdict([]))).toBe(true);
  });

  it("passes with only minor issues", () => {
    expect(isPassingVerdict(verdict(["minor", "minor"]))).toBe(true);
  });

  it("fails with a major issue", () => {
    expect(isPassingVerdict(verdict(["minor", "major"]))).toBe(false);
  });

  it("fails with a blocker issue", () => {
    expect(isPassingVerdict(verdict(["blocker"]))).toBe(false);
  });
});
