# IDE-262 release checklist (staged; no live changes)

## Before credentials arrive
- Keep draft #85 unmerged. A main merge can deploy.
- Run the atomic forward-copy rehearsal against two generated databases on a local replica set; prove a retry inserts nothing. Record exact revision and results.
- Preserve the current 16:00 inbox check and any scheduled legacy receipt checks. Stage, do not activate, a contract for the recurring/manual runner, bounce reconciliation and quota tracking to read/write the eight mapped collections. Require the same company/domain/alias/mailbox suppression for discovery and immediately before Gmail submission. Missing data or ambiguous claims must stop sends. Preserve deterministic action keys and raw evidence.
- New runner writes must retain legacy evidence where needed and also write normalized company and action fields consumed by the dashboard. No dual writer during cutover or rollback. Run a no-send rehearsal on the same rules and both slots.
- Keep SMTP unchanged. Deployable Gmail access uses the account that actually holds the outreach threads, with Gmail read-only scope. Never put credentials or thread content in the ticket/repo/chat.

## When Gmail credentials are ready
1. Confirm named account, read-only scope and one known linked thread server-side; report only whether it matched. Do not create or send a test email.
2. Verify exact release revision and CI, identify the existing rollback image and content, and choose a short window clear of scheduled checks.
3. Pause the legacy sender and mirrors, confirm no send in flight, require a verifiable restricted backup and reconcile uncertain reservations without retry. Stop if unreadable or conflicting.
4. Copy from the legacy database to the app database; compare mapped keys, receipt IDs, suppression, unique indexes, quotas and counts, checking other app collections were untouched. Keep original data intact.
5. Switch every active writer/reader to the same target, keeping sending paused; execute no-send smoke tests for blocked aliases and already-reserved sends. Verify the read-only Gmail thread, protected Admin pages, website health and rollback readiness before enabling the UI.
6. Merge/deploy only with gates proved; verify browser, version, and one active route before resuming. No catch-up sends. Report what is actually live.
7. On any discrepancy, remain paused, reconcile destination-only blocks and receipts before returning to the legacy lane, restore prior app image only if safe, and re-enable at most one writer.

Status: this checklist is staging, not an executable live approval or proof of live runner validation.
