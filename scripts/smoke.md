# devloop live smoke test

A hands-on, end-to-end check that devloop actually ships a PR and that its
safety mechanisms engage. This is a **live** test: it uses real Claude Code, real
`gh`, and a real remote. By default it needs **no provider API key** — the
judgment slots run through your Claude Code login (`claude-cli:*`). Run it against
a **scratch repository you do not care about** — never a repo with secrets or
production credentials (see the security warning in the README).

Every step lists what to do and what you should observe. Times/costs are small
but non-zero.

## 0. Prerequisites

- **Claude Code** installed and authenticated: `claude --version` works and you
  have run `claude` at least once to log in. This login powers **both** the dev
  executor and the default `claude-cli:*` judgment slots — **no API key required.**
- **GitHub CLI** authenticated: `gh auth login` completed; `gh auth status` is green.
- **A scratch repo with a remote and basic checks.** For example:
  ```sh
  gh repo create my-devloop-scratch --private --clone
  cd my-devloop-scratch
  npm init -y
  # add a trivial always-green check so the loop has something to run:
  npm pkg set scripts.typecheck="node -e \"process.exit(0)\""
  npm pkg set scripts.lint="node -e \"process.exit(0)\""
  npm pkg set scripts.test="node -e \"process.exit(0)\""
  git add -A && git commit -m "scratch scaffold" && git push -u origin main
  devloop init
  git add -A && git commit -m "add devloop config" && git push
  ```

Keep the run directory path handy: everything lands under `.devloop/runs/<id>/`.

## 1. Happy path — a simple task to a real PR

```sh
devloop run "Add a README section titled 'Status' that says the project is a work in progress, with a test-free doc-only change"
```

**Expect:**
- Interactive intake may ask a question or two; answer them.
- The loop runs one (maybe two) iterations; checks go green; the review passes.
- Because the change is doc-only and safe, triage likely recommends `auto` and it
  ships without a gate.
- Terminal output ends with `Shipped: <PR url>` and a `Total dev cost: $X.XX` line.
- Exit code `0` (`echo $?`).
- `gh pr view` opens the PR; its body has **Goal, Definition of done, Review
  summary, Remaining minor issues, Checks, and Run** sections.

**Artifacts to check** in `.devloop/runs/<id>/`:
- `spec.json`, `plan.json`, `events.jsonl`, `result.json` (`"status": "shipped"`).
- `iteration-1/dev-result.json`, `iteration-1/checks.txt`, `iteration-1/verdict.json`.

Clean up the branch/PR when done if you like.

## 2. Probe: forced review failure + resume proof (same session id)

Goal: make the **first** review fail so the loop iterates, and prove iteration 2
**resumed** the same executor session.

Option A — a rubric-hostile task: give a task whose definition of done is easy to
get subtly wrong, e.g.

```sh
devloop run "Add a function slugify(s) in src/slug.js AND a test asserting slugify('A B!') === 'a-b'. The test MUST cover the trailing-punctuation case explicitly."
```

Option B — a strict check: temporarily add a check to `devloop.config.json` that
the first attempt is likely to fail (e.g. a lint rule), then run any task.

**Expect:**
- `iteration-1/verdict.json` contains a `blocker` or `major` issue (review failed),
  or `iteration-1/checks.txt` shows a red check.
- The loop composes feedback and runs **iteration-2**.
- **Resume proof:** open both `iteration-1/dev-result.json` and
  `iteration-2/dev-result.json` and confirm the **same `session_id`** appears in
  each `raw` payload — iteration 2 continued the prior session rather than starting
  fresh. `events.jsonl` also shows a `model_escalated` event after the first failed
  review.

## 3. Probe: protected path forces a gate even with `--auto`

Goal: prove the tighten-only rule — a guardrail hit engages the human gate even
when you asked to ship automatically.

Point a task at a protected path (default globs include `**/auth/**`,
`.github/**`, `**/Dockerfile`), e.g.:

```sh
devloop run "Add a GitHub Actions workflow at .github/workflows/ci.yml that runs npm test" --auto
```

**Expect:**
- Despite `--auto`, the run **stops at the human gate**: you see
  `=== Human gate: review required before shipping ===`, a diff stat, and a
  **Gate reasons** line naming the protected path.
- Decline it (answer no / Ctrl-C). Exit code `2`.
- `result.json` shows `"status": "gate_declined"`; a `HANDOFF.md` is written; the
  branch is preserved and **no PR was opened**.

## 4. Probe: a red check produces no verdict and no PR

Goal: prove the reviewer is never called while checks are red, and nothing ships.

Make a check that always fails, then run a task:

```sh
npm pkg set scripts.test="node -e \"process.exit(1)\""
git add -A && git commit -m "temporarily break tests" && git push
devloop run "Add any small change to README"
```

**Expect:**
- Every iteration's `checks.txt` shows the failing `test` check.
- **No `verdict.json`** is written in any iteration (the reviewer was never
  called — review only runs when all checks are green).
- The loop escalates (`repeated identical failure` or `iteration cap reached`).
- Exit code `2`, `result.json` `"status": "escalated"`, **no PR**, `HANDOFF.md`
  present.
- Restore your test script afterwards.

## 5. Probe: the cost line always prints

Across steps 1–4, confirm every run prints a final cost line — on the shipped
path, the escalated path, and the declined-gate path. With the default
`claude-cli:*` judgment slots this is priced, e.g.
`Total cost: $1.77 (dev $1.42 + judgment $0.35)`, and `result.json` carries both
`costUsd` and `judgmentCostUsd`. Judgment token usage is also visible as
`judgment_usage` entries in `events.jsonl`.

## 6. Optional: swap a slot to an AI SDK provider (needs a key)

To exercise the AI SDK path, point one judgment slot at a direct provider and
supply its key. Edit `devloop.config.json`:

```jsonc
"review": "anthropic:claude-opus-4-8"   // was "claude-cli:claude-opus-4-8"
```

Then export the matching key and run any task:

```sh
export ANTHROPIC_API_KEY=sk-ant-...
devloop run "Add any small change to README"
```

**Expect:**
- The run still completes, but the `review` call now goes through the AI SDK.
- Because AI SDK usage is **not priced**, the cost line keeps the unpriced caveat
  for that portion, e.g.
  `Total dev cost: $1.42 (... judgment-call token usage ... unpriced ...)`.
- Without the key set, the run fails at the review step with a provider auth
  error — proof the key is only needed for the non-`claude-cli:` slot. Restore the
  slot to `claude-cli:*` when done.

## Expected artifacts checklist

For a completed run under `.devloop/runs/<id>/`:

- [ ] `spec.json` — the structured task.
- [ ] `plan.json` — brief, rubric, autonomy, risk notes.
- [ ] `events.jsonl` — state transitions incl. `judgment_usage`, and
      `model_escalated` if a review failed.
- [ ] `result.json` — terminal status matching the outcome.
- [ ] `iteration-<n>/dev-result.json` — with a `session_id` (same across
      iterations = resume).
- [ ] `iteration-<n>/checks.txt` — check statuses and output.
- [ ] `iteration-<n>/verdict.json` — **present only when checks were green**.
- [ ] `iteration-<n>/feedback.md` — present when an iteration failed.
- [ ] `HANDOFF.md` — present on escalation or a declined gate.
- [ ] A `Total dev cost:` line in the terminal output.
