const {
  planMigration,
  applyPlan,
  planRollback,
  normalizeCompanyRecord,
  normalizeActionRecord,
} = require('../services/outreach/outreachMigrationPlan');

const legacyCompany = (overrides = {}) => ({
  _id: 'acme.test',
  name: 'Acme Test',
  domain: 'acme.test',
  crm: { callPriority: 1, callUpvotedAt: '2026-01-01T00:00:00.000Z' },
  extraLegacyField: 'kept',
  ...overrides,
});

const legacyAction = (overrides = {}) => ({
  _id: 'action-acme-initial',
  companyId: 'acme.test',
  state: 'SENT',
  to: 'hello@acme.test',
  sentAt: '2026-01-02T00:00:00.000Z',
  gmailMessageId: 'msg-1',
  gmailThreadId: 'thread-1',
  ...overrides,
});

describe('normalizeCompanyRecord / normalizeActionRecord', () => {
  test('maps legacy domain/name/crm while preserving original fields and stable id', () => {
    const normalized = normalizeCompanyRecord(legacyCompany());
    expect(normalized._id).toBe('acme.test');
    expect(normalized.name).toBe('Acme Test');
    expect(normalized.domains).toEqual(['acme.test']);
    expect(normalized.crm).toEqual({ callPriority: 1, callUpvotedAt: '2026-01-01T00:00:00.000Z' });
    expect(normalized.extraLegacyField).toBe('kept');
  });

  test('maps legacy state/to/sentAt/gmail ids onto the action shape, preserving id', () => {
    const normalized = normalizeActionRecord(legacyAction());
    expect(normalized._id).toBe('action-acme-initial');
    expect(normalized.status).toBe('SENT');
    expect(normalized.mailbox).toBe('hello@acme.test');
    expect(normalized.occurredAt).toBe('2026-01-02T00:00:00.000Z');
    expect(normalized.gmail).toEqual({ messageId: 'msg-1', threadId: 'thread-1' });
  });

  test('falls back to recordedAt when sentAt is absent', () => {
    const normalized = normalizeActionRecord(
      legacyAction({ sentAt: undefined, recordedAt: '2026-01-03T00:00:00.000Z', state: 'RECORDED' })
    );
    expect(normalized.occurredAt).toBe('2026-01-03T00:00:00.000Z');
    expect(normalized.status).toBe('RECORDED');
  });
});

