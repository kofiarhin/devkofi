// Read-only preflight for the existing WF-0065 scheduler.
// It intentionally has no provider, send, write, or fallback path.
const OutreachAction = require('../../models/outreach/OutreachAction');
const { filterDiscoveryCandidates } = require('./outreachSendGate');

const paused = (record) => !record ||
  !['operatorEnabled', 'liveEnabled', 'scheduleEnabled'].every((key) => record[key] === true);

async function previewOutreachSlot({ db, expectedDatabase, slot, candidates = [], actionKeys = [] }) {
  if (!db || !expectedDatabase || db.databaseName !== expectedDatabase ||
      OutreachAction.db.name !== expectedDatabase || db !== OutreachAction.db.db) {
    return { ok: false, reason: 'wrong_database', sent: 0 };
  }
  if (!['09:00', '16:00'].includes(slot)) return { ok: false, reason: 'wrong_slot', sent: 0 };
  try {
    const control = await db.collection('outreach_control').findOne({ _id: 'WF-0065' });
    if (paused(control)) return { ok: false, reason: 'outreach_paused', sent: 0 };
    if (slot === '09:00') {
      const discovery = await filterDiscoveryCandidates(candidates.map((entry) => entry.candidate));
      const eligible = new Set(discovery.eligible);
      const keys = candidates.map((entry) => entry.actionKey);
      if (keys.some((key) => typeof key !== 'string' || !key.startsWith('WF-0065:')) || new Set(keys).size !== keys.length) {
        return { ok: false, reason: 'invalid_action_keys', sent: 0 };
      }
      const reserved = new Set((await OutreachAction.find({ _id: { $in: keys } }).select('_id').lean()).map((x) => x._id));
      return { ok: true, sent: 0, blocked: discovery.blocked.length,
        alreadyReserved: reserved.size, eligible: candidates.filter((entry) =>
          eligible.has(entry.candidate) && !reserved.has(entry.actionKey)).length };
    }
    if (actionKeys.some((key) => typeof key !== 'string' || !key.startsWith('WF-0065:')) ||
        new Set(actionKeys).size !== actionKeys.length) {
      return { ok: false, reason: 'invalid_action_keys', sent: 0 };
    }
    const matching = await OutreachAction.find({ _id: { $in: actionKeys } }).lean();
    const confirmed = matching.filter((a) => a.status === 'SENT' && a.direction === 'outbound' &&
      Boolean(a.gmail?.messageId) && Boolean(a.gmail?.threadId));
    return { ok: true, sent: 0, checked: confirmed.length, held: actionKeys.length - confirmed.length };
  } catch {
    return { ok: false, reason: 'data_unavailable', sent: 0 };
  }
}

module.exports = { previewOutreachSlot };
