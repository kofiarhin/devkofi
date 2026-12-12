import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import AdminOutreachTab from './AdminOutreachTab';
import {
  blockOutreachCompany,
  createOutreachCompany,
  exportOutreachContacts,
  getOutreachCompanies,
  getOutreachCompany,
  getOutreachConversation,
  setOutreachCallPriority,
  updateOutreachCompany,
} from '../../services/outreachService';
import downloadFile from '../../utils/downloadFile';

vi.mock('react-redux', () => ({
  useSelector: (selector) => selector({ auth: { admin: { email: 'admin@devkofi.test' } } }),
}));

vi.mock('../../services/outreachService', () => ({
  getOutreachCompanies: vi.fn(),
  getOutreachCompany: vi.fn(),
  getOutreachConversation: vi.fn(),
  createOutreachCompany: vi.fn(),
  updateOutreachCompany: vi.fn(),
  setOutreachCallPriority: vi.fn(),
  blockOutreachCompany: vi.fn(),
  exportOutreachContacts: vi.fn(),
}));

vi.mock('../../utils/downloadFile', () => ({
  default: vi.fn(),
  getFilenameFromDisposition: vi.fn(() => 'outreach-reusable-contacts.csv'),
}));

const summary = {
  id: 'northwind.example',
  name: 'Northwind Synthetic',
  domains: ['northwind.example'],
  mailbox: 'hello@northwind.example',
  statusKey: 'contacted',
  statusLabel: 'Contacted · no reply recorded',
  lastActivityAt: '2026-12-01T09:00:00.000Z',
  callUpvoted: false,
  readyToCall: true,
};

const detail = {
  company: {
    id: 'northwind.example',
    name: 'Northwind Synthetic',
    domains: ['northwind.example'],
    aliases: ['northwind synthetic'],
    contact: { mailbox: 'hello@northwind.example', verification: 'valid' },
    fit: { summary: 'Clinic' },
    notes: 'Synthetic note',
    updatedAt: '2026-12-05T00:00:00.000Z',
  },
  state: { ...summary },
  actions: [{ id: 'a1', type: 'initial', status: 'SENT', occurredAt: '2026-12-01T09:00:00.000Z' }],
  audit: [],
  suppressions: [],
};

const ok = (data) => Promise.resolve({ data: { success: true, data } });

const renderTab = () => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <AdminOutreachTab />
    </QueryClientProvider>
  );
};

describe('AdminOutreachTab', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getOutreachCompanies.mockImplementation(() => ok({ companies: [summary], total: 1, page: 1, limit: 20 }));
    getOutreachCompany.mockImplementation(() => ok(detail));
    getOutreachConversation.mockImplementation(() =>
      ok({
        state: 'ok',
        threads: [{ threadId: 't1', gmailUrl: 'https://mail.google.com/mail/u/0/#all/t1' }],
        messages: [
          { id: 'm1', direction: 'sent', subject: 'Synthetic hello', from: 'a', to: 'b', date: '2026-12-01T09:00:00.000Z', body: '<script>x</script> plain' },
        ],
      })
    );
  });

  it('lists companies with status and switches views and filters', async () => {
    const user = userEvent.setup();
    renderTab();
    expect(await screen.findByText('Northwind Synthetic')).toBeInTheDocument();
    expect(within(screen.getByRole('table')).getByText('Contacted · no reply recorded')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Needs attention' }));
    await waitFor(() => expect(getOutreachCompanies).toHaveBeenLastCalledWith(expect.objectContaining({ view: 'attention', page: 1 })));
    await user.selectOptions(screen.getByLabelText('Status'), 'opted_out');
    await waitFor(() => expect(getOutreachCompanies).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'opted_out' })));
  });

  it('shows a retryable error state', async () => {
    getOutreachCompanies.mockImplementation(() => Promise.reject({ response: { data: { error: 'Suppression records are unavailable. Nothing was changed.' } } }));
    renderTab();
    expect(await screen.findByRole('alert')).toHaveTextContent('Suppression records are unavailable');
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
  });

  it('opens a company, renders messages as text, and upvotes', async () => {
    const user = userEvent.setup();
    setOutreachCallPriority.mockImplementation(() => ok({}));
    renderTab();
    await user.click(await screen.findByRole('button', { name: 'Open Northwind Synthetic' }));
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByText('Synthetic note')).toBeInTheDocument();
    expect(await within(dialog).findByText('<script>x</script> plain')).toBeInTheDocument();
    expect(dialog.querySelector('script')).toBeNull();
    expect(within(dialog).getByRole('link', { name: 'Open thread in Gmail' })).toHaveAttribute('rel', 'noopener noreferrer');

    await user.click(within(dialog).getByRole('button', { name: 'Upvote for a call' }));
    await waitFor(() => expect(setOutreachCallPriority).toHaveBeenCalledWith('northwind.example', true));
  });

  it('sends only changed fields when editing', async () => {
    const user = userEvent.setup();
    updateOutreachCompany.mockImplementation(() => ok({}));
    renderTab();
    await user.click(await screen.findByRole('button', { name: 'Open Northwind Synthetic' }));
    await user.click(await screen.findByRole('button', { name: 'Edit details & notes' }));
    const notes = screen.getByLabelText('Internal notes');
    await user.clear(notes);
    await user.type(notes, 'Updated');
    await user.click(screen.getByRole('button', { name: 'Save company' }));
    await waitFor(() =>
      expect(updateOutreachCompany).toHaveBeenCalledWith('northwind.example', {
        expectedUpdatedAt: '2026-12-05T00:00:00.000Z',
        notes: 'Updated',
      })
    );
  });

  it('validates a new company before calling the API', async () => {
    const user = userEvent.setup();
    renderTab();
    await user.click(await screen.findByRole('button', { name: 'Add company' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Add company' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Company name and at least one domain are required.');
    expect(createOutreachCompany).not.toHaveBeenCalled();
  });

  it('cancels and confirms remove & block, reporting failure without success', async () => {
    const user = userEvent.setup();
    blockOutreachCompany.mockImplementationOnce(() => Promise.reject({ response: { data: { error: 'Outreach request failed' } } }));
    renderTab();
    await user.click(await screen.findByRole('button', { name: 'Open Northwind Synthetic' }));
    await user.click(await screen.findByRole('button', { name: 'Remove & block' }));
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(blockOutreachCompany).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Remove & block' }));
    expect(screen.getByText('Domains: northwind.example')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Confirm remove & block' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Outreach request failed');
    expect(screen.queryByText('Company removed and outreach blocked.')).toBeNull();

    blockOutreachCompany.mockImplementationOnce(() => ok({ blocked: true }));
    await user.click(screen.getByRole('button', { name: 'Confirm remove & block' }));
    expect(await screen.findByText('Company removed and outreach blocked.')).toBeInTheDocument();
    expect(blockOutreachCompany).toHaveBeenLastCalledWith('northwind.example', expect.anything());
  });

  it('exports reusable contacts with the current filters', async () => {
    const user = userEvent.setup();
    exportOutreachContacts.mockResolvedValue({ data: new Blob(['x']), headers: {} });
    renderTab();
    await user.click(await screen.findByRole('button', { name: 'Reusable contacts' }));
    await user.type(screen.getByLabelText('Search'), 'north');
    await user.click(screen.getByRole('button', { name: 'Export CSV' }));
    await waitFor(() => expect(exportOutreachContacts).toHaveBeenCalledWith('csv', { search: 'north', status: 'all' }));
    expect(downloadFile).toHaveBeenCalledTimes(1);
  });
});
