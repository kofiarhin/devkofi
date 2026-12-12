const mongoose = require('mongoose');

// Single suppression source of truth shared by the admin dashboard and the
// outreach workflow. Entries are append-only from the dashboard (no unblock).
const outreachSuppressionSchema = new mongoose.Schema(
  {
    _id: { type: String, required: true },
    scope: { type: String, enum: ['company', 'domain', 'mailbox'], required: true },
    reason: {
      type: String,
      enum: ['removed_by_admin', 'opt_out', 'hard_bounce', 'soft_bounce', 'policy_bounce', 'manual'],
      required: true,
    },
    companyId: { type: String, default: null, index: true },
    value: { type: String, lowercase: true, trim: true, required: true },
    // Minimal identity markers so re-adding or rediscovery under a known alias stays blocked.
    identity: {
      companyNumber: { type: String, default: null },
      domains: { type: [String], default: [] },
      aliases: { type: [String], default: [] },
      mailboxes: { type: [String], default: [] },
    },
    resolvedAt: { type: Date, default: null },
    createdBy: { type: String, required: true },
  },
  { timestamps: true, collection: 'outreach_suppression' }
);

outreachSuppressionSchema.index({ scope: 1, value: 1 });
outreachSuppressionSchema.index({ 'identity.domains': 1 });
outreachSuppressionSchema.index({ 'identity.aliases': 1 });
outreachSuppressionSchema.index({ 'identity.mailboxes': 1 });
outreachSuppressionSchema.index({ 'identity.companyNumber': 1 });

module.exports = mongoose.model('OutreachSuppression', outreachSuppressionSchema);
