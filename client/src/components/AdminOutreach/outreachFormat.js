export const getApiError = (error, fallback = 'Something went wrong. Please try again.') =>
  error?.response?.data?.error || fallback;

export const formatDate = (iso) =>
  iso
    ? new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(iso))
    : '—';

export const formatDateTime = (iso) =>
  iso
    ? new Intl.DateTimeFormat('en-GB', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        timeZone: 'UTC',
        timeZoneName: 'short',
      }).format(new Date(iso))
    : '—';

export const VERIFICATION_LABELS = {
  unchecked: 'Unchecked',
  valid: 'Verified',
  role_only_accepted: 'Shared inbox · accepted',
  risky: 'Risky',
  invalid: 'Invalid',
  unknown: 'Uncertain',
};

const CLEAR_STATUSES = new Set(['contacted', 'replied', 'not_contacted']);

export const statusTone = (statusKey) => (CLEAR_STATUSES.has(statusKey) ? 'neutral' : 'warn');
