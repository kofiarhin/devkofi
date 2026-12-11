const mongoose = require('mongoose');
const { randomUUID } = require('node:crypto');
const { preflightCutover, applyForwardInsert } = require('../services/outreach/outreachMigrationAdapter');
const { ALLOWLISTED_COLLECTIONS, planMigration, planRollback } =
  require('../services/outreach/outreachMigrationPlan');
const { filterDiscoveryCandidates, sendWithGate } = require('../services/outreach/outreachSendGate');
const { previewOutreachSlot } = require('../services/outreach/outreachRunnerPreflight');
const { loadCompanyWithState } = require('../services/outreach/outreachCrmService');
const { blockCompany } = require('../services/outreach/outreachSuppressionService');

const uri = process.env.OUTREACH_REHEARSAL_URI;
const rehearsal = uri ? describe : describe.skip;

rehearsal('isolated outreach migration using MongoDB', () => {
  const prefix = 'atlas_ide262_rehearsal_' + randomUUID().replace(/-/g, '').slice(0, 16);
  let source;
  let destination;
  beforeAll(async () => {
    if (!/^mongodb:\/\/127\.0\.0\.1:[1-9]\d{0,4}\/atlas_rehearsal(?:\?directConnection=true)?$/.test(uri)) {
      throw new Error('Rehearsal requires a dedicated loopback MongoDB instance');
    }
    await mongoose.connect(uri, { dbName: prefix + '_target' });
    destination = mongoose.connection.db;
    source = mongoose.connection.getClient().db(prefix + '_legacy');
  });
  afterAll(async () => {
    try {
      for (const db of [source, destination]) if (db?.databaseName.startsWith(prefix + '_')) await db.dropDatabase();
    } finally {
      await mongoose.disconnect();
    }
  });

  const snapshot = async (db, names) => Object.fromEntries(await Promise.all(
    names.map(async (name) => [name, await db.collection(name).find({}).toArray()])
  ));
  test('preserves all eight collections, blocks known aliases and proves rollback', async () => {
    const id = 'orchid.example';
    const key = 'WF-0065:domain:orchid.example:initial';
    const mail = 'info@orchid.example';
    const fixtures = {
      prospects: [{ _id: 'p1', companyId: id, email: mail }],
      suppression: [{ _id: 'opt1', scope: 'mailbox', value: 'hello@opted.example', reason: 'opt_out' }],
      companies: [{ _id: id, name: 'Orchid', domain: id, aliases: ['orchid trading'], crm: { evidence: { lastAction: key, initialActionId: key, publicMailbox: mail } } }],
      opportunities: [{ _id: 'opp1', companyId: id }],
      control: [{ _id: 'WF-0065', operatorEnabled: false, liveEnabled: false, scheduleEnabled: false }],
      identity_claims: [{ _id: id, actionId: key }],
      runs: [{ _id: 'r1', remainingFreeCredits: 85 }],
      outreach_actions: [{ _id: key, companyId: 'legacy:orchid', state: 'SENT', to: mail, gmailMessageId: 'fake1',
        gmailThreadId: 'fake-thread1', sentAt: new Date('2026-12-01T09:00:00Z') },
        { _id: 'WF-0065:legacy-receipt-alias', companyId: id, state: 'SENT', to: mail,
          gmailMessageId: 'fake1', gmailThreadId: 'fake-thread1', sentAt: new Date('2026-12-01T09:00:00Z') }],
    };
    const names = Object.keys(ALLOWLISTED_COLLECTIONS);
    const mapped = Object.values(ALLOWLISTED_COLLECTIONS);
    for (const [name, rows] of Object.entries(fixtures)) await source.collection(name).insertMany(rows);
    await destination.collection('bookings').insertOne({ _id: 'untouched' });
    const original = await snapshot(source, names);
    const guard = { sourceDb: source, targetDb: destination,
      controlTrigger: { paused: true, verified: true }, backupVerified: true };
    const first = await preflightCutover(guard);
    expect(first.ok).toBe(true);
    const session = await mongoose.connection.startSession();
    try {
      const applied = await session.withTransaction(() => applyForwardInsert({ ...guard, session }));
      expect(applied.ok).toBe(true);
      const retried = await session.withTransaction(() => applyForwardInsert({ ...guard, session }));
      expect(retried.ok).toBe(true);
      expect(Object.values(retried.counts).every((c) => c.insert === 0)).toBe(true);
    } finally {
      await session.endSession();
    }
    const initialTarget = await snapshot(destination, mapped);
    expect(initialTarget.outreach_control[0].operatorEnabled).toBe(false);
    expect(initialTarget.outreach_identity_claims[0].actionId).toBe(key);
    expect(initialTarget.outreach_runs[0].remainingFreeCredits).toBe(85);
    expect(initialTarget.outreach_actions[0].gmail).toEqual({ messageId: 'fake1', threadId: 'fake-thread1' });
    const view = await loadCompanyWithState(id);
    expect(view.actions.map((item) => item._id)).toEqual([key]);
    expect(view.state.statusLabel).toMatch(/Contacted/);
    expect(initialTarget.outreach_actions).toHaveLength(2);
    expect(initialTarget.outreach_actions.find((item) => item.receiptAliasOf)).toMatchObject({ receiptAliasOf: key });
    const repeat = planMigration(original, initialTarget);
    expect(repeat.ok).toBe(true);
    expect(Object.values(repeat.counts).every((c) => c.insert === 0)).toBe(true);
    expect(await destination.collection('bookings').countDocuments({ _id: 'untouched' })).toBe(1);
    expect(await snapshot(source, names)).toEqual(original);

    const send = jest.fn();
    const candidate = { companyId: id, name: 'Orchid', domains: [id], mailbox: mail };
    expect((await sendWithGate({ candidate, actionKey: key, send })).sent).toBe(false);
    await blockCompany(initialTarget.outreach_companies[0], 'rehearsal');
    const alias = { companyId: 'alternate.example', name: 'Orchid Trading', mailbox: 'hi@alternate.example' };
    expect((await filterDiscoveryCandidates([alias])).eligible).toEqual([]);
    expect(send).not.toHaveBeenCalled();

    const args = { db: destination, expectedDatabase: destination.databaseName };
    const morning = {
      ...args, slot: '09:00',
      candidates: [{ candidate: alias, actionKey: 'WF-0065:alias:initial' },
        { candidate: { companyId: 'other.example', mailbox: 'hello@other.example' }, actionKey: key }],
    };
    expect(await previewOutreachSlot(morning)).toMatchObject({ ok: false, reason: 'outreach_paused', sent: 0 });
    await destination.collection('outreach_control').updateOne({ _id: 'WF-0065' }, { $set: {
      operatorEnabled: true, liveEnabled: true, scheduleEnabled: true,
    } });
    expect(await previewOutreachSlot({ ...morning, db: source })).toMatchObject({ ok: false, reason: 'wrong_database' });
    expect(await previewOutreachSlot(morning)).toEqual({ ok: true, sent: 0, blocked: 1, alreadyReserved: 1, eligible: 0 });
    expect(await previewOutreachSlot({ ...args, slot: '16:00', actionKeys: [key, 'WF-0065:missing'] }))
      .toEqual({ ok: true, sent: 0, checked: 1, held: 1 });
    await destination.collection('outreach_control').updateOne({ _id: 'WF-0065' }, { $set: {
      operatorEnabled: false, liveEnabled: false, scheduleEnabled: false,
    } });

    const added = { _id: 'post-switch-receipt', companyId: 'other.example', direction: 'outbound',
      status: 'SENT', gmail: { messageId: 'fake2', threadId: 'fake-thread2' } };
    await destination.collection('outreach_actions').insertOne(added);
    const after = await snapshot(destination, mapped);
    const rollback = planRollback({ paused: true, baselineSuppressionIds: ['opt1'],
      suppression: after.outreach_suppression, actions: after.outreach_actions });
    expect(rollback.ok).toBe(true);
    expect(rollback.preserveSuppression).toEqual(['company:orchid.example']);
    expect(rollback.preservedActions).toEqual(expect.arrayContaining([key, added._id]));
    expect(rollback.lanes).toEqual({ legacy: { active: false }, outreach: { active: false } });
    // Reconcile only destination-only records; preserve legacy format and keep both lanes paused.
    const block = after.outreach_suppression.find((row) => rollback.preserveSuppression.includes(row._id));
    const receipt = after.outreach_actions.find((row) => row._id === added._id);
    const legacyReceipt = { _id: receipt._id, companyId: receipt.companyId, state: receipt.status,
      gmailMessageId: receipt.gmail.messageId, gmailThreadId: receipt.gmail.threadId };
    await source.collection('suppression').insertOne(block);
    await source.collection('outreach_actions').insertOne(legacyReceipt);
    expect(await source.collection('outreach_actions').findOne({ _id: key })).toEqual(original.outreach_actions[0]);
    expect(await source.collection('outreach_actions').findOne({ _id: added._id })).toEqual(legacyReceipt);
    expect(await source.collection('suppression').findOne({ _id: 'company:orchid.example' })).toEqual(block);
    expect(await source.collection('suppression').findOne({ _id: 'opt1' })).toEqual(original.suppression[0]);
    expect(await source.collection('control').findOne({ _id: 'WF-0065' })).toEqual(original.control[0]);
    const blockedRollback = planRollback({ paused: true, actions: [{ _id: 'uncertain', state: 'UNKNOWN' }] });
    expect(blockedRollback.ok).toBe(false);
    expect(blockedRollback.lanes).toEqual({ legacy: { active: false }, outreach: { active: false } });
    expect(send).not.toHaveBeenCalled();
  });
});
