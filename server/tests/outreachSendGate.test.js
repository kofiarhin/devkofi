const mongoose = require('mongoose');
const OutreachAction = require('../models/outreach/OutreachAction');
const OutreachSuppression = require('../models/outreach/OutreachSuppression');
const OutreachCompany = require('../models/outreach/OutreachCompany');
const { removeAndBlockCompany } = require('../services/outreach/outreachCompanyService');
const { filterDiscoveryCandidates, sendWithGate } = require('../services/outreach/outreachSendGate');
const { seedOutreach, resetOutreach } = require('./fixtures/outreachFixtures');

beforeAll(async () => {
  if (mongoose.connection.readyState === 0) await mongoose.connect(process.env.MONGO_URI);
});
beforeEach(seedOutreach);
afterAll(async () => {
  await resetOutreach();
  await mongoose.disconnect();
});

const fakeSender = () => {
  const sends = [];
  const send = jest.fn(async (candidate) => {
    sends.push(candidate.mailbox);
    return { messageId: `msg-${sends.length}`, threadId: `thread-${sends.length}` };
  });
  return { send, sends };
};

const rediscovered = {
  companyId: 'northwind-trading.example',
  name: 'Northwind Trading Ltd',
  domains: ['northwind-trading.example'],
  mailbox: 'sales@northwind-trading.example',
};

describe('discovery and pre-send gate', () => {
  it('yields zero sends for a removed company rediscovered under a known alias', async () => {
    await removeAndBlockCompany('northwind.example', 'northwind.example', 'admin@test');
    const { send, sends } = fakeSender();

    const { eligible, blocked } = await filterDiscoveryCandidates([rediscovered]);
    expect(eligible).toEqual([]);
    expect(blocked[0].reasons).toEqual(['removed_by_admin']);

    const result = await sendWithGate({ candidate: rediscovered, actionKey: 'WF-0065:INITIAL:nw-trading', send });
    expect(result).toMatchObject({ sent: false, reason: 'suppressed' });
    expect(sends).toEqual([]);
    expect(await OutreachAction.findById('WF-0065:INITIAL:nw-trading')).toBeNull();
  });

  it('matches by company number, known domain and blocked mailbox', async () => {
    await removeAndBlockCompany('northwind.example', 'northwind.example', 'admin@test');
    const candidates = [
      { companyId: 'a.example', name: 'Totally Different', companyNumber: 'sy 000001', domains: ['a.example'] },
      { companyId: 'b.example', name: 'Another Name', domains: ['northwind.example'] },
      { companyId: 'c.example', name: 'Third Name', domains: ['c.example'], mailbox: 'HELLO@northwind.example' },
      { companyId: 'unrelated.example', name: 'Unrelated Synthetic', domains: ['unrelated.example'], mailbox: 'hi@unrelated.example' },
    ];
    const { eligible, blocked } = await filterDiscoveryCandidates(candidates);
    expect(blocked).toHaveLength(3);
    expect(eligible.map((c) => c.companyId)).toEqual(['unrelated.example']);
  });

  it('skips a raced candidate blocked between discovery and send', async () => {
    const candidate = { companyId: 'cedar.example', name: 'Cedar Synthetic', domains: ['cedar.example'], mailbox: 'new@cedar.example' };
    const { eligible } = await filterDiscoveryCandidates([candidate]);
    expect(eligible).toHaveLength(1);

    await removeAndBlockCompany('cedar.example', 'cedar.example', 'admin@test'); // admin removes while queued

    const { send, sends } = fakeSender();
    const result = await sendWithGate({ candidate: eligible[0], actionKey: 'WF-0065:FOLLOW:cedar', send });
    expect(result.sent).toBe(false);
    expect(sends).toEqual([]);
  });

  it('does not send when suppression cannot be read', async () => {
    const spy = jest.spyOn(OutreachSuppression, 'find').mockImplementation(() => {
      throw new Error('unavailable');
    });
    const { send, sends } = fakeSender();
    const result = await sendWithGate({ candidate: rediscovered, actionKey: 'k-unavailable', send });
    await expect(filterDiscoveryCandidates([rediscovered])).rejects.toThrow('Suppression records could not be read');
    spy.mockRestore();
    expect(result).toEqual({ sent: false, reason: 'suppression_unavailable' });
    expect(sends).toEqual([]);
  });

  it('sends once for an eligible candidate, records the receipt and never duplicates on retry', async () => {
    const { send, sends } = fakeSender();
    const candidate = { ...rediscovered, companyId: 'kite.example', name: 'Kite Synthetic', domains: ['kite.example'], mailbox: 'hi@kite.example' };
    const first = await sendWithGate({ candidate, actionKey: 'WF-0065:INITIAL:kite', send });
    const retry = await sendWithGate({ candidate, actionKey: 'WF-0065:INITIAL:kite', send });
    expect(first.sent).toBe(true);
    expect(retry).toEqual({ sent: false, reason: 'already_reserved' });
    expect(sends).toEqual(['hi@kite.example']);
    expect(await OutreachAction.findById('WF-0065:INITIAL:kite').lean()).toMatchObject({
      status: 'SENT',
      gmail: { messageId: 'msg-1', threadId: 'thread-1' },
    });
  });

  it('records an unknown outcome and does not retry when the sender fails', async () => {
    const send = jest.fn().mockRejectedValue(new Error('timeout'));
    const candidate = { companyId: 'lark.example', name: 'Lark Synthetic', domains: ['lark.example'], mailbox: 'hi@lark.example' };
    const result = await sendWithGate({ candidate, actionKey: 'WF-0065:INITIAL:lark', send });
    const retry = await sendWithGate({ candidate, actionKey: 'WF-0065:INITIAL:lark', send });
    expect(result.reason).toBe('send_outcome_unknown');
    expect(retry.reason).toBe('already_reserved');
    expect(send).toHaveBeenCalledTimes(1);
    expect((await OutreachAction.findById('WF-0065:INITIAL:lark').lean()).status).toBe('UNKNOWN');
  });

  it('preserves opt-out scope: an opted-out mailbox stays blocked, its company is not company-blocked', async () => {
    const { eligible, blocked } = await filterDiscoveryCandidates([
      { companyId: 'fjord.example', name: 'Fjord Synthetic', domains: ['fjord.example'], mailbox: 'hello@fjord.example' },
    ]);
    expect(eligible).toEqual([]);
    expect(blocked[0].reasons).toEqual(['opt_out']);
    expect((await OutreachCompany.findById('fjord.example').lean()).removed.at).toBeNull();
  });
});
