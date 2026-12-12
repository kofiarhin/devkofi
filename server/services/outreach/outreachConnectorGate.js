// Boundary for the existing external Gmail connector. This module cannot
// send mail. The connector caller must invoke Gmail once, immediately after
// a fresh permit, and record its outcome. A lost/ambiguous permit is non-retryable.
const { normalizeMailbox, toIdentity, companyToIdentity } = require('./outreachIdentity');
const { matchSuppressions } = require('./outreachSuppressionService');
const MASTER = 'WF-0065';
const MIRRORS = ['operatorEnabled', 'liveEnabled', 'scheduleEnabled'];
const KINDS = new Set(['initial','follow_up','reply']);
const EXACT_ID = /^[A-Za-z0-9_.:@-]{1,180}$/;
const ACTION_KEY = /^WF-0065:[A-Za-z0-9_.:@-]{1,180}$/;
const denied = (reason) => ({ permitted: false, reason });
const stateMatches = (row, wanted) => Boolean(row && MIRRORS.every((field) => row[field] === wanted));

function normalizeRequest(input) {
  if (!input || typeof input !== 'object') return null;
  const { actionKey, companyId, type } = input;
  const mailbox = normalizeMailbox(input.mailbox);
  if (typeof actionKey !== 'string' || !ACTION_KEY.test(actionKey) ||
      typeof companyId !== 'string' || !EXACT_ID.test(companyId) ||
      !KINDS.has(type) || !mailbox || mailbox !== input.mailbox || mailbox.length > 254) return null;
  return { actionKey, companyId, type, mailbox };
}

async function verifyDispatchReadiness({ target, legacy, request }) {
  const projection = { operatorEnabled: 1, liveEnabled: 1, scheduleEnabled: 1 };
  const live = await target.collection('outreach_control').findOne({ _id: MASTER }, { projection });
  const old = await legacy.collection('control').findOne({ _id: MASTER }, { projection });
  if (!stateMatches(live, true) || !stateMatches(old, false)) return denied('writer_not_exclusive');
  const company = await target.collection('outreach_companies').findOne({ _id: request.companyId });
  if (!company || normalizeMailbox(company.contact?.mailbox) !== request.mailbox) return denied('company_or_mailbox_unverified');
  if (company.removed?.at || company.removedAt || company.archivedAt || company.deletedAt) return denied('company_removed');
  const identity = companyToIdentity(company);
  const candidate = toIdentity({companyId:request.companyId,mailboxes:[request.mailbox]});
  identity.domains = [...new Set([...identity.domains, ...candidate.domains])];
  identity.mailboxes = [...new Set([...identity.mailboxes, ...candidate.mailboxes])];
  const blocks = await target.collection('outreach_suppression').find({}).limit(5001).toArray();
  if (blocks.length > 5000) return denied('suppression_limit_exceeded');
  if (matchSuppressions(blocks, identity).length) return denied('suppressed');
  return null;
}

const exact = (row) => ({
  _id:row.actionKey, companyId:row.companyId, mailbox:row.mailbox,
  direction:'outbound', type:row.type, status:'SENDING'
});

function validStores(target, legacy, expectedDatabase) {
  return Boolean(target && legacy && typeof expectedDatabase === 'string' &&
    target.databaseName === expectedDatabase && legacy.databaseName === 'devkofi_outreach' &&
    expectedDatabase !== legacy.databaseName);
}

async function permitConnectorDispatch({ target, legacy, expectedDatabase, input, now = () => new Date() }) {
  const request = normalizeRequest(input);
  if (!request) return denied('invalid_action');
  if (!validStores(target, legacy, expectedDatabase)) return denied('wrong_database');
  try {
    const first = await verifyDispatchReadiness({ target, legacy, request });
    if (first) return first;
    const ledger = target.collection('outreach_actions');
    const seal = { ...exact(request), dispatchStartedAt: null };
    const startedAt = now();
    const won = await ledger.findOneAndUpdate(seal, { $set: { dispatchStartedAt: startedAt } },
      { returnDocument:'after', includeResultMetadata:false, writeConcern:{w:'majority'} });
    if (!won) return denied('not_reserved_or_already_dispatched');

    const final = await verifyDispatchReadiness({ target, legacy, request });
    if (final) return final; // Stamp remains; never retry this reservation.
    return { permitted:true, actionKey:request.actionKey, mailbox:request.mailbox };
  } catch {
    return denied('gate_unavailable');
  }
}

async function recordConnectorOutcome({ target, legacy, expectedDatabase, input, outcome, now = () => new Date() }) {
  const request = normalizeRequest(input);
  if (!request || !validStores(target, legacy, expectedDatabase)) return { recorded:false };
  try {
    const id = (v) => typeof v === 'string' && /^[A-Za-z0-9_-]{6,128}$/.test(v);
    const confirmed = id(outcome?.messageId) && id(outcome?.threadId);
    const updates = confirmed ? {
      status:'SENT','gmail.messageId':outcome.messageId,'gmail.threadId':outcome.threadId,occurredAt:now()
    } : {status:'UNKNOWN'};
    const r = await target.collection('outreach_actions').updateOne(
      { ...exact(request), dispatchStartedAt: { $type:'date' } },
      { $set:updates }, { writeConcern:{w:'majority'} });
    return {recorded:r.modifiedCount===1,status:updates.status};
  } catch {
    return { recorded:false };
  }
}
module.exports = { permitConnectorDispatch, recordConnectorOutcome };
