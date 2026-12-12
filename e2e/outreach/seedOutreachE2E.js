// Seeds a disposable local database with synthetic outreach fixtures for the
// Playwright run. Refuses any URI that is not a local *_e2e database.
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const Admin = require('../../server/models/Admin');
const { seedOutreach } = require('../../server/tests/fixtures/outreachFixtures');

const assertDisposable = (uri) => {
  const parsed = new URL(uri);
  const dbName = parsed.pathname.replace(/^\//, '');
  if (!['127.0.0.1', 'localhost'].includes(parsed.hostname) || !dbName.endsWith('_e2e')) {
    throw new Error('Refusing to seed: MONGO_URI must be a local *_e2e database');
  }
};

const seedOutreachE2E = async ({ uri, adminEmail, adminPassword }) => {
  assertDisposable(uri);
  const connection = await mongoose.connect(uri);
  try {
    await Admin.deleteMany({});
    await Admin.create({ email: adminEmail, password: await bcrypt.hash(adminPassword, 4), role: 'admin' });
    await seedOutreach();
  } finally {
    await connection.disconnect();
  }
};

module.exports = { seedOutreachE2E };
