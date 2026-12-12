const express = require('express');
const request = require('supertest');

jest.mock('../controllers/adminOutreachController', () => {
  throw new Error('Inactive Outreach controller must not load');
});
jest.mock('../middleware/requireAdminAuth', () => (req, res, next) => {
  if (req.get('x-test-admin') !== 'yes') return res.sendStatus(401);
  return next();
});

delete process.env.OUTREACH_ADMIN_ENABLED;
const app = express().use('/api/admin', require('../routes/adminRoutes'));

test('Outreach capability is private and false by default', async () => {
  await request(app).get('/api/admin/outreach/status').expect(401);
  await request(app).get('/api/admin/outreach/status').set('x-test-admin', 'yes')
    .expect('Cache-Control', 'no-store').expect(200, { enabled: false });
});

test.each([
  ['get', 'companies'], ['post', 'companies'], ['get', 'companies/test.example'],
  ['patch', 'companies/test.example'], ['get', 'companies/test.example/conversation'],
  ['put', 'companies/test.example/call-priority'], ['post', 'companies/test.example/block'],
  ['get', 'export/csv'], ['get', 'export/json'],
])('disabled Outreach does not mount %s %s', async (method, route) => {
  await request(app)[method]('/api/admin/outreach/' + route).set('x-test-admin', 'yes').expect(404);
});