describe('planMigration', () => {
  test('rejects an unallowlisted collection before touching any plan', () => {
    const result = planMigration({ not_a_real_collection: [{ _id: '1' }] });
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('unallowlisted_collection');
  });

  test('rejects migration when an action is in-flight (INTENT/SENDING)', () => {
    const result = planMigration({ outreach_actions: [legacyAction({ state: 'SENDING' })] });
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('in_flight_or_unknown_action');
  });

  test('rejects migration when an action status is UNKNOWN', () => {
    const result = planMigration({ outreach_actions: [legacyAction({ state: 'UNKNOWN' })] });
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('in_flight_or_unknown_action');
  });

  test('rejects migration when an action status is not in the model enum at all', () => {
    const result = planMigration({ outreach_actions: [legacyAction({ state: 'TOTALLY_MADE_UP' })] });
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('unrecognized_action_status');
  });

  test('rejects a source batch with a duplicate stable id (no duplicate action)', () => {
    const result = planMigration({
      outreach_actions: [legacyAction(), legacyAction({ sentAt: '2026-01-02T00:00:01.000Z' })],
    });
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('duplicate_id_in_source_batch');
  });

  test('rejects migration when a stable id collides with different destination content', () => {
    const migrated = planMigration({ outreach_actions: [legacyAction()] });
    expect(migrated.ok).toBe(true);
    const destination = { outreach_actions: migrated.plan.outreach_actions.insert };

    const result = planMigration(
      { outreach_actions: [legacyAction({ gmailMessageId: 'msg-DIFFERENT' })] },
      destination
    );
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('id_collision');
    expect(result.details).toEqual({ collection: 'outreach_actions', id: 'action-acme-initial' });
  });

  test('flags master-switch drift when control operatorEnabled differs from destination', () => {
    const result = planMigration(
      { control: [{ _id: 'master', operatorEnabled: true }] },
      { outreach_control: [{ _id: 'master', operatorEnabled: false }] }
    );
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('master_switch_drift');
  });

  test('does not flag drift when the master switch value matches', () => {
    const result = planMigration(
      { control: [{ _id: 'master', operatorEnabled: false }] },
      { outreach_control: [{ _id: 'master', operatorEnabled: false }] }
    );
    expect(result.ok).toBe(true);
  });

  test('maps all eight allowlisted collections to their outreach-prefixed names', () => {
    const result = planMigration({
      prospects: [{ _id: 'p1' }],
      suppression: [{ _id: 's1', scope: 'domain', value: 'acme.test' }],
      companies: [legacyCompany()],
      opportunities: [{ _id: 'o1' }],
      control: [{ _id: 'master', operatorEnabled: false }],
      identity_claims: [{ _id: 'c1' }],
      runs: [{ _id: 'r1' }],
      outreach_actions: [legacyAction()],
    });

    expect(result.ok).toBe(true);
    expect(Object.keys(result.plan).sort()).toEqual(
      [
        'outreach_prospects',
        'outreach_suppression',
        'outreach_companies',
        'outreach_opportunities',
        'outreach_control',
        'outreach_identity_claims',
        'outreach_runs',
        'outreach_actions',
      ].sort()
    );
    expect(result.plan.outreach_companies.insert[0]._id).toBe('acme.test');
  });

  test('builds insert lists in stable source order (insertion order determinism)', () => {
    const docs = ['z1', 'a2', 'm3'].map((id) => legacyCompany({ _id: id }));
    const result = planMigration({ companies: docs });
    expect(result.ok).toBe(true);
    expect(result.plan.outreach_companies.insert.map((d) => d._id)).toEqual(['z1', 'a2', 'm3']);
  });

  test('counts never drift: source count equals insert + skipped for every collection', () => {
    const docs = [legacyCompany({ _id: 'c1' }), legacyCompany({ _id: 'c2' }), legacyCompany({ _id: 'c3' })];
    const result = planMigration({ companies: docs });
    const counts = result.counts.outreach_companies;
    expect(counts.source).toBe(3);
    expect(counts.insert + counts.skipped).toBe(counts.source);
  });

  test('a second pass over the same source and the resulting destination is a no-op', () => {
    const source = {
      companies: [legacyCompany({ _id: 'c1' }), legacyCompany({ _id: 'c2' })],
      outreach_actions: [legacyAction({ _id: 'a1' }), legacyAction({ _id: 'a2', companyId: 'c2' })],
    };

    const firstPass = planMigration(source);
    expect(firstPass.ok).toBe(true);
    expect(firstPass.plan.outreach_companies.insert).toHaveLength(2);
    expect(firstPass.plan.outreach_actions.insert).toHaveLength(2);

    const destinationAfterFirstPass = applyPlan({}, firstPass.plan);

    const secondPass = planMigration(source, destinationAfterFirstPass);
    expect(secondPass.ok).toBe(true);
    expect(secondPass.plan.outreach_companies.insert).toHaveLength(0);
    expect(secondPass.plan.outreach_actions.insert).toHaveLength(0);
    expect(secondPass.plan.outreach_companies.skipped).toEqual(['c1', 'c2']);
    expect(secondPass.plan.outreach_actions.skipped).toEqual(['a1', 'a2']);
  });
});

describe('planRollback', () => {
  test('rejects rollback when the migration is not paused', () => {
    const result = planRollback({ paused: false, actions: [], suppression: [] });
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('rollback_requires_paused_state');
  });

  test('rejects rollback when paused is omitted entirely', () => {
    const result = planRollback({});
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('rollback_requires_paused_state');
  });

  test('preserves suppression entries created after migration (new blocks/opt-outs)', () => {
    const result = planRollback({
      paused: true,
      baselineSuppressionIds: ['pre-existing-block'],
      suppression: [
        { _id: 'pre-existing-block' },
        { _id: 'new-block-from-admin' },
        { _id: 'new-opt-out' },
      ],
      actions: [],
    });
    expect(result.ok).toBe(true);
    expect(result.preserveSuppression.sort()).toEqual(['new-block-from-admin', 'new-opt-out']);
  });

  test('preserves verified sends and allows other actions to revert', () => {
    const result = planRollback({
      paused: true,
      suppression: [],
      actions: [
        legacyAction({ _id: 'verified-send', state: 'SENT', gmailMessageId: 'msg-ok' }),
        legacyAction({ _id: 'plain-fail', state: 'FAILED', gmailMessageId: undefined }),
      ],
    });
    expect(result.ok).toBe(true);
    expect(result.preservedActions).toEqual(['verified-send']);
    expect(result.revertable).toEqual(['plain-fail']);
  });

  test('blocks rollback on an ambiguous receipt (SENT without a Gmail message id)', () => {
    const result = planRollback({
      paused: true,
      suppression: [],
      actions: [legacyAction({ _id: 'ambiguous', state: 'SENT', gmailMessageId: undefined })],
    });
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('ambiguous_receipts_block_rollback');
    expect(result.blockedActions).toEqual([{ id: 'ambiguous', reason: 'ambiguous_receipt' }]);
    expect(result.revertable).toEqual([]);
  });

  test('blocks rollback on a SENDING or UNKNOWN action outcome', () => {
    const sending = planRollback({ paused: true, actions: [legacyAction({ state: 'SENDING' })] });
    const unknown = planRollback({ paused: true, actions: [legacyAction({ state: 'UNKNOWN' })] });
    expect(sending.ok).toBe(false);
    expect(unknown.ok).toBe(false);
  });

  test('defaults both lanes to inactive until a separate verification step runs', () => {
    const result = planRollback({ paused: true, actions: [], suppression: [] });
    expect(result.lanes).toEqual({ legacy: { active: false }, outreach: { active: false } });
  });
});

