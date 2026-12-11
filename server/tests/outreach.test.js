process.env.OUTREACH_ADMIN_ENABLED = 'true';

const path = require('path');
const request = require('supertest');
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const app = require('../app');
const Admin = require('../models/Admin');
const ContactMessage = require('../models/ContactMessage');
const OutreachAction = require('../models/outreach/OutreachAction');
const OutreachAudit = require('../models/outreach/OutreachAudit');
const OutreachCompany = require('../models/outreach/OutreachCompany');
const OutreachSuppression = require('../models/outreach/OutreachSuppression');
const { seedOutreach, resetOutreach } = require('./fixtures/outreachFixtures');

const ADMIN_EMAIL = 'outreach-admin@devkofi.test';
const ADMIN_PASSWORD = 'OutreachAdmin@2026!';
const FIXTURE_FILE = path.join(__dirname, 'fixtures', 'gmailThreads.fixture.json');
let cookie;

const api = (method, url) => request(app)[method](url).set('Cookie', cookie);

beforeAll(async () => {
  if (mongoose.connection.readyState === 0) await mongoose.connect(process.env.MONGO_URI);
  await Admin.deleteMany({ email: ADMIN_EMAIL });
  await Admin.create({ email: ADMIN_EMAIL, password: await bcrypt.hash(ADMIN_PASSWORD, 4), role: 'admin' });
  const res = await request(app).post('/api/admin/auth/login').send({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD });
  cookie = res.headers['set-cookie'];
});

beforeEach(async () => {
  process.env.OUTREACH_GMAIL_FIXTURE_FILE = FIXTURE_FILE;
  await seedOutreach();
});

afterAll(async () => {
  delete process.env.OUTREACH_GMAIL_FIXTURE_FILE;
  await resetOutreach();
  await Admin.deleteMany({ email: ADMIN_EMAIL });
  await mongoose.disconnect();
});

const listIds = async (query) => {
  const res = await api('get', '/api/admin/outreach/companies').query(query);
  expect(res.status).toBe(200);
  return res.body.data.companies.map((c) => c.id);
};

describe('outreach authorization', () => {
  const endpoints = [
    ['get', '/api/admin/outreach/companies'],
    ['post', '/api/admin/outreach/companies'],
    ['get', '/api/admin/outreach/companies/northwind.example'],
    ['patch', '/api/admin/outreach/companies/northwind.example'],
    ['get', '/api/admin/outreach/companies/northwind.example/conversation'],
    ['put', '/api/admin/outreach/companies/northwind.example/call-priority'],
    ['post', '/api/admin/outreach/companies/northwind.example/block'],
    ['get', '/api/admin/outreach/export/csv'],
    ['get', '/api/admin/outreach/export/json'],
  ];

  it.each(endpoints)('%s %s rejects unauthenticated requests without data', async (method, url) => {
    const res = await request(app)[method](url).send({ upvoted: true, confirmCompanyId: 'northwind.example', notes: 'x' });
    expect(res.status).toBe(401);
    expect(res.body).toEqual({ success: false, error: 'Not authenticated' });
  });

  it('rejects a forged token and leaves records unchanged', async () => {
    const res = await request(app)
      .post('/api/admin/outreach/companies/northwind.example/block')
      .set('Cookie', 'adminToken=forged.token.value')
      .send({ confirmCompanyId: 'northwind.example' });
    expect(res.status).toBe(401);
    expect(await OutreachSuppression.countDocuments({ scope: 'company' })).toBe(0);
  });
});

