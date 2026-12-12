const OutreachAction = require('../../models/outreach/OutreachAction');
const { toIdentity } = require('./outreachIdentity');
const { findActiveMatches, loadActiveSuppressions, matchSuppressions } = require('./outreachSuppressionService');

// The one authoritative suppression gate for the outreach workflow. It must be
// called at discovery and again immediately before any external send. Wiring
// the live scheduled runner to it is a separately gated release step.

const candidateIdentity = (candidate) =>
  toIdentity({
    companyId: candidate.companyId,
    name: candidate.name,
    companyNumber: candidate.companyNumber,
    domains: candidate.domains || [],
    aliases: candidate.aliases || [],
    mailboxes: candidate.mailbox ? [candidate.mailbox] : [],
  });

// Discovery: drop every candidate matching any active suppression under any
// known identity. A suppression read failure rejects (fails closed).
const filterDiscoveryCandidates = async (candidates) => {
  const suppressions = await loadActiveSuppressions();
  return candidates.reduce(
    (result, candidate) => {
      const matches = matchSuppressions(suppressions, candidateIdentity(candidate));
      if (matches.length) result.blocked.push({ candidate, reasons: matches.map((m) => m.reason) });
      else result.eligible.push(candidate);
      return result;
    },
    { eligible: [], blocked: [] }
  );
};

const markAction = (_id, fields) => OutreachAction.updateOne({ _id }, { $set: fields });

// Reads suppression for one candidate. Any read failure is a block (fail closed).
const checkSuppression = async (candidate) => {
  let matches;
  try {
    matches = await findActiveMatches(candidateIdentity(candidate));
  } catch {
    return { sent: false, reason: 'suppression_unavailable' };
  }
  if (matches.length) return { sent: false, reason: 'suppressed', suppressions: matches.map((m) => m.reason) };
  return null;
};

// The reservation stays in place (FAILED) so the action key can never be won
// again. If even that write fails, the row is left SENDING, which is also never
// resent; the caller still gets the blocking reason, flagged so it can
// reconcile the row instead of treating it as an uncertain send.
const abandonReservation = async (actionKey, blocked) => {
  try {
    await markAction(actionKey, { status: 'FAILED' });
    return blocked;
  } catch {
    return { ...blocked, outcomeRecorded: false };
  }
};

// Pre-send: read suppression, atomically reserve the deterministic action key
// as SENDING, then read suppression again and call the sender with no other
// asynchronous step in between, so a block written while the send was queued
// or being reserved is honoured. A block that lands after the sender has been
// called cannot recall that message. A duplicate key, an existing reservation
// or an unknown outcome never resends.
const sendWithGate = async ({ candidate, actionKey, type = 'initial', send, now = () => new Date() }) => {
  const blockedBeforeReserve = await checkSuppression(candidate);
  if (blockedBeforeReserve) return blockedBeforeReserve;

  try {
    await OutreachAction.create({
      _id: actionKey,
      companyId: candidate.companyId,
      type,
      direction: 'outbound',
      mailbox: candidate.mailbox,
      status: 'SENDING',
      occurredAt: now(),
    });
  } catch (error) {
    if (error?.code === 11000) return { sent: false, reason: 'already_reserved' };
    return { sent: false, reason: 'reservation_failed' };
  }

  const blockedAfterReserve = await checkSuppression(candidate);
  if (blockedAfterReserve) return abandonReservation(actionKey, blockedAfterReserve);

  let receipt;
  try {
    receipt = await send(candidate);
  } catch {
    // The provider may have accepted the message; never retry blindly.
    await markAction(actionKey, { status: 'UNKNOWN' });
    return { sent: false, reason: 'send_outcome_unknown' };
  }

  await markAction(actionKey, {
    status: 'SENT',
    'gmail.messageId': receipt.messageId,
    'gmail.threadId': receipt.threadId,
    occurredAt: now(),
  });
  return { sent: true, receipt };
};

module.exports = { filterDiscoveryCandidates, sendWithGate };
