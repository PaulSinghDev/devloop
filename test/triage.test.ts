import { describe, expect, it } from "vitest";
import { runTriage } from "../src/pipeline/triage.js";
import { TaskSpec, type TaskSpec as TaskSpecType, type TriagePlan } from "../src/schemas.js";
import { queueGenerate } from "./helpers/mock-generate.js";

const MODEL = "anthropic:claude-opus-4-8";

const spec: TaskSpecType = {
  title: "Add rate limiting",
  goal: "Throttle the public API to 100 req/min per key",
  context: "Express service behind a load balancer",
  constraints: ["No new external dependencies"],
  definitionOfDone: ["Requests over the limit receive HTTP 429", "Limit is configurable"],
  assumptions: ["Redis is available"],
};

const plan: TriagePlan = {
  autonomy: "auto",
  devBrief: "Implement a token-bucket limiter.",
  reviewRubric: "429 returned over the limit; configurable threshold.",
  assumptions: [],
  riskNotes: [],
};

describe("runTriage", () => {
  it("returns a validated TriagePlan", async () => {
    const { generate } = queueGenerate([plan]);
    const result = await runTriage(spec, { modelSpec: MODEL, generate });
    expect(result).toEqual(plan);
  });

  it("embeds the spec JSON verbatim and the required brief/rubric constraints", async () => {
    const { generate, calls } = queueGenerate([plan]);
    await runTriage(spec, { modelSpec: MODEL, generate });
    const { prompt } = calls[0]!;

    // Spec embedded verbatim (including definitionOfDone).
    expect(prompt).toContain(JSON.stringify(TaskSpec.parse(spec), null, 2));
    expect(prompt).toContain("Requests over the limit receive HTTP 429");

    // Dev-brief instruction contract.
    expect(prompt).toContain("already-checked-out branch");
    expect(prompt).toContain("NEVER commit");
    expect(prompt).toContain("Run the relevant tests locally");
    expect(prompt).toContain("summary of the changes");

    // Rubric-before-code framing.
    expect(prompt).toContain("before any code exists");
  });
});