describe('outreach lists', () => {
  it('lists active companies with derived statuses, newest activity first', async () => {
    const res = await api('get', '/api/admin/outreach/companies');
    const byId = Object.fromEntries(res.body.data.companies.map((c) => [c.id, c]));
    expect(res.body.data.total).toBe(7);
    expect(byId['northwind.example'].statusLabel).toBe('Contacted · no reply recorded');
    expect(byId['bluefin.example'].statusLabel).toBe('Reply recorded · review needed');
    expect(byId['cedar.example'].statusKey).toBe('bounce_unresolved');
    expect(byId['fjord.example'].statusKey).toBe('opted_out');
    expect(byId['grove.example'].statusKey).toBe('not_contacted');
    expect(res.body.data.companies.at(-1).id).toBe('grove.example');
    expect(res.body.data.companies[0]).not.toHaveProperty('notes');
  });

  it('shows recorded replies and bounces in Needs attention', async () => {
    expect((await listIds({ view: 'attention' })).sort()).toEqual(['bluefin.example', 'cedar.example']);
  });

  it('searches by name, domain, alias and mailbox and paginates', async () => {
    expect(await listIds({ search: 'northwind trading' })).toEqual(['northwind.example']);
    expect(await listIds({ search: 'info@bluefin' })).toEqual(['bluefin.example']);
    const res = await api('get', '/api/admin/outreach/companies').query({ limit: 2, page: 2 });
    expect(res.body.data.companies).toHaveLength(2);
    expect(res.body.data.total).toBe(7);
  });

  it('filters by status and rejects unknown filters', async () => {
    expect(await listIds({ status: 'opted_out' })).toEqual(['fjord.example']);
    expect((await api('get', '/api/admin/outreach/companies').query({ view: 'bogus' })).status).toBe(400);
    expect((await api('get', '/api/admin/outreach/companies').query({ status: 'bogus' })).status).toBe(400);
  });

  it('reusable contacts exclude bounced, opted-out, unchecked and replied-but-ineligible entries', async () => {
    // bluefin replied but remains reusable: a reply is not an exclusion.
    expect((await listIds({ view: 'reusable' })).sort()).toEqual(['bluefin.example', 'drift.example', 'northwind.example']);
  });

  it('fails closed with a retryable error when suppression cannot be read', async () => {
    const spy = jest.spyOn(OutreachSuppression, 'find').mockImplementation(() => {
      throw new Error('db down');
    });
    const res = await api('get', '/api/admin/outreach/companies').query({ view: 'reusable' });
    const csv = await api('get', '/api/admin/outreach/export/csv');
    spy.mockRestore();
    expect(res.status).toBe(503);
    expect(res.body.retryable).toBe(true);
    expect(csv.status).toBe(503);
    expect(csv.text).not.toContain('northwind');
  });
});

