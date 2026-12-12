const {
  preflightCutover,
  applyForwardInsert,
  proposeRollback,
} = require('../services/outreach/outreachMigrationAdapter');

// Minimal in-memory stand-in for a Mongo Db handle: no real data, no network.
function createFakeDb(name, initialData = {}) {
  const store = {};
  for (const [key, docs] of Object.entries(initialData)) store[key] = [...docs];
  const insertManyMocks = {};
  const collection = jest.fn((collName) => {
    if (!store[collName]) store[collName] = [];
    if (!insertManyMocks[collName]) {
      insertManyMocks[collName] = jest.fn(async (docs) => {
        store[collName].push(...docs.map((doc) => ({ ...doc })));
      });
    }
    return {
      find: () => ({ toArray: async () => store[collName].map((doc) => ({ ...doc })) }),
      insertMany: insertManyMocks[collName],
    };
  });
  return { databaseName: name, collection, store, insertManyMocks };
}

const openSession = { inTransaction: () => true };
const closedSession = { inTransaction: () => false };
const pausedVerifiedTrigger = { paused: true, verified: true };
const validGuards = { controlTrigger: pausedVerifiedTrigger, backupVerified: true };

const prospectFixture = {
  control: [{ _id: 'WF-0065', operatorEnabled: false, liveEnabled: false, scheduleEnabled: false }],
  prospects: [{ _id: 'p1', companyId: 'orchid.example', email: 'info@orchid.example' }],
};

describe('outreachMigrationAdapter refusals', () => {
  test('preflight rejects when the control trigger is missing', async () => {
    const sourceDb = createFakeDb('legacy', prospectFixture);
    const targetDb = createFakeDb('outreach');
    const result = await preflightCutover({ sourceDb, targetDb, backupVerified: true });
    expect(result).toEqual({ ok: false, reason: 'control_not_paused' });
    expect(sourceDb.collection).not.toHaveBeenCalled();
    expect(targetDb.collection).not.toHaveBeenCalled();
  });

  test('preflight rejects a control trigger that is paused but not verified', async () => {
    const sourceDb = createFakeDb('legacy', prospectFixture);
    const targetDb = createFakeDb('outreach');
    const result = await preflightCutover({
      sourceDb,
      targetDb,
      controlTrigger: { paused: true, verified: false },
      backupVerified: true,
    });
    expect(result).toEqual({ ok: false, reason: 'control_not_verified' });
  });

  test('preflight rejects without a caller-verified external backup', async () => {
    const sourceDb = createFakeDb('legacy', prospectFixture);
    const targetDb = createFakeDb('outreach');
    const result = await preflightCutover({ sourceDb, targetDb, controlTrigger: pausedVerifiedTrigger });
    expect(result).toEqual({ ok: false, reason: 'backup_not_verified' });
  });

  test('preflight rejects source and target that resolve to the same database identity', async () => {
    const sourceDb = createFakeDb('shared');
    const targetDb = createFakeDb('shared');
    const result = await preflightCutover({ sourceDb, targetDb, ...validGuards });
    expect(result).toEqual({ ok: false, reason: 'source_target_identity_collision' });
    expect(sourceDb.collection).not.toHaveBeenCalled();
  });

  test('apply rejects a session that is not an active transaction', async () => {
    const sourceDb = createFakeDb('legacy', prospectFixture);
    const targetDb = createFakeDb('outreach');
    const result = await applyForwardInsert({ sourceDb, targetDb, session: closedSession, ...validGuards });
    expect(result).toEqual({ ok: false, reason: 'missing_transaction_session' });
    expect(targetDb.collection).not.toHaveBeenCalled();
  });

  test('apply rejects when no session is supplied at all', async () => {
    const sourceDb = createFakeDb('legacy', prospectFixture);
    const targetDb = createFakeDb('outreach');
    const result = await applyForwardInsert({ sourceDb, targetDb, ...validGuards });
    expect(result).toEqual({ ok: false, reason: 'missing_transaction_session' });
  });
});

