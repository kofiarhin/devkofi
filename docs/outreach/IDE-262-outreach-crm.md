# IDE-262 — Private Outreach CRM in Admin

Status: implemented and verified against a disposable local database and synthetic Gmail fixtures only. Live migration, scheduled-runner wiring, Gmail runtime access and deployment are separately gated and **not done**.

## What it is

Admin → Dashboard → **Outreach** tab (same login, same protected API). Four views: All active companies, Needs attention, Reusable contacts and Call shortlist. Each view has search, a status filter, pagination and latest-activity dates. The company record shows fit, business contact, derived status, internal notes, an exact Gmail conversation (read-only), the outreach ledger and the change history. Available actions: edit, upvote or remove from the call shortlist, and remove & block. Reusable contacts can be exported to CSV or JSON.

The dashboard cannot send, reply, book, unblock, hard-delete or bulk-remove. Saving a company never sends email and never marks an address as verified.

## One database

Outreach collections live in the existing DevKofi application database through the server's existing `MONGO_URI` connection. There is no second connection and no `OUTREACH_MONGO_URI`.

| Collection | Model | Purpose |
|---|---|---|
| `outreach_companies` | `server/models/outreach/OutreachCompany.js` | One record per company. `_id` = stable identity (normalized primary domain, the legacy convention). Domains, aliases, company number and mailbox are unique across companies. |
| `outreach_actions` | `OutreachAction.js` | Ledger. `_id` = deterministic action key (unique reservation). Holds Gmail message and thread IDs, not bodies. |
| `outreach_suppression` | `OutreachSuppression.js` | **Single suppression source of truth** for the dashboard and the workflow. The dashboard only appends to it. |
| `outreach_audit` | `OutreachAudit.js` | Actor and time for create, edit, call upvote/remove and block. Records field names only, never values. |

Legacy collections to be mapped at cutover (not created in this change): `prospects`, `opportunities`, `control`, `identity_claims` and `runs`. These map to `outreach_prospects`, `outreach_opportunities`, `outreach_control`, `outreach_identity_claims` and `outreach_runs`. You must verify every reader and writer before cutover (see below).

## API (all behind `requireAdminAuth`)

| Method | Path | Notes |
|---|---|---|
| GET | `/api/admin/outreach/companies?view&search&status&page&limit` | `view` ∈ active, attention, reusable, shortlist |
| POST | `/api/admin/outreach/companies` | Validates, dedupes on domain/alias/number/mailbox, rejects identities matching a company block (409) |
| GET | `/api/admin/outreach/companies/:id` | Detail, ledger metadata, matched suppressions, audit. No bodies |
| PATCH | `/api/admin/outreach/companies/:id` | Allow-listed fields only; `expectedUpdatedAt` for conflict detection; mailbox change resets verification to `unchecked`; removed companies are rejected |
| PUT | `/api/admin/outreach/companies/:id/call-priority` | `{ upvoted: boolean }`; repeat keeps the original vote time |
| POST | `/api/admin/outreach/companies/:id/block` | `{ confirmCompanyId }` must equal `:id`; idempotent |
| GET | `/api/admin/outreach/companies/:id/conversation` | Reads only threads linked from that company's ledger. Callers cannot supply a thread ID |
| GET | `/api/admin/outreach/export/{csv,json}?search&status` | Reusable contacts only |

Errors: 400 validation, 404 missing, 409 duplicate/conflict/blocked, 401 unauthenticated (no data), 503 suppression unreadable (fail closed, retryable), 502 Gmail unreachable (retryable). A failed validation never writes.

## Rules

- **Status** is derived on every read from the ledger and current suppression (`outreachCrmService.deriveCompanyState`). Labels follow WF-0065, for example "Contacted · no reply recorded". Silence never counts as delivery or rejection.
- **Needs attention**: unreviewed inbound reply, bounce or opt-out, or an uncertain outbound send (INTENT, SENDING or UNKNOWN).
- **Reusable contact** requires all of the following:
  - a published mailbox with verification `valid` or `role_only_accepted`;
  - a SENT outbound receipt to that mailbox with a Gmail message ID;
  - no active suppression under any identity;
  - no opt-out;
  - no hard bounce, and no unresolved soft or policy bounce.

  Unchecked or uncertain mailboxes are excluded.