describe('company records', () => {
  it('returns company detail with ledger metadata and no message bodies', async () => {
    const res = await api('get', '/api/admin/outreach/companies/bluefin.example');
    expect(res.status).toBe(200);
    expect(res.body.data.company.notes).toBe('replied – check');
    expect(res.body.data.actions.map((a) => a.type)).toEqual(['initial', 'reply']);
    expect(res.body.data.actions[0].gmailUrl).toBe('https://mail.google.com/mail/u/0/#all/thread000blue');
    expect(JSON.stringify(res.body)).not.toMatch(/Thanks, interested/);
  });

  it('creates a company without verifying the mailbox or creating any outreach action', async () => {
    const res = await api('post', '/api/admin/outreach/companies').send({
      name: 'Harbor Synthetic Ltd',
      domains: ['https://www.Harbor.example/about'],
      mailbox: 'Hello@Harbor.example',
      notes: 'met at synthetic event',
    });
    expect(res.status).toBe(201);
    const saved = await OutreachCompany.findById('harbor.example').lean();
    expect(saved.contact).toMatchObject({ mailbox: 'hello@harbor.example', verification: 'unchecked' });
    expect(saved.aliases).toContain('harbor synthetic');
    expect(await OutreachAction.countDocuments({ companyId: 'harbor.example' })).toBe(0);
    expect(await OutreachAudit.findOne({ companyId: 'harbor.example' }).lean()).toMatchObject({ actor: ADMIN_EMAIL, action: 'create' });
  });

  it('rejects invalid and duplicate companies without writing', async () => {
    const invalid = await api('post', '/api/admin/outreach/companies').send({ name: '', domains: ['not a domain'] });
    expect(invalid.status).toBe(400);
    const badMailbox = await api('post', '/api/admin/outreach/companies').send({ name: 'X Co', domains: ['x.example'], mailbox: 'nope' });
    expect(badMailbox.status).toBe(400);
    const smuggled = await api('post', '/api/admin/outreach/companies').send({ name: 'Y', domains: ['y.example'], verification: 'valid' });
    expect(smuggled.status).toBe(400);
    const dupDomain = await api('post', '/api/admin/outreach/companies').send({ name: 'Other', domains: ['northwind.example'] });
    expect(dupDomain.status).toBe(409);
    const dupAlias = await api('post', '/api/admin/outreach/companies').send({ name: 'Northwind Trading Limited', domains: ['nw2.example'] });
    expect(dupAlias.status).toBe(409);
    const dupMailbox = await api('post', '/api/admin/outreach/companies').send({ name: 'Mailbox Co', domains: ['mb.example'], mailbox: 'info@bluefin.example' });
    expect(dupMailbox.status).toBe(409);
    expect(await OutreachCompany.countDocuments()).toBe(7);
  });

  it('edits details and notes, reads them back and resets verification on mailbox change', async () => {
    const res = await api('patch', '/api/admin/outreach/companies/northwind.example').send({
      notes: 'Updated synthetic note',
      fit: { sector: 'Clinics' },
      mailbox: 'bookings@northwind.example',
    });
    expect(res.status).toBe(200);
    const detail = await api('get', '/api/admin/outreach/companies/northwind.example');
    expect(detail.body.data.company.notes).toBe('Updated synthetic note');
    expect(detail.body.data.company.fit.sector).toBe('Clinics');
    expect(detail.body.data.company.contact).toMatchObject({ mailbox: 'bookings@northwind.example', verification: 'unchecked' });
    expect(detail.body.data.audit[0]).toMatchObject({ actor: ADMIN_EMAIL, action: 'edit' });
    expect(detail.body.data.audit[0].fields).toEqual(expect.arrayContaining(['notes', 'contact.mailbox']));
    expect(await listIds({ view: 'reusable' })).not.toContain('northwind.example');
  });

  it('rejects stale, conflicting and invalid edits without mutation', async () => {
    const stale = await api('patch', '/api/admin/outreach/companies/northwind.example').send({
      notes: 'stale',
      expectedUpdatedAt: '2001-01-01T00:00:00.000Z',
    });
    expect(stale.status).toBe(409);
    const conflictDomain = await api('patch', '/api/admin/outreach/companies/northwind.example').send({ domains: ['northwind.example', 'bluefin.example'] });
    expect(conflictDomain.status).toBe(409);
    const status = await api('patch', '/api/admin/outreach/companies/northwind.example').send({ status: 'contacted' });
    expect(status.status).toBe(400);
    const missing = await api('patch', '/api/admin/outreach/companies/missing.example').send({ notes: 'x' });
    expect(missing.status).toBe(404);
    const saved = await OutreachCompany.findById('northwind.example').lean();
    expect(saved.notes).toBe('INTERNAL NOTE never exported');
    expect(saved.domains).toEqual(['northwind.example']);
  });
});

describe('call shortlist', () => {
  it('upvotes newest first, keeps the original vote on repeat and does not change status or eligibility', async () => {
    const before = await listIds({ view: 'reusable' });
    await api('put', '/api/admin/outreach/companies/northwind.example/call-priority').send({ upvoted: true });
    await new Promise((resolve) => setTimeout(resolve, 5));
    await api('put', '/api/admin/outreach/companies/grove.example/call-priority').send({ upvoted: true });
    const firstVote = (await OutreachCompany.findById('northwind.example').lean()).crm.callUpvotedAt;
    await api('put', '/api/admin/outreach/companies/northwind.example/call-priority').send({ upvoted: true });
    expect((await OutreachCompany.findById('northwind.example').lean()).crm.callUpvotedAt).toEqual(firstVote);

    const res = await api('get', '/api/admin/outreach/companies').query({ view: 'shortlist' });
    expect(res.body.data.companies.map((c) => c.id)).toEqual(['grove.example', 'northwind.example']);
    expect(res.body.data.companies[0]).toMatchObject({ readyToCall: false, statusKey: 'not_contacted' });
    expect(res.body.data.companies[1]).toMatchObject({ readyToCall: true, statusKey: 'contacted' });
    expect(await listIds({ view: 'reusable' })).toEqual(before);

    await api('put', '/api/admin/outreach/companies/grove.example/call-priority').send({ upvoted: false });
    expect(await listIds({ view: 'shortlist' })).toEqual(['northwind.example']);
    const audit = await OutreachAudit.find({ companyId: 'grove.example' }).lean();
    expect(audit.map((a) => a.action).sort()).toEqual(['call_remove', 'call_upvote']);
    expect((await api('put', '/api/admin/outreach/companies/grove.example/call-priority').send({ upvoted: 'yes' })).status).toBe(400);
  });
});

