const { deriveCompanyState, toExportRow, toSummary } = require('../services/outreach/outreachCrmService');

test('legacy ISO activity and call-upvote dates are safe to sort and export', () => {
  const company = {
    _id: 'fixture.example', name: 'Fixture Company',
    contact: { mailbox: 'team@fixture.example', verification: 'valid' },
    crm: { callPriority: 1, callUpvotedAt: '2026-12-12T05:00:00.000Z' },
  };
  const actions = [
    { direction: 'outbound', status: 'SENT', type: 'initial', mailbox: company.contact.mailbox,
      gmail: { messageId: 'fixtureMessage' }, occurredAt: '2026-12-11T04:45:00.000Z' },
    { direction: 'inbound', type: 'reply', occurredAt: new Date('2026-12-12T01:00:00.000Z') },
    { direction: 'inbound', type: 'reply', occurredAt: 'not a date' },
  ];
  const state = deriveCompanyState(company, actions, []);
  expect(state.lastActivityAt.getTime()).toBe(Date.parse('2026-12-12T01:00:00.000Z'));
  expect(toSummary({company, state}).callUpvotedAt.toISOString()).toBe('2026-12-12T05:00:00.000Z');
  expect(toExportRow({company, state}).lastContactAt).toBe('2026-12-11T04:45:00.000Z');
});
