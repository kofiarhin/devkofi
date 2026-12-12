const mongoose = require('mongoose');

// One record per prospect company in the existing DevKofi application database.
// `_id` is the stable company identity (legacy convention: normalized primary domain).
const outreachCompanySchema = new mongoose.Schema(
  {
    _id: { type: String, required: true },
    name: { type: String, required: true, trim: true, maxlength: 200 },
    companyNumber: { type: String, trim: true, uppercase: true, default: undefined },
    domains: { type: [String], default: [] },
    aliases: { type: [String], default: [] },
    fit: {
      summary: { type: String, trim: true, maxlength: 2000, default: '' },
      sector: { type: String, trim: true, maxlength: 200, default: '' },
      location: { type: String, trim: true, maxlength: 200, default: '' },
    },
    contact: {
      mailbox: { type: String, trim: true, lowercase: true, default: undefined },
      sourceUrl: { type: String, trim: true, maxlength: 2000, default: '' },
      // Set only by the outreach workflow's approved verifier; never by admin edits.
      verification: {
        type: String,
        enum: ['unchecked', 'valid', 'role_only_accepted', 'risky', 'invalid', 'unknown'],
        default: 'unchecked',
      },
    },
    notes: { type: String, maxlength: 10000, default: '' },
    crm: {
      callPriority: { type: Number, enum: [1, null], default: null },
      callUpvotedAt: { type: Date, default: null },
    },
    // Soft-removal marker; the authoritative block lives in outreach_suppression.
    removed: {
      at: { type: Date, default: null },
      by: { type: String, default: null },
      suppressionId: { type: String, default: null },
    },
    createdBy: { type: String, default: null },
    source: { type: String, enum: ['workflow', 'admin'], default: 'admin' },
  },
  { timestamps: true, collection: 'outreach_companies' }
);

outreachCompanySchema.index({ domains: 1 }, { unique: true, partialFilterExpression: { domains: { $type: 'string' } } });
outreachCompanySchema.index({ aliases: 1 });
outreachCompanySchema.index(
  { companyNumber: 1 },
  { unique: true, partialFilterExpression: { companyNumber: { $type: 'string' } } }
);
outreachCompanySchema.index(
  { 'contact.mailbox': 1 },
  { unique: true, partialFilterExpression: { 'contact.mailbox': { $type: 'string' } } }
);
outreachCompanySchema.index({ 'crm.callUpvotedAt': -1, _id: 1 });

module.exports = mongoose.model('OutreachCompany', outreachCompanySchema);
