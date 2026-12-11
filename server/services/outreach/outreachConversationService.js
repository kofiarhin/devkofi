const { GmailUnavailableError } = require('./gmailThreadReader');
const { countAttachments, extractAddresses, extractBodyText, getHeader } = require('./gmailMessageText');

const THREAD_ID_PATTERN = /^[A-Za-z0-9_-]{6,64}$/;

const gmailThreadUrl = (threadId) => `https://mail.google.com/mail/u/0/#all/${threadId}`;

const belongsToCompany = (address, company) => {
  const domain = address.split('@')[1] || '';
  return (
    address === company.contact?.mailbox ||
    (company.domains || []).some((known) => domain === known || domain.endsWith(`.${known}`))
  );
};

const toMessage = (message, threadId, actionsByMessageId) => {
  const payload = message.payload || {};
  const from = getHeader(payload, 'From');
  const date = message.internalDate ? new Date(Number(message.internalDate)) : new Date(getHeader(payload, 'Date'));
  return {
    id: message.id,
    threadId,
    direction: (message.labelIds || []).includes('SENT') ? 'sent' : 'received',
    from,
    to: getHeader(payload, 'To'),
    subject: getHeader(payload, 'Subject'),
    date: Number.isNaN(date.getTime()) ? null : date.toISOString(),
    body: extractBodyText(payload),
    attachmentsHidden: countAttachments(payload),
    actionId: actionsByMessageId.get(message.id)?._id || null,
  };
};

// Reads only threads linked from this company's ledger actions; callers can
// never supply a thread ID. Messages in those threads that do not involve the
// company's mailbox or domains are excluded and only counted.
const getCompanyConversation = async ({ company, actions, reader }) => {
  const threadIds = [...new Set(actions.map((a) => a.gmail?.threadId).filter((id) => id && THREAD_ID_PATTERN.test(id)))];
  const base = { threads: threadIds.map((id) => ({ threadId: id, gmailUrl: gmailThreadUrl(id) })) };

  if (!threadIds.length) return { ...base, state: 'no_thread', messages: [], missingThreads: [], unmatchedActions: [] };
  if (!reader) return { ...base, state: 'not_configured', messages: [], missingThreads: [], unmatchedActions: [] };

  const actionsByMessageId = new Map(actions.filter((a) => a.gmail?.messageId).map((a) => [a.gmail.messageId, a]));
  const messages = new Map();
  const missingThreads = [];
  let excludedCount = 0;

  for (const threadId of threadIds) {
    const thread = await reader.getThread(threadId);
    if (!thread) {
      missingThreads.push(threadId);
      continue;
    }
    for (const raw of thread.messages || []) {
      const participants = ['From', 'To', 'Cc'].flatMap((h) => extractAddresses(getHeader(raw.payload, h)));
      if (!participants.some((address) => belongsToCompany(address, company))) {
        excludedCount += 1;
        continue;
      }
      messages.set(raw.id, toMessage(raw, threadId, actionsByMessageId));
    }
  }

  const ordered = [...messages.values()].sort((a, b) => String(a.date).localeCompare(String(b.date)));
  const unmatchedActions = actions
    .filter((a) => a.gmail?.messageId && !messages.has(a.gmail.messageId))
    .map((a) => ({ actionId: a._id, type: a.type, occurredAt: a.occurredAt }));

  return {
    ...base,
    state: missingThreads.length === threadIds.length ? 'missing' : 'ok',
    messages: ordered,
    missingThreads,
    unmatchedActions,
    excludedCount,
  };
};

module.exports = { getCompanyConversation, GmailUnavailableError, gmailThreadUrl };
