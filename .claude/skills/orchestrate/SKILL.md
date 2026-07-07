---
name: orchestrate
description: Autonomous end-to-end coding orchestrator. Analyzes a task prompt, triages whether AI agents can complete it end-to-end, selects the dev model (sonnet vs opus), writes a dev brief and review prompt, runs a dev-implementer subagent then a code-reviewer subagent with a capped fix loop, and opens a draft PR on approval or escalates to the user. Keywords - orchestrate, orchestrator, autonomous, hands-off, end-to-end, agent workflow, dev agent, review agent, draft PR.
---

# Orchestrate Workflow

Run a coding task end-to-end with AI agents: triage → brief → dev agent → review agent → draft PR or hand-off.

## Critical Constraints

- **This skill runs in the MAIN session.** Subagents cannot spawn subagents — never delegate the orchestration itself to an agent. You (the main session) do the analysis, triage, brief-writing, and gating; you spawn workers via the Agent tool.
- Spawn workers with the Agent tool: `subagent_type: "dev-implementer"` or `"code-reviewer"`, with an explicit `model` param (`"sonnet"` or `"opus"`).
- **Agent calls are stateless.** Every brief must be fully self-contained — the worker sees nothing of this conversation.
- The branch must exist BEFORE the dev agent runs — the `check-branch.sh` PreToolUse hook blocks edits on `main`/`master`.
- PostToolUse hooks run `npm run format` + `npm run lint` after every subagent edit. This is expected; the dev agent is instructed to fix lint failures it causes.

## Step 0 — Preflight

1. `gh auth status` — if it fails, STOP and tell the user to run `gh auth login` (suggest typing `! gh auth login` so it runs interactively). Do not proceed to any other step.
2. `git status --porcelain` — require a clean tree. If dirty, stop and ask the user how to proceed.
3. Record the base branch (normally `main`) and current branch.

## Step 1 — Analyze the Prompt

1. Restate the task as concrete requirements.
2. Derive explicit, testable **acceptance criteria** (a checklist the reviewer will verify one by one).
3. If requirements are materially ambiguous, ask the user targeted questions **once** (AskUserQuestion). If still ambiguous after that exchange, triage as NEEDS_HUMAN_REVIEW.

## Step 2 — Quick Recon

Cheap Glob/Grep in the main session (do not spawn an agent for this): identify the files/areas the task will likely touch. This feeds the triage decision, the model choice, and the brief's "suspected files" section.

## Step 3 — Triage: E2E_ELIGIBLE vs NEEDS_HUMAN_REVIEW

Triage as **NEEDS_HUMAN_REVIEW** if the task touches ANY of:

- `prisma/schema.prisma` or `prisma/migrations/**`, or requires `prisma migrate` / `db push`
- Auth: `middleware.ts`, `app/api/auth/**`, NextAuth/JWT config, session handling, `lib/auth/**`
- Secrets or environment files (`.env*`), payment logic, or destructive data operations
- Dependency changes in `package.json`
- An estimated **more than 8 files** changed
- Requirements that stayed ambiguous after one clarifying exchange

Otherwise: **E2E_ELIGIBLE**.

NEEDS_HUMAN_REVIEW still runs the full dev → review flow; it just STOPS before the PR and hands the branch to the user instead.

Record the decision and a one-line reason.

## Step 4 — Pick the Dev Model

- **sonnet**: single domain (one of API / UI / util / tests), ≤5 files, an existing pattern in the repo to copy (another handler, component, hook), mechanical changes, test additions.
- **opus**: cross-cutting changes (API + UI + data flow), refactors, async/concurrency/state complexity, no reference pattern to follow.
- The reviewer runs on the **same model tier** as the dev agent.
- Fix round 2 always upgrades the dev agent to **opus**.

Tell the user the triage decision + model choice + reasons before proceeding.

## Step 5 — Create the Branch

Follow the start-task procedure (before ANY agent runs):

```bash
git checkout -b feat/<kebab-task>   # or fix/<kebab-task>
git push -u origin <branch>
```

## Step 6 — Write the Dev Brief and Review Prompt

Use the templates in [TEMPLATES.md](TEMPLATES.md). Write **both now** — locking the review prompt before implementation keeps the review criteria unbiased by how the dev agent happened to build it.

## Step 7 — Run the Dev Agent

Agent tool: `subagent_type: "dev-implementer"`, `model: <choice from step 4>`, prompt = the full Dev Brief.

## Step 8 — Validate the DEV REPORT

The dev agent must return a DEV REPORT (format in TEMPLATES.md).

- `STATUS: BLOCKED` or malformed report → retry **once** with a clarified brief addressing the blocker. If still blocked, go to Step 12.
- `STATUS: COMPLETE` → sanity-check in the main session: `git diff <base> --stat` should roughly match the report's file list, and the report must show passing test/lint output.

## Step 9 — Run the Review Agent

Agent tool: `subagent_type: "code-reviewer"`, `model: <same tier as dev>`, prompt = the Review Prompt from Step 6 plus the branch name, base branch, and the DEV REPORT.

## Step 10 — Fix Loop (max 2 rounds)

On `VERDICT: CHANGES_REQUESTED`:

1. Build a Fix Round Brief (TEMPLATES.md): original brief + DEV REPORT + the full findings list. Only blocker/major findings must be fixed.
2. Spawn `dev-implementer` again — **round 2 uses `model: "opus"`** regardless of the original choice.
3. Re-run `code-reviewer` with the same review prompt plus a note of the prior findings and what was claimed fixed.

On `VERDICT: ESCALATE` at any point → Step 12. After 2 fix rounds without APPROVED → Step 12.

## Step 11 — On APPROVED

**If E2E_ELIGIBLE:**

1. Stage everything and commit with a conventional commit message (see dev-guidelines; link the Linear ticket if one was given). Never add a Co-Authored-By trailer.
2. `git push`
3. `gh pr create --draft --title "<type>: <summary>" --body "<body>"` — body contains: the brief's requirements/acceptance criteria, the final REVIEW VERDICT summary, and test results.
4. Report the PR link to the user.

**If NEEDS_HUMAN_REVIEW:** do NOT commit or create a PR. Present: branch name, `git diff <base> --stat`, the DEV REPORT, the REVIEW VERDICT, and ask the user to review.

## Step 12 — Escalation

When blocked, escalating, or failing after 2 fix rounds, present the full state and hand off:

- Triage decision + reason, branch name
- `git diff <base> --stat`
- Latest DEV REPORT
- Unresolved findings (with severities)
- What you recommend the user do next

## Step 13 — Final Summary

Always end with the CLAUDE.md summary format: **Task / Reasoning / Action / Your action**.

## Hand-off Contracts (summary)

Full templates in [TEMPLATES.md](TEMPLATES.md).

- **DEV REPORT** (from dev-implementer): `STATUS: COMPLETE | BLOCKED`, files changed, approach summary, test + lint results, open questions.
- **REVIEW VERDICT** (from code-reviewer): `VERDICT: APPROVED | CHANGES_REQUESTED | ESCALATE`, findings as `severity — file:line — description — suggested fix`. APPROVED requires zero blocker/major findings.
- If a worker returns a malformed report, re-prompt it once demanding the exact format before treating the run as failed.
