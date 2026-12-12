import { useEffect, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import dashboard from '../../Pages/AdminDashboard/AdminDashboard.module.scss';
import useOutreachCompany from '../../hooks/queries/useOutreachCompany';
import {
  blockOutreachCompany,
  createOutreachCompany,
  setOutreachCallPriority,
  updateOutreachCompany,
} from '../../services/outreachService';
import OutreachCompanyForm from './OutreachCompanyForm';
import OutreachConversation from './OutreachConversation';
import { VERIFICATION_LABELS, formatDate, formatDateTime, getApiError, statusTone } from './outreachFormat';
import s from './outreach.module.scss';

const ACTION_LABELS = { initial: 'Initial email', follow_up: 'Follow-up', reply: 'Reply', bounce: 'Bounce', opt_out: 'Opt-out' };

const BlockConfirm = ({ company, mutation, onCancel, onBlocked }) => (
  <div className={s.blockConfirm} role="group" aria-labelledby="block-confirm-title">
    <h4 id="block-confirm-title">Remove &amp; block outreach</h4>
    <p>
      This removes <strong>{company.name}</strong> from active lists, the call shortlist and exports, and blocks future
      outreach to it under every known identity:
    </p>
    <ul className={s.identityList}>
      <li>ID: {company.id}</li>
      {company.companyNumber ? <li>Company number: {company.companyNumber}</li> : null}
      <li>Domains: {company.domains.join(', ')}</li>
      {company.aliases?.length ? <li>Aliases: {company.aliases.join(', ')}</li> : null}
      {company.contact?.mailbox ? <li>Mailbox: {company.contact.mailbox}</li> : null}
    </ul>
    <p className={dashboard.cellMuted}>Past receipts and other suppressions are kept. Already-sent email cannot be recalled.</p>
    {mutation.error ? <p className={dashboard.errorText} role="alert">{getApiError(mutation.error, 'Block could not be saved. The company is still active.')}</p> : null}
    <div className={dashboard.panelActions}>
      <button
        type="button"
        className={dashboard.dangerBtn}
        disabled={mutation.isPending}
        onClick={() => mutation.mutate(company.id, { onSuccess: onBlocked })}
      >
        {mutation.isPending ? 'Blocking…' : 'Confirm remove & block'}
      </button>
      <button type="button" className={dashboard.secondaryBtn} onClick={onCancel}>Cancel</button>
    </div>
  </div>
);

const CompanyDetail = ({ detail, onEdit, onBlock, callMutation }) => {
  const { company, state, actions, audit, suppressions } = detail;
  return (
    <div className={dashboard.panelStack}>
      <div className={s.detailHead}>
        <span className={`${s.pill} ${s[statusTone(state.statusKey)]}`}>{state.statusLabel}</span>
        {state.callUpvoted ? <span className={`${s.pill} ${s.call}`}>Call shortlist</span> : null}
      </div>
      <h3>{company.name}</h3>
      <dl className={s.facts}>
        <dt>Domains</dt><dd>{company.domains.join(', ')}</dd>
        {company.companyNumber ? (<><dt>Company number</dt><dd>{company.companyNumber}</dd></>) : null}
        <dt>Business mailbox</dt><dd>{company.contact?.mailbox || 'None recorded'}</dd>
        <dt>Mailbox check</dt><dd>{VERIFICATION_LABELS[company.contact?.verification] || 'Unchecked'}</dd>
        <dt>Fit</dt><dd>{[company.fit?.summary, company.fit?.sector, company.fit?.location].filter(Boolean).join(' · ') || '—'}</dd>
        <dt>Last activity</dt><dd>{formatDate(state.lastActivityAt)}</dd>
        {company.contact?.sourceUrl ? (
          <><dt>Source</dt><dd><a href={company.contact.sourceUrl} target="_blank" rel="noopener noreferrer">Published source</a></dd></>
        ) : null}
      </dl>
      {suppressions.length ? (
        <p className={s.notice}>Suppressed: {suppressions.map((x) => `${x.reason.replace(/_/g, ' ')} (${x.scope})`).join(', ')}</p>
      ) : null}

      <section aria-labelledby="notes-title">
        <h4 id="notes-title" className={s.sectionTitle}>Internal notes</h4>
        <p className={s.notes}>{company.notes || 'No notes yet.'}</p>
      </section>

      <div className={dashboard.panelActions}>
        <button type="button" className={dashboard.primaryBtn} onClick={onEdit}>Edit details &amp; notes</button>
        <button
          type="button"
          className={dashboard.secondaryBtn}
          disabled={callMutation.isPending}
          onClick={() => callMutation.mutate(!state.callUpvoted)}
        >
          {state.callUpvoted ? 'Remove from call shortlist' : 'Upvote for a call'}
        </button>
        <button type="button" className={dashboard.dangerBtn} onClick={onBlock}>Remove &amp; block</button>
      </div>
      {callMutation.error ? <p className={dashboard.errorText} role="alert">{getApiError(callMutation.error)}</p> : null}

      <section aria-labelledby="conversation-title">
        <h4 id="conversation-title" className={s.sectionTitle}>Conversation</h4>
        <OutreachConversation companyId={company.id} />
      </section>

      <section aria-labelledby="timeline-title">
        <h4 id="timeline-title" className={s.sectionTitle}>Outreach record</h4>
        {actions.length ? (
          <ol className={s.timeline}>
            {actions.map((action) => (
              <li key={action.id}>
                <span>{ACTION_LABELS[action.type] || action.type}</span>
                <span className={dashboard.cellMuted}>{action.status}{action.bounceKind ? ` · ${action.bounceKind}` : ''} · {formatDateTime(action.occurredAt)}</span>
              </li>
            ))}
          </ol>
        ) : <p className={dashboard.cellMuted}>No outreach recorded.</p>}
      </section>

      {audit.length ? (
        <section aria-labelledby="audit-title">
          <h4 id="audit-title" className={s.sectionTitle}>Change history</h4>
          <ol className={s.timeline}>
            {audit.map((entry) => (
              <li key={`${entry.at}-${entry.action}`}>
                <span>{entry.action.replace(/_/g, ' ')}{entry.fields.length ? ` (${entry.fields.join(', ')})` : ''}</span>
                <span className={dashboard.cellMuted}>{entry.actor} · {formatDateTime(entry.at)}</span>
              </li>
            ))}
          </ol>
        </section>
      ) : null}
    </div>
  );
};

const OutreachCompanyPanel = ({ companyId, onClose, onBlocked }) => {
  const queryClient = useQueryClient();
  const isNew = !companyId;
  const [mode, setMode] = useState(isNew ? 'edit' : 'details');
  const closeRef = useRef(null);
  const { data, isLoading, isError, refetch } = useOutreachCompany(companyId);
  const detail = data?.data?.data;

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (event) => event.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ['outreachCompanies'] }),
      queryClient.invalidateQueries({ queryKey: ['outreachCompany', companyId] }),
    ]);

  const saveMutation = useMutation({
    mutationFn: (payload) => (isNew ? createOutreachCompany(payload) : updateOutreachCompany(companyId, payload)),
    onSuccess: refresh,
  });
  const callMutation = useMutation({ mutationFn: (upvoted) => setOutreachCallPriority(companyId, upvoted), onSuccess: refresh });
  const blockMutation = useMutation({ mutationFn: blockOutreachCompany, onSuccess: refresh });

  const renderBody = () => {
    if (isNew) return <OutreachCompanyForm mutation={saveMutation} onDone={onClose} onCancel={onClose} />;
    if (isLoading) return <p className={dashboard.cellMuted}>Loading company…</p>;
    if (isError || !detail) {
      return (
        <div className={s.notice} role="alert">
          <p>Company could not be loaded.</p>
          <button type="button" className={dashboard.secondaryBtn} onClick={() => refetch()}>Retry</button>
        </div>
      );
    }
    if (mode === 'edit') {
      return <OutreachCompanyForm company={{ ...detail.company }} mutation={saveMutation} onDone={() => setMode('details')} onCancel={() => setMode('details')} />;
    }
    if (mode === 'block') {
      return <BlockConfirm company={detail.company} mutation={blockMutation} onCancel={() => setMode('details')} onBlocked={onBlocked} />;
    }
    return <CompanyDetail detail={detail} onEdit={() => setMode('edit')} onBlock={() => setMode('block')} callMutation={callMutation} />;
  };

  return (
    <div className={dashboard.overlay}>
      <aside className={dashboard.panel} role="dialog" aria-modal="true" aria-labelledby="outreach-panel-title">
        <div className={dashboard.panelTop}>
          <h2 id="outreach-panel-title">{isNew ? 'Add company' : 'Company record'}</h2>
          <button ref={closeRef} type="button" className={dashboard.closeBtn} onClick={onClose}>Close</button>
        </div>
        {renderBody()}
      </aside>
    </div>
  );
};

export default OutreachCompanyPanel;
