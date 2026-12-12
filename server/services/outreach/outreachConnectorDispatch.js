// The scheduler injects its existing, separately authorized Gmail tool.
// Call this only after the normal review, suppression, quota, and reservation
// checks already recorded SENDING. No provider call on an invalid permit.
async function dispatchReviewedDraft({ action, reviewedDraft, permit, sendApprovedDraft, settle, now = Date.now, maxGateMs = 20000 }) {
  if (!action?.actionKey || !action?.mailbox || !action?.approvedDraftId ||
      reviewedDraft?.id!==action.approvedDraftId || reviewedDraft.to?.length!==1 ||
      reviewedDraft.to[0]!==action.mailbox || reviewedDraft.cc?.length || reviewedDraft.bcc?.length) {
    return {sent:false,reason:'invalid_draft'};
  }
  const start = now();
  let outcome;
  let answer;
  try {answer = await permit(action);} catch {return {sent:false,reason:'gate_unavailable'};}
  if (answer?.permitted !== true || answer.actionKey !== action.actionKey ||
      answer.mailbox !== action.mailbox || now()-start < 0 || now()-start > maxGateMs) {
    return {sent:false,reason:'permit_denied_or_stale'};
  }
  try {outcome = await sendApprovedDraft(action.approvedDraftId);} catch {outcome = null;}
  // Exactly one submission attempt; no retry after a granted permit.
  try {
    const result = await settle(action,outcome);
    return {sent:result?.recorded===true&&result.status==='SENT',
      reconciliationNeeded:result?.recorded!==true||result.status!=='SENT'};
  } catch {
    return {sent:false,reconciliationNeeded:true};
  }
}
module.exports = {dispatchReviewedDraft};
