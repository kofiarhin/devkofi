import { useState } from 'react';
import dashboard from '../../Pages/AdminDashboard/AdminDashboard.module.scss';
import { getApiError } from './outreachFormat';

const splitList = (value) =>
  value
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);

const toForm = (company) => ({
  name: company?.name || '',
  domains: (company?.domains || []).join(', '),
  aliases: (company?.aliases || []).join(', '),
  companyNumber: company?.companyNumber || '',
  mailbox: company?.contact?.mailbox || '',
  sourceUrl: company?.contact?.sourceUrl || '',
  summary: company?.fit?.summary || '',
  sector: company?.fit?.sector || '',
  location: company?.fit?.location || '',
  notes: company?.notes || '',
});

const FIT_KEYS = ['summary', 'sector', 'location'];

// Edits send only changed fields so the audit trail names what actually changed.
const toPayload = (form, company) => {
  const full = {
    name: form.name.trim(),
    domains: splitList(form.domains),
    aliases: splitList(form.aliases),
    companyNumber: form.companyNumber.trim() || null,
    mailbox: form.mailbox.trim() || null,
    sourceUrl: form.sourceUrl.trim(),
    fit: { summary: form.summary, sector: form.sector, location: form.location },
    notes: form.notes,
  };
  if (!company) return full;

  const initial = toForm(company);
  const payload = { expectedUpdatedAt: company.updatedAt };
  Object.keys(full).forEach((key) => {
    if (key === 'fit') {
      if (FIT_KEYS.some((fitKey) => form[fitKey] !== initial[fitKey])) payload.fit = full.fit;
    } else if (form[key] !== initial[key]) {
      payload[key] = full[key];
    }
  });
  return payload;
};

const FIELDS = [
  { key: 'name', label: 'Company name', required: true },
  { key: 'domains', label: 'Domains (comma separated)', required: true },
  { key: 'aliases', label: 'Known aliases (comma separated)' },
  { key: 'companyNumber', label: 'Company number' },
  { key: 'mailbox', label: 'Published business mailbox', type: 'email' },
  { key: 'sourceUrl', label: 'Source link', type: 'url' },
  { key: 'summary', label: 'Fit summary', multiline: true },
  { key: 'sector', label: 'Sector' },
  { key: 'location', label: 'Location' },
  { key: 'notes', label: 'Internal notes', multiline: true },
];

const OutreachCompanyForm = ({ company, mutation, onDone, onCancel }) => {
  const [form, setForm] = useState(() => toForm(company));
  const [error, setError] = useState('');

  const setValue = (key, value) => {
    setForm((current) => ({ ...current, [key]: value }));
    setError('');
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (!form.name.trim() || !splitList(form.domains).length) {
      setError('Company name and at least one domain are required.');
      return;
    }
    try {
      await mutation.mutateAsync(toPayload(form, company));
      onDone();
    } catch (apiError) {
      setError(getApiError(apiError, 'Company could not be saved.'));
    }
  };

  return (
    <form className={dashboard.panelForm} onSubmit={handleSubmit} noValidate>
      <p className={dashboard.cellMuted}>
        Saving never sends email or marks an address as verified. A changed mailbox returns to unchecked.
      </p>
      {FIELDS.map((field) => (
        <label key={field.key} className={dashboard.panelField}>
          <span>{field.label}</span>
          {field.multiline ? (
            <textarea rows="4" value={form[field.key]} onChange={(event) => setValue(field.key, event.target.value)} />
          ) : (
            <input
              type={field.type || 'text'}
              value={form[field.key]}
              required={field.required}
              onChange={(event) => setValue(field.key, event.target.value)}
            />
          )}
        </label>
      ))}

      {error ? <p className={dashboard.errorText} role="alert">{error}</p> : null}

      <div className={dashboard.panelActions}>
        <button type="submit" className={dashboard.primaryBtn} disabled={mutation.isPending}>
          {mutation.isPending ? 'Saving...' : company ? 'Save company' : 'Add company'}
        </button>
        <button type="button" className={dashboard.secondaryBtn} onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
};

export default OutreachCompanyForm;
