// Pure, in-memory migration/rollback planning for IDE-262 legacy -> outreach cutover.
// No DB access, no side effects. Operates on plain arrays of plain objects only.

const { collectReceiptLinks, projectLegacyContact } = require('./outreachLegacyReceiptLinks');

const ALLOWLISTED_COLLECTIONS = Object.freeze({
  prospects: 'outreach_prospects',
  suppression: 'outreach_suppression',
  companies: 'outreach_companies',
  opportunities: 'outreach_opportunities',
  control: 'outreach_control',
  identity_claims: 'outreach_identity_claims',
  runs: 'outreach_runs',
  outreach_actions: 'outreach_actions',
});

// Full OutreachAction.status enum (server/models/outreach/OutreachAction.js).
const FULL_ACTION_STATUSES = ['INTENT', 'SENDING', 'SENT', 'UNKNOWN', 'FAILED', 'RECORDED'];
// In-flight or unresolved outcomes; migrating these would risk a duplicate/catch-up send.
const BLOCKING_ACTION_STATUSES = ['INTENT', 'SENDING', 'UNKNOWN'];

function deepEqual(a, b) {
  if (a === b) return true;
  if (a instanceof Date || b instanceof Date) {
    return new Date(a).getTime() === new Date(b).getTime();
  }
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const aKeys = Object.keys(a).sort();
  const bKeys = Object.keys(b).sort();
  if (aKeys.length !== bKeys.length || aKeys.some((k, i) => k !== bKeys[i])) return false;
  return aKeys.every((k) => deepEqual(a[k], b[k]));
}

// Maps legacy company fields (domain/name/crm) onto the OutreachCompany shape
// without discarding any original field.
function normalizeCompanyRecord(doc) {
  const domains = Array.isArray(doc.domains) && doc.domains.length
    ? doc.domains
    : doc.domain
      ? [doc.domain]
      : [];
  const contact = projectLegacyContact(doc);
  return {
    ...doc,
    ...(contact ? { contact } : {}),
    _id: doc._id,
    name: doc.name,
    domains,
    crm: {
      ...doc.crm,
      callPriority: doc.crm && doc.crm.callPriority != null ? doc.crm.callPriority : null,
      callUpvotedAt: doc.crm && doc.crm.callUpvotedAt != null ? doc.crm.callUpvotedAt : null,
    },
  };
}

// Maps legacy action fields (state/to/sentAt|recordedAt/gmailMessageId/gmailThreadId)
// onto the OutreachAction shape, preserving the stable _id and original fields.
function normalizeActionRecord(doc) {
  const status = doc.status || doc.state;
  const legacySent = !doc.status && status === 'SENT';
  return {
    ...doc,
    _id: doc._id,
    status,
    ...(legacySent && !doc.direction ? { direction: 'outbound' } : {}),
    ...(legacySent && !doc.type ? { type: 'initial' } : {}),
    // Some legacy control receipts have no mailbox; do not invent one or store undefined.
    ...(doc.mailbox || doc.to ? { mailbox: doc.mailbox || doc.to } : {}),
    occurredAt: doc.occurredAt || doc.sentAt || doc.recordedAt,
    gmail: {
      messageId: (doc.gmail && doc.gmail.messageId) || doc.gmailMessageId || null,
      threadId: (doc.gmail && doc.gmail.threadId) || doc.gmailThreadId || null,
    },
  };
}

function normalizeRecord(sourceKey, doc, links) {
  if (sourceKey === 'companies') return normalizeCompanyRecord(doc);
  if (sourceKey !== 'outreach_actions') return { ...doc };
  const action = normalizeActionRecord(doc);
  const link = action.status === 'SENT' && links.get(action.gmail?.messageId);
  if (!link) return action;
  if (link.key !== doc._id) return { ...action, receiptAliasOf: link.key };
  return { ...action,
    ...(action.companyId && action.companyId !== link.companyId ? { legacyCompanyId: action.companyId } : {}),
    companyId: link.companyId,
    ...(action.mailbox || link.mailbox ? { mailbox: (action.mailbox || link.mailbox).trim().toLowerCase() } : {}),
  };
}

