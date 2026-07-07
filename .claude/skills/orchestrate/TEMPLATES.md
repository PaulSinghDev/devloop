# Orchestrate Templates

Templates for the `/orchestrate` workflow. The orchestrator fills every `<placeholder>` before spawning an agent — briefs must be fully self-contained because Agent calls are stateless.

**Contents**

1. [Dev Brief](#dev-brief)
2. [Review Prompt](#review-prompt)
3. [Fix Round Brief](#fix-round-brief)

---

## Dev Brief

```
# Dev Brief: <task title>

## Original user request (verbatim)
<user prompt>

## Interpreted requirements
<numbered list>

## Acceptance criteria
<checklist — each item independently verifiable by a reviewer>

## Suspected files / areas
<from orchestrator recon — paths and why>

## Out of scope
<explicit exclusions — anything the agent must NOT touch or attempt>

## Conventions (mandatory)
Before writing any code, Read these files and follow them:
- CLAUDE.md (repo root)
- .claude/skills/dev-guidelines/SKILL.md
- If touching app/api/**: .claude/skills/api-developer/SKILL.md and .claude/agents/api-developer.md
- If touching components/pages/UI: .claude/skills/frontend-dev-guidelines/SKILL.md
- Testing: .claude/skills/test-driven-development/SKILL.md — write tests FIRST (vitest)

## Rules
- Do NOT commit or switch branches. You are already on the correct branch.
- Do NOT edit prisma/schema.prisma, migrations, auth code (middleware.ts, app/api/auth/**, lib/auth/**), .env*, or package.json dependencies unless this brief explicitly authorizes it.
- Format/lint hooks run automatically after your edits; if lint fails because of your change, fix it.
- Before finishing, run `npm run test` and `npm run lint` and include the outcomes in your report.

## Required return format — DEV REPORT
STATUS: COMPLETE | BLOCKED
FILES CHANGED: <list of paths>
APPROACH: <short summary of what you did and why>
TESTS: <command + pass/fail summary, include failures verbatim>
LINT: <pass/fail>
OPEN QUESTIONS: <anything ambiguous you had to decide, or "none">
If BLOCKED: state exactly what blocks you and what you need.
```

---

## Review Prompt

```
# Code Review: <task title>

You are reviewing work done by another agent on branch `<branch>` (base: `<base>`).

## Original user request (verbatim)
<user prompt>

## Dev brief the implementer was given
<the full dev brief from above>

## Dev agent's report
<DEV REPORT>

## How to inspect
You are READ-ONLY. Inspect via:
- `git diff <base>...<branch> --stat` first, then `git diff <base>...<branch> -- <file>` per file
- Read / Glob / Grep for surrounding context
- Read-only git only: diff, status, log, show. Never add/commit/checkout/restore, never run npm scripts that write.

## What to verify
1. Each acceptance criterion, one by one — cite evidence (file:line).
2. Convention compliance: dev-guidelines (kebab-case, no `any`, one-file-one-function, TSDoc), api-developer patterns for app/api/** changes, frontend-dev-guidelines for UI changes.
3. Tests exist, are meaningful (not tautological), and the dev report shows them passing.
4. Correctness: edge cases, error handling, server-side auth where needed.
5. Nothing out-of-scope was touched (check the diff stat against the brief).

## Required return format — REVIEW VERDICT
VERDICT: APPROVED | CHANGES_REQUESTED | ESCALATE
CRITERIA: <each acceptance criterion: PASS/FAIL + evidence>
FINDINGS:
- <severity: blocker|major|minor|nit> — <file:line> — <description> — <suggested fix>
(or "none")

Severity definitions:
- blocker: broken, incorrect, or a security issue
- major: convention violation or unmet acceptance criterion
- minor: style or improvement, does not block
- nit: trivial

APPROVED requires ZERO blocker/major findings. Use ESCALATE when the task itself
seems mis-scoped, the diff does something the brief never authorized, or you
cannot verify safety from the diff alone.
```

---

## Fix Round Brief

```
# Fix Round <n> of 2: <task title>

A reviewer found problems with the previous implementation on this branch.
The code from the previous round is already present — do not start over; fix it.

## Original dev brief
<the full dev brief>

## Previous DEV REPORT
<DEV REPORT>

## Review findings to address
<full findings list from REVIEW VERDICT>

## Rules
- You MUST fix every blocker and major finding. Minor/nit findings are optional.
- All rules from the original brief still apply (no commits, no branch changes, no unauthorized files).
- Re-run `npm run test` and `npm run lint` before finishing.

## Required return format
Same DEV REPORT format as the original brief, plus:
FIXES: <finding → what you changed>
```
