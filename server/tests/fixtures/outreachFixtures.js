// Synthetic outreach fixtures only. Domains use the reserved .example TLD.
const OutreachAction = require('../../models/outreach/OutreachAction');
const OutreachAudit = require('../../models/outreach/OutreachAudit');
const OutreachCompany = require('../../models/outreach/OutreachCompany');
const OutreachSuppression = require('../../models/outreach/OutreachSuppression');

const day = (n) => new Date(Date.UTC(2026, 11, n, 9, 0, 0));

const companies = [
  {
    _id: 'northwind.example',
    name: 'Northwind Synthetic Ltd',
    companyNumber: 'SY000001',
    domains: ['northwind.example'],
    aliases: ['northwind synthetic', 'northwind trading'],
    fit: { summary: 'Booking-heavy clinic', sector: 'Health', location: 'Leeds' },
    contact: { mailbox: 'hello@northwind.example', verification: 'valid', sourceUrl: 'https://northwind.example/contact' },
    notes: 'INTERNAL NOTE never exported',
    source: 'workflow',
  },
  {
    _id: 'bluefin.example',
    name: 'Bluefin Synthetic',
    domains: ['bluefin.example'],
    aliases: ['bluefin synthetic'],
    contact: { mailbox: 'info@bluefin.example', verification: 'valid' },
    notes: 'replied – check',
    source: 'workflow',
  },
  {
    _id: 'cedar.example',
    name: 'Cedar Synthetic',
    domains: ['cedar.example'],
    aliases: ['cedar synthetic'],
    contact: { mailbox: 'office@cedar.example', verification: 'valid' },
    source: 'workflow',
  },
  {
    _id: 'drift.example',
    name: '=HYPERLINK("http://evil.example") Drift',
    domains: ['drift.example'],
    aliases: ['hyperlink http evil example drift'],
    contact: { mailbox: 'team@drift.example', verification: 'valid' },
    source: 'workflow',
  },
  {
    _id: 'ember.example',
    name: 'Ember Synthetic',
    domains: ['ember.example'],
    aliases: ['ember synthetic'],
    contact: { mailbox: 'hi@ember.example', verification: 'unchecked' },
    source: 'workflow',
  },
  {
    _id: 'fjord.example',
    name: 'Fjord Synthetic',
    domains: ['fjord.example'],
    aliases: ['fjord synthetic'],
    contact: { mailbox: 'hello@fjord.example', verification: 'valid' },
    source: 'workflow',
  },
  {
    _id: 'grove.example',
    name: 'Grove Synthetic',
    domains: ['grove.example'],
    aliases: ['grove synthetic'],
    source: 'workflow',
  },
];

const sent = (companyId, mailbox, n, threadId, messageId) => ({
  _id: `WF-0065:INITIAL:${companyId}`,
  companyId,
  type: 'initial',
  direction: 'outbound',
  mailbox,
  status: 'SENT',
  gmail: { messageId, threadId },
  occurredAt: day(n),
});

const actions = [
  sent('northwind.example', 'hello@northwind.example', 1, 'thread000north', 'msg000north1'),
  sent('bluefin.example', 'info@bluefin.example', 2, 'thread000blue', 'msg000blue1'),
  {
    _id: 'WF-0065:REPLY:bluefin.example:1',
    companyId: 'bluefin.example',
    type: 'reply',
    direction: 'inbound',
    mailbox: 'info@bluefin.example',
    status: 'RECORDED',
    gmail: { messageId: 'msg000blue2', threadId: 'thread000blue' },
    occurredAt: day(3),
  },
  sent('cedar.example', 'office@cedar.example', 3, 'thread000cedar', 'msg000cedar1'),
  {
    _id: 'WF-0065:BOUNCE:cedar.example',
    companyId: 'cedar.example',
    type: 'bounce',
    bounceKind: 'soft',
    direction: 'inbound',
    mailbox: 'office@cedar.example',
    status: 'RECORDED',
    occurredAt: day(4),
  },
  sent('drift.example', 'team@drift.example', 5, 'thread000drift', 'msg000drift1'),
  sent('ember.example', 'hi@ember.example', 5, 'thread000ember', 'msg000ember1'),
  sent('fjord.example', 'hello@fjord.example', 6, 'thread000fjord', 'msg000fjord1'),
];

const suppressions = [
  {
    _id: 'mailbox:hello@fjord.example',
    scope: 'mailbox',
    reason: 'opt_out',
    value: 'hello@fjord.example',
    createdBy: 'workflow',
  },
  {
    _id: 'mailbox:unrelated@other.example',
    scope: 'mailbox',
    reason: 'hard_bounce',
    value: 'unrelated@other.example',
    createdBy: 'workflow',
  },
];

const outreachModels = [OutreachCompany, OutreachAction, OutreachSuppression, OutreachAudit];

const resetOutreach = async () => {
  await Promise.all(outreachModels.map((model) => model.deleteMany({})));
};

const seedOutreach = async () => {
  await resetOutreach();
  await Promise.all(outreachModels.map((model) => model.syncIndexes()));
  await OutreachCompany.insertMany(companies);
  await OutreachAction.insertMany(actions);
  await OutreachSuppression.insertMany(suppressions);
};

module.exports = { seedOutreach, resetOutreach, companies, actions, suppressions };
