const OutreachAudit = require('../../models/outreach/OutreachAudit');
const OutreachCompany = require('../../models/outreach/OutreachCompany');
const {
  companyToIdentity,
  normalizeAlias,
  normalizeCompanyNumber,
  normalizeDomain,
  normalizeMailbox,
} = require('./outreachIdentity');
const { blockCompany, findActiveMatches, isCompanyBlock } = require('./outreachSuppressionService');

class OutreachRequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const EDITABLE_FIELDS = new Set([
  'name',
  'companyNumber',
  'domains',
  'aliases',
  'fit',
  'mailbox',
  'sourceUrl',
  'notes',
  'expectedUpdatedAt',
]);
const FIT_FIELDS = ['summary', 'sector', 'location'];
const LIMITS = { name: 200, notes: 10000, sourceUrl: 2000, fit: 2000, list: 20 };

const invalid = (message) => new OutreachRequestError(400, message);
const conflict = (message) => new OutreachRequestError(409, message);

const readString = (value, field, max) => {
  if (typeof value !== 'string') throw invalid(`${field} must be text`);
  const trimmed = value.trim();
  if (trimmed.length > max) throw invalid(`${field} is too long`);
  return trimmed;
};

const readList = (value, field, normalize) => {
  if (!Array.isArray(value) || value.length > LIMITS.list) throw invalid(`${field} must be a list of up to ${LIMITS.list}`);
  const normalized = value.map((item) => normalize(item));
  if (normalized.some((item) => !item)) throw invalid(`${field} contains an invalid value`);
  return [...new Set(normalized)];
};