describe('remove and block', () => {
  it('requires identity confirmation', async () => {
    const res = await api('post', '/api/admin/outreach/companies/northwind.example/block').send({ confirmCompanyId: 'bluefin.example' });
    expect(res.status).toBe(400);
    expect(await OutreachSuppression.countDocuments({ scope: 'company' })).toBe(0);
  });

  it('persists one company block, hides the company everywhere and is idempotent', async () => {
    await api('put', '/api/admin/outreach/companies/northwind.example/call-priority').send({ upvoted: true });
    const actionsBefore = await OutreachAction.find().lean();
    const first = await api('post', '/api/admin/outreach/companies/northwind.example/block').send({ confirmCompanyId: 'northwind.example' });
    expect(first.status).toBe(200);
    expect(first.body.data).toMatchObject({ blocked: true, alreadyBlocked: false });
    const second = await api('post', '/api/admin/outreach/companies/northwind.example/block').send({ confirmCompanyId: 'northwind.example' });
    expect(second.body.data).toMatchObject({ blocked: true, alreadyBlocked: true });

    const blocks = await OutreachSuppression.find({ scope: 'company' }).lean();
    expect(blocks).toHaveLength(1);
    expect(blocks[0].identity).toMatchObject({
      companyNumber: 'SY000001',
      domains: ['northwind.example'],
      mailboxes: ['hello@northwind.example'],
    });
    expect(blocks[0].identity.aliases).toEqual(expect.arrayContaining(['northwind synthetic', 'northwind trading']));

    expect(await listIds({})).not.toContain('northwind.example');
    expect(await listIds({ view: 'shortlist' })).not.toContain('northwind.example');
    expect(await listIds({ view: 'reusable' })).not.toContain('northwind.example');
    const csv = await api('get', '/api/admin/outreach/export/csv');
    expect(csv.text).not.toContain('northwind');

    // Receipts, unrelated suppressions and other companies are untouched.
    expect(await OutreachAction.find().lean()).toEqual(actionsBefore);
    expect(await OutreachSuppression.countDocuments({ scope: 'mailbox' })).toBe(2);
    expect(await listIds({})).toHaveLength(6);
    const audit = await OutreachAudit.find({ companyId: 'northwind.example', action: 'block' }).lean();
    expect(audit).toHaveLength(1);
  });

  it('blocks edits, upvotes, re-adding and alias re-adding of a removed company', async () => {
    await api('post', '/api/admin/outreach/companies/northwind.example/block').send({ confirmCompanyId: 'northwind.example' });
    expect((await api('patch', '/api/admin/outreach/companies/northwind.example').send({ notes: 'x' })).status).toBe(409);
    expect((await api('put', '/api/admin/outreach/companies/northwind.example/call-priority').send({ upvoted: true })).status).toBe(409);

    await OutreachCompany.deleteOne({ _id: 'northwind.example' }); // simulate the record disappearing
    const readd = await api('post', '/api/admin/outreach/companies').send({ name: 'Northwind Synthetic', domains: ['northwind.example'] });
    expect(readd.status).toBe(409);
    const alias = await api('post', '/api/admin/outreach/companies').send({ name: 'Northwind Trading', domains: ['nw-new.example'] });
    expect(alias.status).toBe(409);
    const byMailbox = await api('post', '/api/admin/outreach/companies').send({ name: 'Fresh', domains: ['fresh.example'], mailbox: 'hello@northwind.example' });
    expect(byMailbox.status).toBe(409);
    const edit = await api('patch', '/api/admin/outreach/companies/grove.example').send({ aliases: ['northwind trading'] });
    expect(edit.status).toBe(409);
  });

  it('does not report success when the block cannot be persisted', async () => {
    const spy = jest.spyOn(OutreachSuppression, 'findOneAndUpdate').mockRejectedValueOnce(new Error('write failed'));
    const res = await api('post', '/api/admin/outreach/companies/northwind.example/block').send({ confirmCompanyId: 'northwind.example' });
    spy.mockRestore();
    expect(res.status).toBe(500);
    expect(res.body.success).toBe(false);
    expect(await OutreachSuppression.countDocuments({ scope: 'company' })).toBe(0);
    expect((await OutreachCompany.findById('northwind.example').lean()).removed.at).toBeNull();
    expect(await listIds({})).toContain('northwind.example');
  });
});

