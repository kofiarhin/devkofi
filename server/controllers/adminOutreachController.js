const OutreachAudit = require('../models/outreach/OutreachAudit');
const {
  OutreachRequestError,
  createCompany,
  removeAndBlockCompany,
  setCallPriority,
  updateCompany,
} = require('../services/outreach/outreachCompanyService');
const {
  VIEWS,
  STATUS_LABELS,
  evaluateCompanies,
  loadCompanyWithState,
  toExportRow,
  toSummary,
} = require('../services/outreach/outreachCrmService');
const { SuppressionUnavailableError } = require('../services/outreach/outreachSuppressionService');
const { getCompanyConversation, gmailThreadUrl } = require('../services/outreach/outreachConversationService');
const { GmailUnavailableError, resolveGmailThreadReader } = require('../services/outreach/gmailThreadReader');

const actorOf = (req) => req.admin.email;

const parsePagination = (query) => {
  const page = Math.max(1, parseInt(query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(query.limit, 10) || 20));
  return { page, limit };
};

const parseListQuery = (query) => {
  const view = query.view || 'active';
  if (!VIEWS.has(view)) throw new OutreachRequestError(400, 'Unknown outreach view');
  const status = query.status || 'all';
  if (status !== 'all' && !STATUS_LABELS[status]) throw new OutreachRequestError(400, 'Unknown status filter');
  return { view, status, search: typeof query.search === 'string' ? query.search : '' };
};

// Maps known failures to safe client messages; never leaks internals.
const handleError = (res, error) => {
  if (error instanceof OutreachRequestError) {
    return res.status(error.status).json({ success: false, error: error.message });
  }
  if (error instanceof SuppressionUnavailableError) {
    return res.status(503).json({ success: false, error: 'Suppression records are unavailable. Nothing was changed.', retryable: true });
  }
  if (error instanceof GmailUnavailableError) {
    return res.status(502).json({ success: false, error: 'Gmail could not be reached. Try again shortly.', retryable: true });
  }
  console.error('[outreach]', error.name);
  return res.status(500).json({ success: false, error: 'Outreach request failed', retryable: true });
};

const withErrors = (handler) => async (req, res) => {
  try {
    return await handler(req, res);
  } catch (error) {
    return handleError(res, error);
  }
};

const listCompanies = withErrors(async (req, res) => {
  const filters = parseListQuery(req.query);
  const { page, limit } = parsePagination(req.query);
  const rows = await evaluateCompanies(filters);
  const companies = rows.slice((page - 1) * limit, page * limit).map(toSummary);
  return res.status(200).json({ success: true, data: { companies, page, limit, total: rows.length, view: filters.view } });
});

const getCompany = withErrors(async (req, res) => {
  const found = await loadCompanyWithState(req.params.companyId);
  if (!found) return res.status(404).json({ success: false, error: 'Company not found' });
  const { company, actions, state } = found;
  const audit = await OutreachAudit.find({ companyId: company._id }).sort({ at: -1 }).limit(50).lean();
  return res.status(200).json({
    success: true,
    data: {
      company: {
        id: company._id,
        name: company.name,
        companyNumber: company.companyNumber || null,
        domains: company.domains,
        aliases: company.aliases,
        fit: company.fit,
        contact: company.contact,
        notes: company.notes,
        crm: company.crm,
        removed: company.removed,
        source: company.source,
        updatedAt: company.updatedAt,
      },
      state: { ...toSummary({ company, state }), blocked: state.blocked, reusable: state.reusable },
      suppressions: state.matches.map((m) => ({ scope: m.scope, reason: m.reason, createdAt: m.createdAt })),
      actions: actions.map((a) => ({
        id: a._id,
        type: a.type,
        direction: a.direction,
        mailbox: a.mailbox,
        status: a.status,
        bounceKind: a.bounceKind,
        occurredAt: a.occurredAt,
        reviewedAt: a.reviewedAt,
        gmailUrl: a.gmail?.threadId ? gmailThreadUrl(a.gmail.threadId) : null,
      })),
      audit: audit.map((entry) => ({ actor: entry.actor, action: entry.action, fields: entry.fields, at: entry.at })),
    },
  });
});

const getConversation = withErrors(async (req, res) => {
  const found = await loadCompanyWithState(req.params.companyId);
  if (!found) return res.status(404).json({ success: false, error: 'Company not found' });
  const conversation = await getCompanyConversation({
    company: found.company,
    actions: found.actions,
    reader: resolveGmailThreadReader(),
  });
  res.setHeader('Cache-Control', 'no-store');
  return res.status(200).json({ success: true, data: conversation });
});

const postCompany = withErrors(async (req, res) => {
  const company = await createCompany(req.body, actorOf(req));
  return res.status(201).json({ success: true, data: { companyId: company._id } });
});

const patchCompany = withErrors(async (req, res) => {
  const company = await updateCompany(req.params.companyId, req.body, actorOf(req));
  return res.status(200).json({ success: true, data: { companyId: company._id, updatedAt: company.updatedAt } });
});

const putCallPriority = withErrors(async (req, res) => {
  const company = await setCallPriority(req.params.companyId, req.body?.upvoted, actorOf(req));
  return res.status(200).json({ success: true, data: { companyId: company._id, crm: company.crm } });
});

const postBlock = withErrors(async (req, res) => {
  const result = await removeAndBlockCompany(req.params.companyId, req.body?.confirmCompanyId, actorOf(req));
  return res.status(200).json({ success: true, data: result });
});

const EXPORT_COLUMNS = ['company', 'mailbox', 'lastContactAt', 'replyStatus', 'callPriority'];

// Quotes every cell and neutralises leading formula characters so a
// spreadsheet never evaluates exported text.
const escapeCsvCell = (value) => {
  let text = String(value ?? '');
  if (/^[=+\-@\t\r|%]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
};

const exportRows = async (req) => {
  const { search, status } = parseListQuery({ ...req.query, view: 'reusable' });
  return (await evaluateCompanies({ view: 'reusable', search, status })).map(toExportRow);
};

const exportFilename = (extension) => `outreach-reusable-contacts-${new Date().toISOString().slice(0, 10)}.${extension}`;

const exportCsv = withErrors(async (req, res) => {
  const rows = await exportRows(req);
  const lines = [EXPORT_COLUMNS.join(','), ...rows.map((row) => EXPORT_COLUMNS.map((c) => escapeCsvCell(row[c])).join(','))];
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${exportFilename('csv')}"`);
  res.setHeader('Cache-Control', 'no-store');
  return res.status(200).send(`${lines.join('\n')}\n`);
});

const exportJson = withErrors(async (req, res) => {
  const rows = await exportRows(req);
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${exportFilename('json')}"`);
  res.setHeader('Cache-Control', 'no-store');
  return res.status(200).send(JSON.stringify(rows, null, 2));
});

module.exports = {
  listCompanies,
  getCompany,
  getConversation,
  postCompany,
  patchCompany,
  putCallPriority,
  postBlock,
  exportCsv,
  exportJson,
  escapeCsvCell,
};
