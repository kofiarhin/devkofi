const { BSON } = require('mongoose').mongo;
const { planMigration } = require('../services/outreach/outreachMigrationPlan');
test('the persisted alias receipt without a mailbox does not collide on replay', () => {
  const date = new Date('2026-01-01T00:00:00Z');
  const legacy = {outreach_actions:[
    {_id:'WF-0065:historical:alias',state:'SENT',gmailMessageId:'fixtureMessage',gmailThreadId:'fixtureThread',sentAt:date},
  ]};
  const first = planMigration(legacy, {});
  expect(first.ok).toBe(true);
  const docs = first.plan.outreach_actions.insert.map(x=>BSON.deserialize(BSON.serialize(x,{ignoreUndefined:false})));
  expect(docs[0]).not.toHaveProperty('mailbox');
  const second = planMigration(legacy,{outreach_actions:docs});
  expect(second.ok).toBe(true);
  expect(second.plan.outreach_actions.insert).toEqual([]);
});