const readSourceUrl = (value) => {
  const url = readString(value, 'sourceUrl', LIMITS.sourceUrl);
  if (url && !/^https?:\/\//i.test(url)) throw invalid('sourceUrl must be an http(s) link');
  return url;
};

// Validates the whole payload before anything is written; unknown fields
// (status, verification, consent, call priority) are rejected outright.
const parseCompanyInput = (body, { requireCore }) => {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw invalid('Invalid request body');
  const unknown = Object.keys(body).filter((key) => !EDITABLE_FIELDS.has(key));
  if (unknown.length) throw invalid(`Field cannot be edited: ${unknown.join(', ')}`);

  const patch = {};
  if ('name' in body || requireCore) {
    patch.name = readString(body.name ?? '', 'name', LIMITS.name);
    if (!patch.name) throw invalid('Company name is required');
  }
  if ('domains' in body || requireCore) {
    patch.domains = readList(body.domains ?? [], 'domains', normalizeDomain);
    if (!patch.domains.length) throw invalid('At least one company domain is required');
  }
  if ('aliases' in body) patch.aliases = readList(body.aliases, 'aliases', normalizeAlias);
  if ('companyNumber' in body) {
    const raw = body.companyNumber === null ? '' : readString(body.companyNumber, 'companyNumber', 20);
    patch.companyNumber = raw ? normalizeCompanyNumber(raw) : null;
    if (raw && !patch.companyNumber) throw invalid('companyNumber is invalid');
  }
  if ('mailbox' in body) {
    const raw = body.mailbox === null ? '' : readString(body.mailbox, 'mailbox', 320);
    patch.mailbox = raw ? normalizeMailbox(raw) : null;
    if (raw && !patch.mailbox) throw invalid('Business mailbox is invalid');
  }
  if ('sourceUrl' in body) patch.sourceUrl = readSourceUrl(body.sourceUrl);
  if ('notes' in body) patch.notes = readString(body.notes, 'notes', LIMITS.notes);
  if ('fit' in body) {
    if (!body.fit || typeof body.fit !== 'object') throw invalid('fit must be an object');
    patch.fit = {};
    FIT_FIELDS.forEach((key) => {
      if (key in body.fit) patch.fit[key] = readString(body.fit[key], `fit.${key}`, LIMITS.fit);
    });
  }
  if ('expectedUpdatedAt' in body) {
    const expected = new Date(body.expectedUpdatedAt);
    if (Number.isNaN(expected.getTime())) throw invalid('expectedUpdatedAt is invalid');
    patch.expectedUpdatedAt = expected;
  }
  return patch;
};

// Rejects identities owned by another company or covered by a company block,
// so re-adding or editing cannot evade a removal.
const assertIdentityAvailable = async (candidate, ownId) => {
  const identity = companyToIdentity(candidate);
  const blocks = (await findActiveMatches({ ...identity, companyId: ownId })).filter(isCompanyBlock);
  if (blocks.length) throw conflict('This company matches a removed company and stays blocked');

  const ors = [
    { domains: { $in: identity.domains } },
    { aliases: { $in: identity.aliases } },
    ...(identity.companyNumber ? [{ companyNumber: identity.companyNumber }] : []),
    ...(identity.mailboxes.length ? [{ 'contact.mailbox': { $in: identity.mailboxes } }] : []),
  ];
  const duplicate = await OutreachCompany.findOne({ _id: { $ne: ownId }, $or: ors }).select('_id').lean();
  if (duplicate) throw conflict('A company with the same domain, alias, number or mailbox already exists');
};

// The normalized company name is always kept as a known alias for deduplication.
const withNameAlias = (name, aliases) => [...new Set([normalizeAlias(name), ...aliases].filter(Boolean))];

const recordAudit = (companyId, actor, action, fields = []) =>
  OutreachAudit.create({ companyId, actor, action, fields });

const isDuplicateKeyError = (error) => error?.code === 11000;

const createCompany = async (body, actor) => {
  const input = parseCompanyInput(body, { requireCore: true });
  delete input.expectedUpdatedAt;
  const companyId = input.domains[0];
  const draft = {
    _id: companyId,
    name: input.name,
    companyNumber: input.companyNumber || undefined,
    domains: input.domains,
    aliases: withNameAlias(input.name, input.aliases || []),
    fit: input.fit || {},
    contact: { mailbox: input.mailbox || undefined, sourceUrl: input.sourceUrl || '', verification: 'unchecked' },
    notes: input.notes || '',
    createdBy: actor,
    source: 'admin',
  };
  await assertIdentityAvailable(draft, companyId);
  try {
    const company = await OutreachCompany.create(draft);
    await recordAudit(companyId, actor, 'create', Object.keys(input));
    return company.toObject();
  } catch (error) {
    if (isDuplicateKeyError(error)) throw conflict('A company with the same identity already exists');
    throw error;
  }
};

const toUpdate = (input) => {
  const $set = {};
  const $unset = {};
  ['name', 'domains', 'notes'].forEach((key) => {
    if (key in input) $set[key] = input[key];
  });
  if ('companyNumber' in input) {
    if (input.companyNumber) $set.companyNumber = input.companyNumber;
    else $unset.companyNumber = 1;
  }
  if ('sourceUrl' in input) $set['contact.sourceUrl'] = input.sourceUrl;
  Object.entries(input.fit || {}).forEach(([key, value]) => {
    $set[`fit.${key}`] = value;
  });
  return { $set, $unset };
};

const updateCompany = async (companyId, body, actor) => {
  const input = parseCompanyInput(body, { requireCore: false });
  const current = await OutreachCompany.findById(companyId).lean();
  if (!current) throw new OutreachRequestError(404, 'Company not found');
  if (current.removed?.at) throw conflict('Removed companies cannot be edited');

  const { $set, $unset } = toUpdate(input);
  if ('name' in input || 'aliases' in input) {
    $set.aliases = withNameAlias(input.name ?? current.name, input.aliases ?? current.aliases ?? []);
  }
  if ('mailbox' in input && input.mailbox !== (current.contact?.mailbox || null)) {
    // A new or changed address is never treated as verified.
    if (input.mailbox) $set['contact.mailbox'] = input.mailbox;
    else $unset['contact.mailbox'] = 1;
    $set['contact.verification'] = 'unchecked';
  }
  const changed = [...Object.keys($set), ...Object.keys($unset)];
  if (!changed.length) throw invalid('No changes supplied');

  const next = {
    ...current,
    ...$set,
    companyNumber: 'companyNumber' in input ? input.companyNumber : current.companyNumber,
    contact: { ...current.contact, mailbox: 'mailbox' in input ? input.mailbox : current.contact?.mailbox },
  };
  await assertIdentityAvailable(next, companyId);

  const filter = { _id: companyId, 'removed.at': null };
  if (input.expectedUpdatedAt) filter.updatedAt = input.expectedUpdatedAt;
  try {
    const updated = await OutreachCompany.findOneAndUpdate(
      filter,
      { $set, ...(Object.keys($unset).length ? { $unset } : {}) },
      { new: true, runValidators: true }
    ).lean();
    if (!updated) throw conflict('Company changed since it was loaded; reload and try again');
    await recordAudit(companyId, actor, 'edit', changed);
    return updated;
  } catch (error) {
    if (isDuplicateKeyError(error)) throw conflict('A company with the same identity already exists');
    throw error;
  }
};

const setCallPriority = async (companyId, upvoted, actor) => {
  if (typeof upvoted !== 'boolean') throw invalid('upvoted must be true or false');
  const current = await OutreachCompany.findById(companyId).lean();
  if (!current) throw new OutreachRequestError(404, 'Company not found');
  if (current.removed?.at) throw conflict('Removed companies cannot be shortlisted');

  const alreadyUpvoted = current.crm?.callPriority === 1;
  if (upvoted === alreadyUpvoted) return current; // repeat keeps the original vote time
  const crm = upvoted ? { callPriority: 1, callUpvotedAt: new Date() } : { callPriority: null, callUpvotedAt: null };
  const updated = await OutreachCompany.findOneAndUpdate(
    { _id: companyId },
    { $set: { 'crm.callPriority': crm.callPriority, 'crm.callUpvotedAt': crm.callUpvotedAt } },
    { new: true }
  ).lean();
  await recordAudit(companyId, actor, upvoted ? 'call_upvote' : 'call_remove', ['crm.callPriority']);
  return updated;
};

// The suppression entry is the source of truth and is written first; the
// company marker only hides the record. Success is returned only after both.
const removeAndBlockCompany = async (companyId, confirmCompanyId, actor) => {
  if (confirmCompanyId !== companyId) throw invalid('Confirm the company identity to remove and block it');
  const company = await OutreachCompany.findById(companyId).lean();
  if (!company) throw new OutreachRequestError(404, 'Company not found');

  const { entry, created } = await blockCompany(company, actor);
  if (!company.removed?.at) {
    await OutreachCompany.updateOne(
      { _id: companyId, 'removed.at': null },
      { $set: { 'removed.at': new Date(), 'removed.by': actor, 'removed.suppressionId': entry._id } }
    );
  }
  if (created) await recordAudit(companyId, actor, 'block', ['suppression']);
  return { blocked: true, alreadyBlocked: !created, suppressionId: entry._id };
};

module.exports = {
  OutreachRequestError,
  createCompany,
  updateCompany,
  setCallPriority,
  removeAndBlockCompany,
};
