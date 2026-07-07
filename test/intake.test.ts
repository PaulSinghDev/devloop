import { describe, expect, it, vi } from "vitest";
import type { GenerateFn } from "../src/llm/types.js";
import {
  IntakeCancelledError,
  PROMPT_CANCELLED,
  runIntake,
  runIntakeFromSpecFile,
  type Prompter,
} from "../src/pipeline/intake.js";
import type { IntakeResult, TaskSpec } from "../src/schemas.js";
import { emptyUsage, queueGenerate } from "./helpers/mock-generate.js";

const MODEL = "anthropic:claude-sonnet-4-6";

const spec: TaskSpec = {
  title: "Add health endpoint",
  goal: "Expose /health returning 200",
  context: "Existing express app",
  constraints: [],
  definitionOfDone: ["GET /health returns 200"],
  assumptions: [],
};

const ready = (s: TaskSpec = spec): IntakeResult => ({ ready: true, questions: [], spec: s });
const notReady = (questions: string[]): IntakeResult => ({ ready: false, questions });

/** A prompter that fails the test if it is ever consulted. */
const neverPrompter: Prompter = {
  ask: vi.fn(async () => {
    throw new Error("prompter must not be called");
  }),
};

describe("runIntake — ready immediately", () => {
  it("returns the spec without consulting the prompter", async () => {
    const { generate, calls } = queueGenerate([ready()]);
    const result = await runIntake("task", { modelSpec: MODEL, generate, prompter: neverPrompter });
    expect(result).toEqual(spec);
    expect(calls).toHaveLength(1);
    expect(neverPrompter.ask).not.toHaveBeenCalled();
  });
});

describe("runIntake — interactive rounds", () => {
  it("asks the model's questions and feeds answers into the next call", async () => {
    const { generate, calls } = queueGenerate([notReady(["What port?"]), ready()]);
    const asked: string[] = [];
    const prompter: Prompter = {
      ask: async (q) => {
        asked.push(q);
        return "port 8080";
      },
    };
    const result = await runIntake("task", { modelSpec: MODEL, generate, prompter });
    expect(result).toEqual(spec);
    expect(asked).toEqual(["What port?"]);
    // The second call's prompt carries both the question and the answer.
    expect(calls).toHaveLength(2);
    expect(calls[1]!.prompt).toContain("What port?");
    expect(calls[1]!.prompt).toContain("port 8080");
  });

  it("caps interactive rounds at 2, then forces a spec and code-merges unanswered questions", async () => {
    const { generate, calls } = queueGenerate([
      notReady(["q1"]),
      notReady(["q2"]),
      notReady(["q4", "q5"]),
      ready(),
    ]);
    const asked: string[] = [];
    const prompter: Prompter = {
      ask: async (q) => {
        asked.push(q);
        return `answer-to-${q}`;
      },
    };
    const result = await runIntake("task", { modelSpec: MODEL, generate, prompter });

    // Only the first two rounds' questions were put to the user (cap reached).
    expect(asked).toEqual(["q1", "q2"]);
    // Four model calls: initial, round-1, round-2, forced.
    expect(calls).toHaveLength(4);
    expect(calls[3]!.prompt).toContain("clarification limit");
    // Still-unanswered questions were merged into assumptions IN CODE.
    expect(result.assumptions.some((a) => a.includes("q4"))).toBe(true);
    expect(result.assumptions.some((a) => a.includes("q5"))).toBe(true);
  });
});

describe("runIntake — one-retry failure policy", () => {
  it("retries the intake call exactly once on failure", async () => {
    let n = 0;
    const generate = (async () => {
      n += 1;
      if (n === 1) throw new Error("transient boom");
      return { object: ready(), usage: emptyUsage() };
    }) as GenerateFn;
    const result = await runIntake("task", { modelSpec: MODEL, generate, prompter: neverPrompter });
    expect(result).toEqual(spec);
    expect(n).toBe(2);
  });

  it("aborts loudly after two consecutive failures", async () => {
    let n = 0;
    const generate = (async () => {
      n += 1;
      throw new Error("hard boom");
    }) as GenerateFn;
    await expect(
      runIntake("task", { modelSpec: MODEL, generate, prompter: neverPrompter }),
    ).rejects.toThrow(/failed after one retry/);
    expect(n).toBe(2);
  });
});

describe("runIntake — cancellation", () => {
  it("aborts cleanly when the user cancels a prompt", async () => {
    const { generate } = queueGenerate([notReady(["q1"])]);
    const prompter: Prompter = { ask: async () => PROMPT_CANCELLED };
    await expect(
      runIntake("task", { modelSpec: MODEL, generate, prompter }),
    ).rejects.toBeInstanceOf(IntakeCancelledError);
  });
});

describe("runIntakeFromSpecFile", () => {
  it("structures a spec document in one call without any prompter", async () => {
    const { generate, calls } = queueGenerate([spec]);
    const result = await runIntakeFromSpecFile("# Spec\nDo the thing", {
      modelSpec: MODEL,
      generate,
    });
    expect(result).toEqual(spec);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.prompt).toContain("Do the thing");
  });
});