test('keeps existing nested CRM evidence when adding dashboard fields', () => {
  expect(normalizeCompanyRecord({ _id: 'orchid.example', name: 'Orchid', domain: 'orchid.example',
    crm: { evidence: { lastAction: 'record-1' } } }).crm.evidence).toEqual({ lastAction: 'record-1' });
});

test('legacy sent mail is recognisable as outbound in the dashboard', () => {
  expect(normalizeActionRecord({ _id: 'receipt-1', state: 'SENT', to: 'info@orchid.example',
    gmailMessageId: 'mock-1', gmailThreadId: 'mock-thread' })).toMatchObject({
    direction: 'outbound', type: 'initial', status: 'SENT', gmail: { messageId: 'mock-1', threadId: 'mock-thread' },
  });
});

test('an accepted send with no provider receipt blocks migration', () => {
  expect(planMigration({ outreach_actions: [{ _id: 'missing-receipt', state: 'SENT' }] }))
    .toMatchObject({ ok: false, reason: 'sent_receipt_missing' });
});

test('rollback also blocks a reserved intent, even if it is not yet SENDING', () => {
  expect(planRollback({ paused: true, actions: [{ _id: 'reserved', state: 'INTENT' }] }))
    .toMatchObject({ ok: false, reason: 'ambiguous_receipts_block_rollback' });
});

test('uses saved CRM links to connect historical mail and retains alternate reservation keys', () => {
  const company = { _id: 'orchid.example', name: 'Orchid', domain: 'orchid.example',
    crm: { evidence: { initialActionId: 'key:primary', publicMailbox: 'INFO@orchid.example',
      contactSource: 'https://orchid.example/contact', verificationStatus: 'do_not_mail', verificationSubstatus: 'role_based' } } };
  const common = { state: 'SENT', gmailMessageId: 'receipt-1', gmailThreadId: 'thread-1' };
  const result = planMigration({ companies: [company], outreach_actions: [
    { ...common, _id: 'key:primary', companyId: 'legacy:orchid' },
    { ...common, _id: 'key:alternate', companyId: 'orchid.example' },
  ] });
  expect(result.ok).toBe(true);
  expect(result.plan.outreach_actions.insert).toEqual([
    expect.objectContaining({ _id: 'key:primary', companyId: 'orchid.example', legacyCompanyId: 'legacy:orchid',
      mailbox: 'info@orchid.example', gmail: { messageId: 'receipt-1', threadId: 'thread-1' } }),
    expect.objectContaining({ _id: 'key:alternate', receiptAliasOf: 'key:primary' }),
  ]);
  expect(result.plan.outreach_companies.insert[0].contact).toMatchObject({
    mailbox: 'info@orchid.example', verification: 'role_only_accepted',
  });
});

test('refuses conflicting company ownership instead of guessing', () => {
  const company = (_id, initialActionId) => ({ _id, crm: { evidence: { initialActionId } } });
  expect(planMigration({ companies: [company('a.example', 'a'), company('b.example', 'b')], outreach_actions: [
    { _id: 'a', state: 'SENT', gmailMessageId: 'same-receipt' },
    { _id: 'b', state: 'SENT', gmailMessageId: 'same-receipt' },
  ] })).toEqual({ ok: false, reason: 'legacy_company_receipt_conflict' });
});

test('does not treat a timeout or missing publication evidence as eligible', () => {
  const doc = (verificationStatus, contactSource) => ({ _id: 'orchid.example',
    crm: { evidence: { publicMailbox: 'info@orchid.example', verificationStatus, contactSource } } });
  expect(normalizeCompanyRecord(doc('TIMEOUT_NO_VERDICT', 'https://orchid.example')).contact.verification).toBe('unchecked');
  expect(normalizeCompanyRecord(doc('valid', '')).contact.verification).toBe('unchecked');
});