describe('conversations', () => {
  it('renders the exact sent and received messages in order as inert text, excluding unrelated mail', async () => {
    const res = await api('get', '/api/admin/outreach/companies/bluefin.example/conversation');
    expect(res.status).toBe(200);
    const { messages, state } = res.body.data;
    expect(state).toBe('ok');
    expect(messages.map((m) => [m.direction, m.subject])).toEqual([
      ['sent', 'Synthetic: Bluefin'],
      ['received', 'Re: Synthetic: Bluefin'],
    ]);
    expect(messages[1].body).toBe('Thanks, interested!\nCall me & chat');
    expect(messages[1].body).not.toMatch(/script|alert|track\.example|<img/);
    expect(messages[1].attachmentsHidden).toBe(1);

    const north = await api('get', '/api/admin/outreach/companies/northwind.example/conversation');
    expect(north.body.data.messages).toHaveLength(1);
    expect(north.body.data.messages[0].body).toBe('Hello Northwind,\nThis is a synthetic fixture message.\nReply STOP to opt out.');
    expect(north.body.data.excludedCount).toBe(1);
    expect(JSON.stringify(north.body)).not.toMatch(/UNRELATED/);
  });

  it('reports missing threads, no thread and service errors honestly', async () => {
    const missing = await api('get', '/api/admin/outreach/companies/cedar.example/conversation');
    expect(missing.body.data).toMatchObject({ state: 'missing', missingThreads: ['thread000cedar'] });
    expect(missing.body.data.unmatchedActions).toHaveLength(1);
    expect(missing.body.data.threads[0].gmailUrl).toBe('https://mail.google.com/mail/u/0/#all/thread000cedar');

    const none = await api('get', '/api/admin/outreach/companies/grove.example/conversation');
    expect(none.body.data.state).toBe('no_thread');

    const failed = await api('get', '/api/admin/outreach/companies/drift.example/conversation');
    expect(failed.status).toBe(502);
    expect(failed.body).toMatchObject({ success: false, retryable: true });

    delete process.env.OUTREACH_GMAIL_FIXTURE_FILE;
    const unconfigured = await api('get', '/api/admin/outreach/companies/northwind.example/conversation');
    expect(unconfigured.body.data.state).toBe('not_configured');
  });

  it('does not let callers choose a thread', async () => {
    const res = await api('get', '/api/admin/outreach/companies/grove.example/conversation').query({ threadId: 'thread000north' });
    expect(res.body.data.messages).toEqual([]);
  });
});

describe('exports', () => {
  it('exports minimal allowlisted reusable rows as CSV with formula injection neutralised', async () => {
    const res = await api('get', '/api/admin/outreach/export/csv');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/text\/csv/);
    expect(res.headers['content-disposition']).toMatch(/outreach-reusable-contacts-\d{4}-\d{2}-\d{2}\.csv/);
    const lines = res.text.trim().split('\n');
    expect(lines[0]).toBe('company,mailbox,lastContactAt,replyStatus,callPriority');
    expect(lines).toHaveLength(4);
    expect(res.text).toContain('"\'=HYPERLINK(""http://evil.example"") Drift"');
    expect(res.text).not.toMatch(/INTERNAL NOTE|cedar|fjord|ember|grove|thread000|msg000/);
  });

  it('exports JSON matching the current search filter', async () => {
    const res = await api('get', '/api/admin/outreach/export/json').query({ search: 'bluefin' });
    expect(res.status).toBe(200);
    expect(JSON.parse(res.text)).toEqual([
      {
        company: 'Bluefin Synthetic',
        mailbox: 'info@bluefin.example',
        lastContactAt: '2026-12-02T09:00:00.000Z',
        replyStatus: 'reply recorded',
        callPriority: '',
      },
    ]);
  });

  it('re-evaluates suppression at export time', async () => {
    await OutreachSuppression.create({
      _id: 'mailbox:team@drift.example',
      scope: 'mailbox',
      reason: 'opt_out',
      value: 'team@drift.example',
      createdBy: 'workflow',
    });
    const res = await api('get', '/api/admin/outreach/export/json');
    expect(JSON.parse(res.text).map((r) => r.mailbox).sort()).toEqual(['hello@northwind.example', 'info@bluefin.example']);
  });
});

describe('other admin areas', () => {
  it('still serve contact messages', async () => {
    await ContactMessage.deleteMany({ email: 'outreach-regression@test.example' });
    const res = await api('get', '/api/admin/contact-messages');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
  });
});
