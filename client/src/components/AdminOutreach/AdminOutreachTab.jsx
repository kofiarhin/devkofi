import { useCallback, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import dashboard from '../../Pages/AdminDashboard/AdminDashboard.module.scss';
import useOutreachCompanies from '../../hooks/queries/useOutreachCompanies';
import { exportOutreachContacts } from '../../services/outreachService';
import downloadFile, { getFilenameFromDisposition } from '../../utils/downloadFile';
import OutreachCompanyPanel from './OutreachCompanyPanel';
import { formatDate, getApiError, statusTone } from './outreachFormat';
import s from './outreach.module.scss';

const VIEWS = [
  { value: 'active', label: 'All active companies' },
  { value: 'attention', label: 'Needs attention' },
  { value: 'reusable', label: 'Reusable contacts' },
  { value: 'shortlist', label: 'Call shortlist' },
];

const STATUS_OPTIONS = [
  { value: 'all', label: 'All statuses' },
  { value: 'not_contacted', label: 'Not contacted' },
  { value: 'contacted', label: 'Contacted · no reply recorded' },
  { value: 'reply_needs_review', label: 'Reply · review needed' },
  { value: 'replied', label: 'Reply recorded' },
  { value: 'send_uncertain', label: 'Send uncertain' },
  { value: 'bounce_unresolved', label: 'Soft/policy bounce' },
  { value: 'bounced', label: 'Bounced' },
  { value: 'opted_out', label: 'Opted out' },
  { value: 'suppressed', label: 'Suppressed' },
];

const EMPTY_MESSAGES = {
  active: 'No active companies match these filters.',
  attention: 'Nothing needs attention right now.',
  reusable: 'No reusable contacts match these filters.',
  shortlist: 'No companies are on the call shortlist.',
};

const DEFAULT_FILTERS = { view: 'active', search: '', status: 'all', page: 1, limit: 20 };

const ExportControls = ({ search, status }) => {
  const [message, setMessage] = useState('');
  const exportMutation = useMutation({ mutationFn: (format) => exportOutreachContacts(format, { search, status }) });

  const handleExport = (format) => {
    setMessage('');
    exportMutation.mutate(format, {
      onSuccess: (response) => {
        const fallback = `outreach-reusable-contacts-${new Date().toISOString().slice(0, 10)}.${format}`;
        downloadFile({ blob: response.data, filename: getFilenameFromDisposition(response.headers?.['content-disposition'], fallback) });
        setMessage(`${format.toUpperCase()} export downloaded.`);
      },
    });
  };

  return (
    <div className={s.exportControls}>
      <button type="button" className={dashboard.exportBtn} onClick={() => handleExport('csv')} disabled={exportMutation.isPending}>
        Export CSV
      </button>
      <button type="button" className={dashboard.exportBtn} onClick={() => handleExport('json')} disabled={exportMutation.isPending}>
        Export JSON
      </button>
      <p className={s.exportNote} role="status">
        {exportMutation.isError ? getApiError(exportMutation.error, 'Export failed. Please try again.') : message}
      </p>
    </div>
  );
};

const AdminOutreachTab = () => {
  const [filters, setFilters] = useState(DEFAULT_FILTERS);
  const [panel, setPanel] = useState(null); // { companyId } | { companyId: null } for add
  const [notice, setNotice] = useState('');
  const { data, isLoading, isError, error, refetch, isFetching } = useOutreachCompanies(filters);
  const { companies = [], total = 0, limit = filters.limit, page = filters.page } = data?.data?.data || {};
  const totalPages = Math.ceil(total / limit) || 1;

  const syncFilters = (patch) => setFilters((current) => ({ ...current, page: 1, ...patch }));
  const closePanel = useCallback(() => setPanel(null), []);
  const handleBlocked = useCallback(() => {
    setPanel(null);
    setNotice('Company removed and outreach blocked.');
  }, []);

  return (
    <section aria-label="Outreach">
      <div className={s.views} role="group" aria-label="Outreach views">
        {VIEWS.map((view) => (
          <button
            key={view.value}
            type="button"
            className={`${s.viewBtn} ${filters.view === view.value ? s.viewActive : ''}`}
            aria-pressed={filters.view === view.value}
            onClick={() => syncFilters({ view: view.value })}
          >
            {view.label}
          </button>
        ))}
      </div>

      <div className={dashboard.sectionToolbar}>
        <div className={dashboard.filters}>
          <label className={dashboard.filterField}>
            <span>Search</span>
            <input
              type="search"
              value={filters.search}
              placeholder="Company, domain or mailbox"
              onChange={(event) => syncFilters({ search: event.target.value })}
            />
          </label>
          <label className={dashboard.filterField}>
            <span>Status</span>
            <select value={filters.status} onChange={(event) => syncFilters({ status: event.target.value })}>
              {STATUS_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </select>
          </label>
          <button type="button" className={dashboard.secondaryBtn} onClick={() => setFilters({ ...DEFAULT_FILTERS, view: filters.view })}>
            Reset
          </button>
        </div>
        <div className={s.toolbarActions}>
          <button type="button" className={dashboard.primaryBtn} onClick={() => setPanel({ companyId: null })}>Add company</button>
        </div>
      </div>

      {filters.view === 'reusable' ? <ExportControls search={filters.search} status={filters.status} /> : null}
      {notice ? <p className={s.success} role="status">{notice}</p> : null}

      {isLoading ? (
        <div className={dashboard.spinnerWrap}><div className={dashboard.spinner} aria-label="Loading companies" /></div>
      ) : isError ? (
        <div className={dashboard.empty}>
          <p role="alert">{getApiError(error, 'Companies could not be loaded.')}</p>
          <button type="button" className={dashboard.secondaryBtn} onClick={() => refetch()} disabled={isFetching}>Retry</button>
        </div>
      ) : !companies.length ? (
        <p className={dashboard.empty}>{EMPTY_MESSAGES[filters.view]}</p>
      ) : (
        <>
          <div className={dashboard.tableWrapper}>
            <table className={dashboard.table}>
              <thead className={dashboard.thead}>
                <tr>
                  <th>Company</th>
                  <th>Business mailbox</th>
                  <th>Status</th>
                  <th>Latest activity</th>
                  <th>Call</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody className={dashboard.tbody}>
                {companies.map((company) => (
                  <tr key={company.id}>
                    <td>
                      <strong>{company.name}</strong>
                      <div className={dashboard.cellMuted}>{company.domains.join(', ')}</div>
                    </td>
                    <td className={dashboard.cellMuted}>{company.mailbox || '—'}</td>
                    <td><span className={`${s.pill} ${s[statusTone(company.statusKey)]}`}>{company.statusLabel}</span></td>
                    <td className={dashboard.cellMono}>{formatDate(company.lastActivityAt)}</td>
                    <td>
                      {company.callUpvoted ? (
                        <span className={`${s.pill} ${company.readyToCall ? s.call : s.warn}`}>
                          {company.readyToCall ? 'Upvoted' : 'Upvoted · not clear to call'}
                        </span>
                      ) : '—'}
                    </td>
                    <td>
                      <button
                        type="button"
                        className={dashboard.actionBtn}
                        onClick={() => setPanel({ companyId: company.id })}
                        aria-label={`Open ${company.name}`}
                      >
                        Open
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className={dashboard.pagination}>
            <span>Page {page} of {totalPages} &mdash; {total} total</span>
            <div className={dashboard.paginationBtns}>
              <button type="button" className={dashboard.pageBtn} disabled={page <= 1} onClick={() => setFilters((f) => ({ ...f, page: f.page - 1 }))}>Prev</button>
              <button type="button" className={dashboard.pageBtn} disabled={page >= totalPages} onClick={() => setFilters((f) => ({ ...f, page: f.page + 1 }))}>Next</button>
            </div>
          </div>
        </>
      )}

      {panel ? <OutreachCompanyPanel companyId={panel.companyId} onClose={closePanel} onBlocked={handleBlocked} /> : null}
    </section>
  );
};

export default AdminOutreachTab;
