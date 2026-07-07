---
name: nielsen-share-of-voice
description: Nielsen Share of Voice (SoV) pipeline and competitor-group account config. Use when working on advertiser matching, the Nielsen webhook handler, the presence-sov metric, the account config "Competitor groups" UI, or anything touching rds.nielsen config (competitorGroupIds / primaryCompetitorGroupId). Covers the multi-group membership + single-primary model, the legacy-scalar backward-compat reader, the write-new-shape-drop-legacy save pattern, the one-SoV-per-account/period data-model constraint, and the @rds/nielsen dist rebuild gotcha.
---

# Nielsen Share of Voice

## Purpose

The single source of truth for how Nielsen Share of Voice is configured,
computed, and persisted in RDS. An account can belong to **many** competitor
groups but is **scored against one**. This skill captures that model, the config
shape, the backward-compat rules, and the data-model constraints so you don't
re-derive them from the code each time.

For the human-readable methodology prose, see `CALCULATION_METHODOLOGY.md`
(section "Share of Voice (Nielsen)").

## When to Use

- Editing the SoV calc (`packages/nielsen/src/share-of-voice.ts`) or advertiser
  matcher (`packages/nielsen/src/match-advertisers.ts`).
- Touching the Nielsen webhook handler / `presence-sov` persistence
  (`apps/consumer/src/handlers/nielsen-webhook-handler.ts`).
- Changing the account-config "Competitor groups" UI or its save action.
- Reading/writing anything under `rds.nielsen` in account config JSON.

## Config shape (canonical, going forward)

Stored as JSON — **no DB column**, so changing the value shape needs no
migration. Two storage locations, same nested shape:

- Auth accounts: `ClientAccount.appConfigData.rds.nielsen`
- Local accounts: `LocalAccount.rdsAppConfig.nielsen`

```ts
nielsen: {
  // Operator-curated Nielsen advertiser name used for alias-exact matching.
  accountName: string | null;
  // Full membership (deduped). The account's spend is counted in the
  // denominator of EVERY group listed here.
  competitorGroupIds: string[];
  // The one group the account's OWN SoV is scored against.
  // Always a member of competitorGroupIds; null only when membership is empty.
  primaryCompetitorGroupId: string | null;
}
```

`NielsenCompetitorGroup { id, name }` is a lookup table (unchanged). Configs
store **ids**; display names are resolved client-side so renames propagate
without re-saving every account.

### Legacy shape (read-only)

Older configs hold a single scalar `competitorGroupId: string`. It is never
written anymore, only read as a fallback.

## The two invariant rules

### 1. Read: array-first, legacy-scalar fallback, deduped

```
membership = competitorGroupIds (trim, drop empty, dedupe)
             ↳ if empty AND legacy competitorGroupId is a non-empty string → [competitorGroupId]
             ↳ else []

primary    = primaryCompetitorGroupId   if it is a member of `membership`
             else legacy competitorGroupId if it is a member
             else membership[0] ?? null
```

This reader is **duplicated in two runtimes** (no shared util exists — same as
the existing `accountName`/`aliases` fallback):

- Node pipeline: `readNielsenCompetitorGroupIds` + `readNielsenPrimaryCompetitorGroupId`
  in `packages/nielsen/src/match-advertisers.ts` (exported via `__test`).
- Web client: `toAccountConfig` in
  `apps/web/features/accounts/hooks/use-account-config.ts` (reuses `toStringArray`).

Keep them in sync. If you change one, change the other and its test.

### 2. Save: write the whole new shape, drop the legacy key

`saveNielsenClientConfigAction` in `apps/web/actions/client-config-actions.ts`:

- Dedupe + trim incoming `competitorGroupIds`.
- If non-empty, validate every id exists:
  `prisma.nielsenCompetitorGroup.findMany({ where: { id: { in } } })` and assert
  `found.length === competitorGroupIds.length`, else return
  `"Competitor group not found"`.
- Resolve primary: keep `primaryCompetitorGroupId` only if it's a member, else
  default to `competitorGroupIds[0] ?? null`.
- Write `nielsen: { accountName, competitorGroupIds, primaryCompetitorGroupId }`
  — replacing the whole object so the legacy scalar `competitorGroupId` is
  dropped on next save. (Same "write new / drop legacy" pattern as
  `nielsen.aliases` and `dataforseo.competitorBrands/keywords`.)

## SoV semantics (multi-group membership, single primary)

`calculateShareOfVoice` in `packages/nielsen/src/share-of-voice.ts`, per period:

1. Resolve matched advertisers → accounts that have ≥1 group
   (`buildAdvertiserToAccount`; group-less accounts are dropped).
