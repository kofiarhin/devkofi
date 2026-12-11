import dashboard from '../../Pages/AdminDashboard/AdminDashboard.module.scss';
import useOutreachConversation from '../../hooks/queries/useOutreachConversation';
import { formatDateTime, getApiError } from './outreachFormat';
import s from './outreach.module.scss';

const STATE_MESSAGES = {
  no_thread: 'No Gmail thread is linked to this company yet.',
  not_configured: 'Gmail read access is not configured on this server, so messages cannot be shown here.',
  missing: 'The linked Gmail thread could not be found. It may have been deleted or moved.',
};

const GmailLinks = ({ threads }) =>
  threads.length ? (
    <div className={s.gmailLinks}>
      {threads.map((thread) => (
        <a key={thread.threadId} href={thread.gmailUrl} target="_blank" rel="noopener noreferrer">
          Open thread in Gmail
        </a>
      ))}
    </div>
  ) : null;

// Message bodies are rendered as plain text only; the server already reduced
// any HTML to inert text and never returns attachments or remote assets.
const OutreachConversation = ({ companyId }) => {
  const { data, isLoading, isError, error, refetch, isFetching } = useOutreachConversation(companyId);
  const conversation = data?.data?.data;

  if (isLoading) return <p className={dashboard.cellMuted}>Loading messages…</p>;

  if (isError) {
    return (
      <div className={s.notice} role="alert">
        <p>{getApiError(error, 'Messages could not be loaded.')}</p>
        <button type="button" className={dashboard.secondaryBtn} onClick={() => refetch()} disabled={isFetching}>
          {isFetching ? 'Retrying…' : 'Retry'}
        </button>
      </div>
    );
  }

  const { state, messages = [], threads = [], missingThreads = [], unmatchedActions = [], excludedCount = 0 } = conversation || {};

  return (
    <div className={s.conversation}>
      {STATE_MESSAGES[state] ? <p className={s.notice}>{STATE_MESSAGES[state]}</p> : null}
      {state === 'ok' && missingThreads.length ? (
        <p className={s.notice}>{missingThreads.length} linked thread(s) could not be found.</p>
      ) : null}

      <ol className={s.messageList} aria-label="Conversation">
        {messages.map((message) => (
          <li key={message.id} className={`${s.message} ${message.direction === 'sent' ? s.sent : s.received}`}>
            <div className={s.messageMeta}>
              <span className={s.direction}>{message.direction === 'sent' ? 'Sent' : 'Received'}</span>
              <time dateTime={message.date || undefined}>{formatDateTime(message.date)}</time>
            </div>
            <p className={s.messageSubject}>{message.subject || '(no subject)'}</p>
            <p className={s.messageAddresses}>From {message.from} · To {message.to}</p>
            <pre className={s.messageBody}>{message.body || '(no text body)'}</pre>
            {message.attachmentsHidden ? (
              <p className={dashboard.cellMuted}>{message.attachmentsHidden} attachment(s) not shown — open in Gmail.</p>
            ) : null}
          </li>
        ))}
      </ol>

      {unmatchedActions.length ? (
        <p className={dashboard.cellMuted}>
          {unmatchedActions.length} recorded message(s) were not found in Gmail and are not shown.
        </p>
      ) : null}
      {excludedCount ? (
        <p className={dashboard.cellMuted}>{excludedCount} message(s) in the thread do not involve this company and are hidden.</p>
      ) : null}
      <GmailLinks threads={threads} />
    </div>
  );
};

export default OutreachConversation;
