import api from '../lib/api';

const BASE = '/api/admin/outreach';

export const getOutreachStatus = async () => (await api.get(`${BASE}/status`)).data?.enabled === true;

export const getOutreachCompanies = (params = {}) => api.get(`${BASE}/companies`, { params });

export const getOutreachCompany = (companyId) => api.get(`${BASE}/companies/${encodeURIComponent(companyId)}`);

export const getOutreachConversation = (companyId) =>
  api.get(`${BASE}/companies/${encodeURIComponent(companyId)}/conversation`);

export const createOutreachCompany = (payload) => api.post(`${BASE}/companies`, payload);

export const updateOutreachCompany = (companyId, payload) =>
  api.patch(`${BASE}/companies/${encodeURIComponent(companyId)}`, payload);

export const setOutreachCallPriority = (companyId, upvoted) =>
  api.put(`${BASE}/companies/${encodeURIComponent(companyId)}/call-priority`, { upvoted });

export const blockOutreachCompany = (companyId) =>
  api.post(`${BASE}/companies/${encodeURIComponent(companyId)}/block`, { confirmCompanyId: companyId });

export const exportOutreachContacts = (format, params = {}) =>
  api.get(`${BASE}/export/${format}`, { params, responseType: 'blob' });
