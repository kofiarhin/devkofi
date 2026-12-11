const { randomUUID } = require('node:crypto');
const mongoose = require('mongoose');
const OutreachAction = require('../models/outreach/OutreachAction');
const OutreachSuppression = require('../models/outreach/OutreachSuppression');
const OutreachCompany = require('../models/outreach/OutreachCompany');
const { removeAndBlockCompany } = require('../services/outreach/outreachCompanyService');
const { filterDiscoveryCandidates, sendWithGate } = require('../services/outreach/outreachSendGate');
const { seedOutreach } = require('./fixtures/outreachFixtures');

// Both outreach suites seed identical IDs. Keep their MongoDB data separate
// when Jest runs them in parallel against the same server.
const testDbName = 'outreach_send_gate_test_' + randomUUID().replace(/-/g, '');

beforeAll(async () => {
  await mongoose.connect(process.env.MONGO_URI, { dbName: testDbName });
});
beforeEach(seedOutreach);
afterAll(async () => {
  try {
    if (mongoose.connection.readyState === 1 && mongoose.connection.name === testDbName) {
      await mongoose.connection.dropDatabase();
    }
  } finally {
    await mongoose.disconnect();
  }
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

  // Lets a test act at the exact point the reservation has been persisted but
  // the sender has not been called yet (a queued send racing an admin action).
  const afterReservation = (fn) => {
    const create = OutreachAction.create.bind(OutreachAction);
    return jest.spyOn(OutreachAction, 'create').mockImplementation(async (...args) => {
      const reserved = await create(...args);
      await fn();
      return reserved;
    });
  };

  it('does not send when a block lands after the reservation and before the send', async () => {
    const candidate = { companyId: 'cedar.example', name: 'Cedar Synthetic', domains: ['cedar.example'], mailbox: 'new@cedar.example' };
    const spy = afterReservation(() => removeAndBlockCompany('cedar.example', 'cedar.example', 'admin@test'));
    const { send, sends } = fakeSender();
    const result = await sendWithGate({ candidate, actionKey: 'WF-0065:INITIAL:cedar-race', send });
    spy.mockRestore();
    // Even with the block lifted, the abandoned claim can never be won again.
    await OutreachSuppression.deleteOne({ _id: 'company:cedar.example' });
    const retry = await sendWithGate({ candidate, actionKey: 'WF-0065:INITIAL:cedar-race', send });

    expect(result).toEqual({ sent: false, reason: 'suppressed', suppressions: ['removed_by_admin'] });
    expect(retry).toEqual({ sent: false, reason: 'already_reserved' });
    expect(sends).toEqual([]);
    expect((await OutreachAction.findById('WF-0065:INITIAL:cedar-race').lean()).status).toBe('FAILED');
  });

  it('does not send when a block on a known alias lands after the reservation', async () => {
    const spy = afterReservation(() => removeAndBlockCompany('northwind.example', 'northwind.example', 'admin@test'));
    const { send, sends } = fakeSender();
    const result = await sendWithGate({ candidate: rediscovered, actionKey: 'WF-0065:INITIAL:nw-race', send });
    spy.mockRestore();

    expect(result).toMatchObject({ sent: false, reason: 'suppressed' });
    expect(sends).toEqual([]);
    expect((await OutreachAction.findById('WF-0065:INITIAL:nw-race').lean()).status).toBe('FAILED');
  });

  it('does not send when suppression becomes unreadable after the reservation', async () => {
    let findSpy;
    const spy = afterReservation(async () => {
      findSpy = jest.spyOn(OutreachSuppression, 'find').mockImplementation(() => {
        throw new Error('unavailable');
      });
    });
    const { send, sends } = fakeSender();
    const candidate = { companyId: 'kite.example', name: 'Kite Synthetic', domains: ['kite.example'], mailbox: 'hi@kite.example' };
    const result = await sendWithGate({ candidate, actionKey: 'WF-0065:INITIAL:kite-unreadable', send });
    findSpy.mockRestore();
    const retry = await sendWithGate({ candidate, actionKey: 'WF-0065:INITIAL:kite-unreadable', send });
    spy.mockRestore();

    expect(result).toEqual({ sent: false, reason: 'suppression_unavailable' });
    expect(retry).toEqual({ sent: false, reason: 'already_reserved' });
    expect(sends).toEqual([]);
    expect((await OutreachAction.findById('WF-0065:INITIAL:kite-unreadable').lean()).status).toBe('FAILED');
  });

  it('keeps the reservation and does not send when recording the skipped outcome fails', async () => {
    const spy = afterReservation(() => removeAndBlockCompany('cedar.example', 'cedar.example', 'admin@test'));
    const updateSpy = jest.spyOn(OutreachAction, 'updateOne').mockRejectedValueOnce(new Error('write failed'));
    const { send, sends } = fakeSender();
    const candidate = { companyId: 'cedar.example', name: 'Cedar Synthetic', domains: ['cedar.example'], mailbox: 'new@cedar.example' };
    const result = await sendWithGate({ candidate, actionKey: 'WF-0065:INITIAL:cedar-markfail', send });
    updateSpy.mockRestore();
    const retry = await sendWithGate({ candidate, actionKey: 'WF-0065:INITIAL:cedar-markfail', send });
    spy.mockRestore();

    expect(result).toMatchObject({ sent: false, reason: 'suppressed', outcomeRecorded: false });
    expect(retry).toMatchObject({ sent: false, reason: 'suppressed' });
    expect(sends).toEqual([]);
    expect((await OutreachAction.findById('WF-0065:INITIAL:cedar-markfail').lean()).status).toBe('SENDING');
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
