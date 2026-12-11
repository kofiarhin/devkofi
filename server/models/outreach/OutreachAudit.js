const mongoose = require('mongoose');

// Actor/time evidence for admin edits, call-priority changes and blocks.
// Records changed field names only, never values such as notes or mail content.
const outreachAuditSchema = new mongoose.Schema(
  {
    companyId: { type: String, required: true, index: true },
    actor: { type: String, required: true },
    action: {
      type: String,
      enum: ['create', 'edit', 'call_upvote', 'call_remove', 'block'],
      required: true,
    },
    fields: { type: [String], default: [] },
    at: { type: Date, default: Date.now },
  },
  { collection: 'outreach_audit', versionKey: false }
);

module.exports = mongoose.model('OutreachAudit', outreachAuditSchema);
