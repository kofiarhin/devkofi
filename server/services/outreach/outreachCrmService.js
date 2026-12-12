const OutreachAction = require('../../models/outreach/OutreachAction');
const OutreachCompany = require('../../models/outreach/OutreachCompany');
const { companyToIdentity } = require('./outreachIdentity');
const {
  isCompanyBlock,
  isResolvedBounceFor,
  loadSuppressions,
  matchSuppressions,
} = require('./outreachSuppressionService');

const CHECKED_VERIFICATIONS = new Set(['valid', 'role_only_accepted']);
const UNCERTAIN_SEND_STATUSES = new Set(['INTENT', 'SENDING', 'UNKNOWN']);
const SOFT_BOUNCE_REASONS = new Set(['soft_bounce', 'policy_bounce']);
const VIEWS = new Set(['active', 'attention', 'reusable', 'shortlist']);

const STATUS_LABELS = {
  removed: 'Removed · outreach blocked',
  opted_out: 'Opted out',
  bounced: 'Bounced',
  bounce_unresolved: 'Soft/policy bounce · unresolved',
  suppressed: 'Suppressed',
  send_uncertain: 'Send uncertain · reconcile',
  reply_needs_review: 'Reply recorded · review needed',
  replied: 'Reply recorded',
  contacted: 'Contacted · no reply recorded',
  not_contacted: 'Not contacted',
};

// Legacy outreach receipts contain ISO strings as well as BSON dates.
const activityDate = (value) => {
  if (!(value instanceof Date) && (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T/.test(value))) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isFinite(date.getTime()) ? date : null;
};

const latestDate = (dates) =>
  dates.map(activityDate).filter(Boolean).reduce((latest, date) => (!latest || date > latest ? date : latest), null);

const isUnresolvedBounce = (action, suppressions) =>
  action.type === 'bounce' &&
  (action.bounceKind === 'hard' || !suppressions.some((entry) => isResolvedBounceFor(entry, action.mailbox)));

const pickStatusKey = ({ blocked, matches, actions, suppressions }) => {
  if (blocked) return 'removed';
  if (actions.some((a) => a.type === 'opt_out') || matches.some((m) => m.reason === 'opt_out')) return 'opted_out';
  if (actions.some((a) => a.type === 'bounce' && a.bounceKind === 'hard') || matches.some((m) => m.reason === 'hard_bounce')) {
    return 'bounced';
  }
  if (actions.some((a) => isUnresolvedBounce(a, suppressions)) || matches.some((m) => SOFT_BOUNCE_REASONS.has(m.reason))) {
    return 'bounce_unresolved';
  }
  if (matches.length) return 'suppressed';
  if (actions.some((a) => a.direction === 'outbound' && UNCERTAIN_SEND_STATUSES.has(a.status))) return 'send_uncertain';
  if (actions.some((a) => a.type === 'reply' && !a.reviewedAt)) return 'reply_needs_review';
  if (actions.some((a) => a.type === 'reply')) return 'replied';
  if (actions.some((a) => a.direction === 'outbound' && a.status === 'SENT')) return 'contacted';
  return 'not_contacted';
};

// Derives current CRM state from the company record, its ledger actions and
// current suppression. Nothing here is cached: every read re-evaluates.
const deriveCompanyState = (company, actions, suppressions) => {
  const matches = matchSuppressions(suppressions, companyToIdentity(company));
  const blocked = Boolean(company.removed?.at) || matches.some(isCompanyBlock);
  const statusKey = pickStatusKey({ blocked, matches, actions, suppressions });
  const mailbox = company.contact?.mailbox || null;
  const verificationChecked = CHECKED_VERIFICATIONS.has(company.contact?.verification);
  const sentToMailbox = actions.filter(
    (a) => a.direction === 'outbound' && a.status === 'SENT' && a.mailbox === mailbox && a.gmail?.messageId
  );
  const mailboxNegative = actions.some(
    (a) => a.type === 'opt_out' || (a.mailbox === mailbox && isUnresolvedBounce(a, suppressions))
  );
  const needsAttention =
    !blocked &&
    actions.some(
      (a) =>
        (a.direction === 'inbound' && !a.reviewedAt) ||
        (a.direction === 'outbound' && UNCERTAIN_SEND_STATUSES.has(a.status))
    );
  const reusable =
    !blocked && Boolean(mailbox) && verificationChecked && sentToMailbox.length > 0 && !matches.length && !mailboxNegative;

  return {
    blocked,
    matches,
    statusKey,
    statusLabel: STATUS_LABELS[statusKey],
    needsAttention,
    reusable,
    verificationChecked,
    lastActivityAt: latestDate(actions.map((a) => a.occurredAt)),
    lastContactAt: latestDate(sentToMailbox.map((a) => a.occurredAt)),
    replyStatus: actions.some((a) => a.type === 'reply') ? 'reply recorded' : 'no reply recorded',
    callUpvoted: company.crm?.callPriority === 1,
    readyToCall: !blocked && !matches.length && verificationChecked,
  };
};

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const buildCompanyQuery = (search) => {
  const term = String(search || '').trim().slice(0, 100);
  if (!term) return {};
  const pattern = new RegExp(escapeRegex(term), 'i');
  return { $or: [{ name: pattern }, { domains: pattern }, { aliases: pattern }, { 'contact.mailbox': pattern }] };
};