// sourceCollections: { <legacyKey>: Array<doc> } keyed by ALLOWLISTED_COLLECTIONS keys.
// destinationCollections: { <outreach_prefixed key>: Array<doc> } already-migrated state,
// used both for collision detection and to make a second pass a no-op.
function planMigration(sourceCollections, destinationCollections = {}) {
  const sourceKeys = Object.keys(sourceCollections);
  const unknownKeys = sourceKeys.filter((key) => !Object.hasOwn(ALLOWLISTED_COLLECTIONS, key));
  if (unknownKeys.length) {
    return { ok: false, reason: 'unallowlisted_collection', details: unknownKeys };
  }

  const actionDocs = sourceCollections.outreach_actions || [];
  for (const doc of actionDocs) {
    const normalized = normalizeActionRecord(doc);
    if (!FULL_ACTION_STATUSES.includes(normalized.status)) {
      return { ok: false, reason: 'unrecognized_action_status', details: { id: doc._id, status: normalized.status } };
    }
    if (normalized.status === 'SENT' && !normalized.gmail.messageId) {
      return { ok: false, reason: 'sent_receipt_missing', details: { id: doc._id } };
    }
    if (BLOCKING_ACTION_STATUSES.includes(normalized.status)) {
      return { ok: false, reason: 'in_flight_or_unknown_action', details: { id: doc._id, status: normalized.status } };
    }
  }

  const links = collectReceiptLinks(sourceCollections.companies || [], actionDocs, normalizeActionRecord);
  if (!links.ok) return links;

  const controlDocs = sourceCollections.control || [];
  const destControlDocs = destinationCollections.outreach_control || [];
  for (const doc of controlDocs) {
    if (typeof doc.operatorEnabled !== 'boolean') continue;
    const existing = destControlDocs.find((d) => d._id === doc._id);
    if (existing && typeof existing.operatorEnabled === 'boolean' && existing.operatorEnabled !== doc.operatorEnabled) {
      return { ok: false, reason: 'master_switch_drift', details: { id: doc._id } };
    }
  }

  const plan = {};
  const counts = {};

  for (const sourceKey of sourceKeys) {
    const destKey = ALLOWLISTED_COLLECTIONS[sourceKey];
    const sourceDocs = sourceCollections[sourceKey] || [];
    const destDocs = destinationCollections[destKey] || [];
    const destById = new Map(destDocs.map((d) => [d._id, d]));

    const insert = [];
    const skipped = [];
    const seenInBatch = new Set();

    for (const doc of sourceDocs) {
      if (doc._id === undefined || doc._id === null) {
        return { ok: false, reason: 'missing_stable_id', details: { collection: sourceKey } };
      }
      if (seenInBatch.has(doc._id)) {
        return { ok: false, reason: 'duplicate_id_in_source_batch', details: { collection: destKey, id: doc._id } };
      }
      seenInBatch.add(doc._id);

      const normalized = normalizeRecord(sourceKey, doc, links.byReceipt);
      const existing = destById.get(doc._id);
      if (existing) {
        if (deepEqual(existing, normalized)) {
          skipped.push(normalized._id);
          continue;
        }
        return { ok: false, reason: 'id_collision', details: { collection: destKey, id: doc._id } };
      }
      insert.push(normalized);
    }

    plan[destKey] = { insert, skipped };
    counts[destKey] = { source: sourceDocs.length, insert: insert.length, skipped: skipped.length };
  }

  return { ok: true, plan, counts };
}

// Pure helper: folds an accepted plan's inserts into a destination snapshot,
// so a caller can compute a second-pass plan and assert it is a no-op.
function applyPlan(destinationCollections, plan) {
  const next = { ...destinationCollections };
  for (const [destKey, { insert }] of Object.entries(plan)) {
    next[destKey] = [...(next[destKey] || []), ...insert];
  }
  return next;
}

// Rollback requires the migration to be paused first. New suppression entries
// (blocks/opt-outs) created after migration and verified sends are preserved;
// actions with an ambiguous receipt block the rollback outright. Both lanes
// are always reported inactive until a separate verification step runs.
function planRollback({ baselineSuppressionIds = [], suppression = [], actions = [], paused } = {}) {
  if (paused !== true) {
    return { ok: false, reason: 'rollback_requires_paused_state' };
  }

  const preserveSuppression = suppression
    .filter((entry) => !baselineSuppressionIds.includes(entry._id))
    .map((entry) => entry._id);

  const preservedActions = [];
  const revertable = [];
  const blockedActions = [];

  for (const doc of actions) {
    const normalized = normalizeActionRecord(doc);
    const isAmbiguous =
      !FULL_ACTION_STATUSES.includes(normalized.status) ||
      BLOCKING_ACTION_STATUSES.includes(normalized.status) ||
      (normalized.status === 'SENT' && !normalized.gmail.messageId);
    const isVerifiedSend = normalized.status === 'SENT' && Boolean(normalized.gmail.messageId);

    if (isAmbiguous) {
      blockedActions.push({ id: normalized._id, reason: 'ambiguous_receipt' });
    } else if (isVerifiedSend) {
      preservedActions.push(normalized._id);
    } else {
      revertable.push(normalized._id);
    }
  }

  const blocked = blockedActions.length > 0;

  return {
    ok: !blocked,
    reason: blocked ? 'ambiguous_receipts_block_rollback' : null,
    preserveSuppression,
    preservedActions,
    revertable: blocked ? [] : revertable,
    blockedActions,
    lanes: { legacy: { active: false }, outreach: { active: false } },
  };
}

module.exports = {
  ALLOWLISTED_COLLECTIONS,
  FULL_ACTION_STATUSES,
  BLOCKING_ACTION_STATUSES,
  normalizeCompanyRecord,
  normalizeActionRecord,
  planMigration,
  applyPlan,
  planRollback,
};