describe('outreachMigrationAdapter copy', () => {
  test('plans and applies a forward insert for allowlisted collections only', async () => {
    const sourceDb = createFakeDb('legacy', prospectFixture);
    const targetDb = createFakeDb('outreach');

    const preflight = await preflightCutover({ sourceDb, targetDb, ...validGuards });
    expect(preflight.ok).toBe(true);
    expect(preflight.plan.outreach_prospects.insert).toEqual(prospectFixture.prospects);

    const applied = await applyForwardInsert({ sourceDb, targetDb, session: openSession, ...validGuards });
    expect(applied.ok).toBe(true);
    expect(applied.counts.outreach_prospects).toEqual({ source: 1, insert: 1, skipped: 0 });
    expect(targetDb.insertManyMocks.outreach_prospects).toHaveBeenCalledWith(
      prospectFixture.prospects,
      { session: openSession }
    );
    expect(targetDb.store.outreach_prospects).toEqual(prospectFixture.prospects);
  });

  test('never touches a collection outside the allowlist', async () => {
    const sourceDb = createFakeDb('legacy', prospectFixture);
    const targetDb = createFakeDb('outreach', { bookings: [{ _id: 'untouched' }] });

    await applyForwardInsert({ sourceDb, targetDb, session: openSession, ...validGuards });

    const touchedNames = targetDb.collection.mock.calls.map(([name]) => name);
    expect(touchedNames).not.toContain('bookings');
    expect(targetDb.store.bookings).toEqual([{ _id: 'untouched' }]);
  });
});

describe('outreachMigrationAdapter collision', () => {
  test('refuses and writes nothing when the target already holds a different document under the same id', async () => {
    const sourceDb = createFakeDb('legacy', prospectFixture);
    const targetDb = createFakeDb('outreach', {
      outreach_prospects: [{ _id: 'p1', companyId: 'orchid.example', email: 'different@orchid.example' }],
    });

    const result = await applyForwardInsert({ sourceDb, targetDb, session: openSession, ...validGuards });

    expect(result).toEqual({
      ok: false,
      reason: 'id_collision',
      details: { collection: 'outreach_prospects', id: 'p1' },
    });
    expect(targetDb.insertManyMocks.outreach_prospects).not.toHaveBeenCalled();
  });
});

describe('outreachMigrationAdapter idempotency', () => {
  test('repeating the forward insert after a successful apply is a no-op', async () => {
    const sourceDb = createFakeDb('legacy', prospectFixture);
    const targetDb = createFakeDb('outreach');

    const first = await applyForwardInsert({ sourceDb, targetDb, session: openSession, ...validGuards });
    expect(first.ok).toBe(true);
    expect(first.counts.outreach_prospects.insert).toBe(1);

    const second = await applyForwardInsert({ sourceDb, targetDb, session: openSession, ...validGuards });
    expect(second.ok).toBe(true);
    expect(second.counts.outreach_prospects).toEqual({ source: 1, insert: 0, skipped: 1 });

    expect(targetDb.insertManyMocks.outreach_prospects).toHaveBeenCalledTimes(1);
    expect(targetDb.store.outreach_prospects).toEqual(prospectFixture.prospects);
  });
});

describe('outreachMigrationAdapter rollback proposal', () => {
  test('proposeRollback never flips lanes active and performs no writes', () => {
    const result = proposeRollback({ paused: true, actions: [] });
    expect(result.ok).toBe(true);
    expect(result.lanes).toEqual({ legacy: { active: false }, outreach: { active: false } });
  });
});

test('caller attestations cannot override an active source sender or inconsistent mirror', async () => {
  const sourceDb = createFakeDb('legacy', {
    ...prospectFixture,
    control: [{ _id: 'WF-0065', operatorEnabled: false, liveEnabled: true, scheduleEnabled: false }],
  });
  const targetDb = createFakeDb('outreach');
  expect(await applyForwardInsert({ sourceDb, targetDb, session: openSession, ...validGuards }))
    .toEqual({ ok: false, reason: 'source_control_not_paused' });
  expect(targetDb.insertManyMocks.outreach_prospects).not.toHaveBeenCalled();
});
