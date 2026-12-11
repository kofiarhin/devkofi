// Guarded adapter around outreachMigrationPlan.js for a real production cutover.
// The caller supplies live Mongo connections/sessions; this module never opens
// its own connection, never drops/deletes anything, and only ever touches the
// eight allowlisted outreach collections.

const {
  ALLOWLISTED_COLLECTIONS,
  planMigration,
  planRollback,
} = require('./outreachMigrationPlan');

const SOURCE_KEYS = Object.keys(ALLOWLISTED_COLLECTIONS);
const TARGET_KEYS = Object.values(ALLOWLISTED_COLLECTIONS);

async function readAllowlistedCollections(db, names, session) {
  // Mongo sessions do not support parallel operations in one transaction.
  const entries = [];
  for (const name of names) {
    entries.push([name, await db.collection(name).find({}, session ? { session } : undefined).toArray()]);
  }
  return Object.fromEntries(entries);
}

function verifiedPausedSnapshot(snapshot, collection) {
  const records = (snapshot[collection] || []).filter((record) => record._id === 'WF-0065');
  return records.length === 1 &&
    ['operatorEnabled', 'liveEnabled', 'scheduleEnabled'].every((key) => records[0][key] === false);
}

function verifyPause(source, target) {
  if (!verifiedPausedSnapshot(source, 'control')) return { ok: false, reason: 'source_control_not_paused' };
  if ((target.outreach_control || []).length && !verifiedPausedSnapshot(target, 'outreach_control')) {
    return { ok: false, reason: 'target_control_not_paused' };
  }
  return { ok: true };
}

// Every gate below must be proven by the caller; nothing here infers readiness
// from the data itself, so a missing/false flag always fails closed.
function checkCutoverGuards({ sourceDb, targetDb, controlTrigger, backupVerified }) {
  if (!sourceDb || typeof sourceDb.collection !== 'function') {
    return { ok: false, reason: 'missing_source_connection' };
  }
  if (!targetDb || typeof targetDb.collection !== 'function') {
    return { ok: false, reason: 'missing_target_connection' };
  }
  if (!sourceDb.databaseName || !targetDb.databaseName) {
    return { ok: false, reason: 'missing_database_identity' };
  }
  if (sourceDb.databaseName === targetDb.databaseName) {
    return { ok: false, reason: 'source_target_identity_collision' };
  }
  if (!controlTrigger || controlTrigger.paused !== true) {
    return { ok: false, reason: 'control_not_paused' };
  }
  if (controlTrigger.verified !== true) {
    return { ok: false, reason: 'control_not_verified' };
  }
  if (backupVerified !== true) {
    return { ok: false, reason: 'backup_not_verified' };
  }
  return { ok: true };
}

// Read-only dry run: snapshots both sides and returns the pure plan. Safe to
// call repeatedly; performs no writes.
async function preflightCutover({ sourceDb, targetDb, controlTrigger, backupVerified }) {
  const guard = checkCutoverGuards({ sourceDb, targetDb, controlTrigger, backupVerified });
  if (!guard.ok) return guard;

  const sourceSnapshot = await readAllowlistedCollections(sourceDb, SOURCE_KEYS);
  const targetSnapshot = await readAllowlistedCollections(targetDb, TARGET_KEYS);
  const pause = verifyPause(sourceSnapshot, targetSnapshot);
  if (!pause.ok) return pause;
  const result = planMigration(sourceSnapshot, targetSnapshot);
  if (!result.ok) return result;

  return { ok: true, plan: result.plan, counts: result.counts, sourceSnapshot, targetSnapshot };
}

// Forward insert only: re-reads both sides inside the caller's transaction
// session and recomputes the plan immediately before writing, so a repeated
// call (stale plan, retry, re-run) always re-derives a no-op for anything
// already present rather than trusting a plan computed earlier.
async function applyForwardInsert({ sourceDb, targetDb, session, controlTrigger, backupVerified }) {
  const guard = checkCutoverGuards({ sourceDb, targetDb, controlTrigger, backupVerified });
  if (!guard.ok) return guard;

  if (!session || typeof session.inTransaction !== 'function' || !session.inTransaction()) {
    return { ok: false, reason: 'missing_transaction_session' };
  }

  const sourceSnapshot = await readAllowlistedCollections(sourceDb, SOURCE_KEYS, session);
  const targetSnapshot = await readAllowlistedCollections(targetDb, TARGET_KEYS, session);
  const pause = verifyPause(sourceSnapshot, targetSnapshot);
  if (!pause.ok) return pause;
  const result = planMigration(sourceSnapshot, targetSnapshot);
  if (!result.ok) return result;

  for (const [destKey, { insert }] of Object.entries(result.plan)) {
    if (insert.length) {
      await targetDb.collection(destKey).insertMany(insert, { session });
    }
  }

  return { ok: true, plan: result.plan, counts: result.counts };
}

// Rollback stays a proposal only: planRollback never performs writes and
// always reports both lanes inactive, so this adapter cannot auto-resume
// sends. A human/process must execute any reverse writes separately.
module.exports = {
  ALLOWLISTED_COLLECTIONS,
  checkCutoverGuards,
  preflightCutover,
  applyForwardInsert,
  proposeRollback: planRollback,
};
