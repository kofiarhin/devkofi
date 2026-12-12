const OutreachSuppression = require('../../models/outreach/OutreachSuppression');
const { companyToIdentity } = require('./outreachIdentity');

const RESOLVABLE_REASONS = new Set(['soft_bounce', 'policy_bounce']);

class SuppressionUnavailableError extends Error {
  constructor(cause) {
    super('Suppression records could not be read');
    this.name = 'SuppressionUnavailableError';
    this.status = 503;
    this.cause = cause;
  }
}

const isActive = (entry) => !(RESOLVABLE_REASONS.has(entry.reason) && entry.resolvedAt);

// Reads every suppression entry (active and resolved). Any read failure is
// surfaced so callers fail closed instead of treating "unknown" as "not suppressed".
const loadSuppressions = async () => {
  try {
    return await OutreachSuppression.find({}).lean();
  } catch (error) {
    throw new SuppressionUnavailableError(error);
  }
};

const loadActiveSuppressions = async () => (await loadSuppressions()).filter(isActive);

const intersects = (left = [], right = []) => left.some((value) => right.includes(value));

// An entry applies if it shares any identity marker with the candidate. When a
// match is ambiguous (e.g. alias only) we still block rather than route around it.
const entryMatches = (entry, identity) => {
  const markers = entry.identity || {};
  if (entry.scope === 'mailbox') {
    return identity.mailboxes.includes(entry.value);
  }
  if (entry.scope === 'domain') {
    return identity.domains.includes(entry.value);
  }
  return (
    (identity.companyId && entry.companyId === identity.companyId) ||
    (identity.companyNumber && markers.companyNumber === identity.companyNumber) ||
    intersects(identity.domains, markers.domains) ||
    intersects(identity.aliases, markers.aliases) ||
    intersects(identity.mailboxes, markers.mailboxes)
  );
};

const matchSuppressions = (entries, identity) =>
  entries.filter((entry) => isActive(entry) && entryMatches(entry, identity));

const isResolvedBounceFor = (entry, mailbox) =>
  RESOLVABLE_REASONS.has(entry.reason) && Boolean(entry.resolvedAt) && entry.scope === 'mailbox' && entry.value === mailbox;

const isCompanyBlock = (entry) => entry.scope === 'company';

// Fresh, authoritative read for one identity (used immediately before a send).
const findActiveMatches = async (identity) => matchSuppressions(await loadActiveSuppressions(), identity);

const companyBlockId = (companyId) => `company:${companyId}`;

// Idempotent company-level block. Persisted before any caller reports success.
const blockCompany = async (company, actor) => {
  const identity = companyToIdentity(company);
  const _id = companyBlockId(company._id);
  const entry = await OutreachSuppression.findOneAndUpdate(
    { _id },
    {
      $setOnInsert: {
        _id,
        scope: 'company',
        reason: 'removed_by_admin',
        companyId: company._id,
        value: company._id,
        createdBy: actor,
      },
      $addToSet: {
        'identity.domains': { $each: identity.domains },
        'identity.aliases': { $each: identity.aliases },
        'identity.mailboxes': { $each: identity.mailboxes },
      },
      ...(identity.companyNumber ? { $set: { 'identity.companyNumber': identity.companyNumber } } : {}),
    },
    { upsert: true, new: true, includeResultMetadata: true }
  );
  return { entry: entry.value.toObject(), created: !entry.lastErrorObject?.updatedExisting };
};

module.exports = {
  SuppressionUnavailableError,
  loadSuppressions,
  loadActiveSuppressions,
  isResolvedBounceFor,
  matchSuppressions,
  findActiveMatches,
  isCompanyBlock,
  companyBlockId,
  blockCompany,
};