- **Export** includes only these fields: `company, mailbox, lastContactAt, replyStatus, callPriority`. Every cell is quoted, and leading `= + - @ \t \r | %` is prefixed with `'`. Suppression is re-evaluated server-side on every export. An export does not authorize a campaign.
- **Remove & block** writes one `company:<id>` suppression entry first. The entry carries identity markers: company number, domains, aliases and mailboxes. Only after that write does the server set the company's `removed` marker, and only then does it return success. If the write fails, the server returns an error and the company stays active. Receipts, other suppressions and other companies are untouched.
- **Matching**: when the only overlap is an alias, the gate still blocks.

## Runner compatibility contract (release gate — not wired)

`server/services/outreach/outreachSendGate.js` is the one authoritative gate:

- `filterDiscoveryCandidates(candidates)`: call at discovery. It drops any candidate matching an active suppression under any identity marker, and throws if suppression cannot be read.
- `sendWithGate({ candidate, actionKey, send })` runs these steps in order:
  1. Re-reads suppression immediately before sending.
  2. Atomically reserves the unique action key.
  3. Persists the action as SENDING.
  4. Calls `send` once and records SENT with the Gmail IDs.
  5. If the send throws, records UNKNOWN and never retries.

  A duplicate key returns `already_reserved` and sends nothing. An already accepted message cannot be recalled.

The live WF-0065 runner currently reads Cluster0 `devkofi_outreach` and does not call this gate. Before release, a separately approved change must point it at this gate, or at an equivalent query against `outreach_suppression` with the same identity matching. That change must then be proven with no-send checks.

## Gmail access (release gate — not configured)

`gmailThreadReader.js` calls `users.threads.get?format=full` for exact thread IDs only. It runs server-side only and needs an approved `gmail.readonly` OAuth identity, supplied through `OUTREACH_GMAIL_CLIENT_ID`, `OUTREACH_GMAIL_CLIENT_SECRET` and `OUTREACH_GMAIL_REFRESH_TOKEN`. None were created. When these are not set, the UI shows "Gmail read access is not configured". Provider errors are reduced to a generic message. HTML is reduced to plain text on the server and rendered as React text. Attachments and remote assets are never returned. `OUTREACH_GMAIL_FIXTURE_FILE` (ignored when `NODE_ENV=production`) serves synthetic fixtures for development.

## Migration rehearsal, cutover and rollback plan (for owner review — nothing run)

1. **Inventory.** Use approved read-only access to list every collection, index, unique claim and field in Cluster0 `devkofi_outreach`. List every reader and writer: scheduled 09:00 and 16:00 tasks, manual runs, verifier counters, the master switch and pending checks. The schema mapping in this doc is provisional until the inventory is done.
2. **Map.** Map `companies` to `outreach_companies` and keep `_id`. Map `crm.callPriority/callUpvotedAt` to `crm.*`. Map `outreach_actions` to `outreach_actions` and keep `_id` keys, receipts and Gmail IDs. Map `suppression` to `outreach_suppression` with scope, reason, identity and resolution. Map `control`, `identity_claims` and `runs` to prefixed equivalents, keeping unique indexes, quotas and `operatorEnabled` semantics.
3. **Rehearse twice** on a disposable copy. The second pass must be a no-op. A conflicting `_id` stops the run and never overwrites. Compare counts, IDs, key values and indexes. Prove that no unrelated app records moved.
4. **Failure and rollback rehearsal.** Run once with a simulated unknown in-flight send and once with new destination writes. Prove that rollback pauses and reconciles first, and that no catch-up or duplicate send happens.
5. **Cutover** (separately approved):
   1. Set `operatorEnabled=false`.
   2. Reconcile uncertain sends.
   3. Back up the data.
   4. Copy it across.
   5. Compare the copy with the source.
   6. Switch every workflow path and the dashboard to the same destination.
   7. Run the no-send checks.
   8. Re-enable once.

   No dual writes. The old copy stays read-only.

## Verification run in this change (disposable data only)

- Backend: `MONGO_URI=mongodb://127.0.0.1:27999/<disposable_db> npm test -- --runInBand` passes. The local disposable `mongod` 7.0 comes from mongodb-memory-server installed under a git-ignored scratch dir, not a project dependency.
- Client: `npm --prefix client run lint`, `npx vitest run` and `npm --prefix client run build`.
- Deploy scripts: `npm run test:deploy`.
- E2E: `PW_CHROMIUM_PATH=<chromium> npx playwright test -c playwright.outreach.config.js` runs at desktop and Pixel 7 widths. It requires a local `*_e2e` MongoDB (`OUTREACH_E2E_MONGO_URI`); the seed script refuses any other target.

Not run: Docker CI stages (no Docker access on the host), any live database, live Gmail, the live runner, migration and deployment.