2. Accumulate per-account spend (alias collisions onto one account **sum**).
3. Build each group's roster from accumulated per-account spend. An account
   contributes to the roster of **every** group it belongs to.
4. Emit **one** scored row per account, denominator = its **primary** group's
   roster total:
   - `accountSpend` = the account's own spend for the period.
   - `groupTotalSpend` = Σ spend of every matched account whose membership
     includes the account's primary group.
   - `sharePct = accountSpend / groupTotalSpend * 100`.

```
A ∈ {banking(primary), grocery}   B ∈ {banking}   C ∈ {grocery}
banking roster = {A, B}           grocery roster = {A, C}
A SoV = A/(A+B)   B SoV = B/(A+B)  C SoV = C/(A+C)   ← A only PADS grocery's denom
```

Non-primary memberships only pad _other_ accounts' denominators — they never
change the account's own score. The CSV-wide `Grand Total` is **not** a
denominator (mixing industries diluted the metric).

## Data-model constraint (why exactly one row per account/period)

- `Report` is unique on `clientAccountId_periodDate`.
- `MetricEntry` upserts `ON CONFLICT (reportId, metricDefinitionId)` for slug
  `presence-sov` (`SOV_METRIC_SLUG` in the webhook handler).

→ There can be **exactly one** SoV per account per period. That is the reason
the model scores against a single primary group rather than emitting a row per
group. Don't try to emit multiple SoV rows per account/period — it will collide.

## Persistence

`persistShareOfVoice` (webhook handler) writes:

- `MetricEntry.rawValue` = `sharePct` (this is what **scoring** reads).
- `MetricEntry.raw` (JSON, inspectability only — scoring ignores it) =
  `{ competitorGroupIds, primaryCompetitorGroupId, ownSpend, groupTotalSpend,
sharePct, periodLabel, competitors }`.

Then enqueues a `SCORING` Cloud Task per affected Report.

## Key files

| Concern                                 | File                                                                          |
| --------------------------------------- | ----------------------------------------------------------------------------- |
| Advertiser match + config readers       | `packages/nielsen/src/match-advertisers.ts`                                   |
| SoV calculation                         | `packages/nielsen/src/share-of-voice.ts`                                      |
| Webhook ingest + `presence-sov` persist | `apps/consumer/src/handlers/nielsen-webhook-handler.ts`                       |
| Web config type                         | `apps/web/features/accounts/types/index.ts` (`NielsenConfig`)                 |
| Web config reader                       | `apps/web/features/accounts/hooks/use-account-config.ts`                      |
| Multi-select + primary UI               | `apps/web/features/accounts/components/nielsen-competitor-group-combobox.tsx` |
| Config section                          | `apps/web/features/accounts/components/nielsen-data-source-section.tsx`       |
| Save action (validation)                | `apps/web/actions/client-config-actions.ts` (`saveNielsenClientConfigAction`) |
| Group CRUD                              | `apps/web/actions/nielsen-competitor-group-actions.ts`                        |
| Methodology prose                       | `CALCULATION_METHODOLOGY.md`                                                  |

## Gotchas

- **Rebuild `@rds/nielsen` after changing its types.** Apps resolve `@rds/*`
  from built `dist/`, not `src/`. After editing shared types run
  `npm run build -w @rds/nielsen` before `typecheck`-ing `@rds/consumer` or
  `@rds/web`, or you'll get stale-type errors (e.g. "competitorGroupIds does not
  exist… did you mean competitorGroupId").
- **Dedupe membership on both read and save** so a stray duplicate id can't
  double-count a roster.
- **Group-less accounts are excluded** from rosters and scoring (unchanged).
- **Non-client competitors** are modelled as `LocalAccount` rows with
  `accountName` set: they appear in denominators but never generate their own
  Report.
- **Primary defaults to `competitorGroupIds[0]`** whenever it's absent/invalid,
  on both the read and save sides — any account with ≥1 group is always scored.

## Testing

vitest. Suites that must stay green when you touch this area:

- `packages/nielsen/src/share-of-voice.test.ts` — includes a multi-group case
  (A primary banking + member grocery; assert A scores against banking and only
  pads grocery's denominator; one row per account).
- `packages/nielsen/src/match-advertisers.test.ts` — reader fallback / dedupe /
  primary-defaulting cases via `__test`.
- `apps/consumer/src/handlers/nielsen-webhook-handler.test.ts` — asserts
  `raw.competitorGroupIds` / `raw.primaryCompetitorGroupId`.
- `apps/web/actions/__tests__/save-nielsen-client-config-action.test.ts` —
  unknown-id rejection + primary-default behaviour.
- `nielsen-data-source-section.test.tsx` / `nielsen-competitor-group-combobox.test.tsx`.