const groupActions = (actions) =>
  actions.reduce((byCompany, action) => {
    const list = byCompany.get(action.companyId) || [];
    list.push(action);
    byCompany.set(action.companyId, list);
    return byCompany;
  }, new Map());

const compareByActivity = (a, b) => {
  const left = a.state.lastActivityAt?.getTime() ?? -1;
  const right = b.state.lastActivityAt?.getTime() ?? -1;
  return right - left || a.company.name.localeCompare(b.company.name);
};

const compareByUpvote = (a, b) =>
  (activityDate(b.company.crm?.callUpvotedAt)?.getTime() ?? 0) - (activityDate(a.company.crm?.callUpvotedAt)?.getTime() ?? 0) ||
  a.company._id.localeCompare(b.company._id);

const VIEW_FILTERS = {
  active: ({ state }) => !state.blocked,
  attention: ({ state }) => !state.blocked && state.needsAttention,
  reusable: ({ state }) => state.reusable,
  shortlist: ({ state }) => !state.blocked && state.callUpvoted,
};

// Loads and evaluates every company matching the search. Outreach volume is a
// handful of companies per weekday, so in-memory derivation keeps the
// eligibility rules in one place instead of duplicating them in aggregations.
const evaluateCompanies = async ({ view = 'active', search, status }) => {
  const suppressions = await loadSuppressions();
  const companies = await OutreachCompany.find(buildCompanyQuery(search)).lean();
  const actions = groupActions(
    await OutreachAction.find({ companyId: { $in: companies.map((c) => c._id) }, receiptAliasOf: { $exists: false } }).lean()
  );

  const rows = companies
    .map((company) => ({ company, state: deriveCompanyState(company, actions.get(company._id) || [], suppressions) }))
    .filter(VIEW_FILTERS[view])
    .filter(({ state }) => !status || status === 'all' || state.statusKey === status);

  return rows.sort(view === 'shortlist' ? compareByUpvote : compareByActivity);
};

const toSummary = ({ company, state }) => ({
  id: company._id,
  name: company.name,
  domains: company.domains,
  mailbox: company.contact?.mailbox || null,
  verification: company.contact?.verification || 'unchecked',
  statusKey: state.statusKey,
  statusLabel: state.statusLabel,
  needsAttention: state.needsAttention,
  lastActivityAt: state.lastActivityAt,
  callUpvoted: state.callUpvoted,
  callUpvotedAt: activityDate(company.crm?.callUpvotedAt),
  readyToCall: state.readyToCall,
});

// Allowlisted export fields only: no notes, bodies, IDs or internal records.
const toExportRow = ({ company, state }) => ({
  company: company.name,
  mailbox: company.contact.mailbox,
  lastContactAt: state.lastContactAt ? state.lastContactAt.toISOString() : '',
  replyStatus: state.replyStatus,
  callPriority: state.callUpvoted ? 'upvoted' : '',
});

const loadCompanyWithState = async (companyId) => {
  const company = await OutreachCompany.findById(companyId).lean();
  if (!company) return null;
  const [actions, suppressions] = await Promise.all([
    OutreachAction.find({ companyId, receiptAliasOf: { $exists: false } }).sort({ occurredAt: 1 }).lean(),
    loadSuppressions(),
  ]);
  return { company, actions, state: deriveCompanyState(company, actions, suppressions) };
};

module.exports = {
  VIEWS,
  STATUS_LABELS,
  deriveCompanyState,
  evaluateCompanies,
  loadCompanyWithState,
  toSummary,
  toExportRow,
};
