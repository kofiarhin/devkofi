// Reconcile old sent-event aliases without dropping any reservation key.
function collectReceiptLinks(companies, actions, normalize) {
  const byKey = new Map(actions.map((action) => [action._id, action]));
  const byReceipt = new Map();
  for (const company of companies) {
    const evidence = company.crm?.evidence || {};
    const key = evidence.initialActionId;
    if (key == null) continue;
    const raw = byKey.get(key);
    const action = raw && normalize(raw);
    const message = action?.gmail?.messageId;
    if (action?.status !== 'SENT' || !message) {
      return { ok: false, reason: 'legacy_company_receipt_unresolved' };
    }
    const previous = byReceipt.get(message);
    if (previous && (previous.companyId !== company._id || previous.key !== key)) {
      return { ok: false, reason: 'legacy_company_receipt_conflict' };
    }
    byReceipt.set(message, { key, companyId: company._id, mailbox: evidence.publicMailbox });
  }
  return { ok: true, byReceipt };
}

function projectLegacyContact(doc) {
  if (doc.contact) return doc.contact;
  const e = doc.crm?.evidence;
  if (typeof e?.publicMailbox !== 'string' || !e.publicMailbox.includes('@')) return undefined;
  const trustedSource = typeof e.contactSource === 'string' && /^https?:\/\//.test(e.contactSource);
  let verification = 'unchecked';
  if (trustedSource && e.verificationStatus === 'valid' && !e.verificationSubstatus) {
    verification = 'valid';
  } else if (trustedSource && e.verificationStatus === 'do_not_mail' && e.verificationSubstatus === 'role_based') {
    verification = 'role_only_accepted';
  }
  return { mailbox: e.publicMailbox.trim().toLowerCase(), sourceUrl: trustedSource ? e.contactSource : '', verification };
}
module.exports = { collectReceiptLinks, projectLegacyContact };
