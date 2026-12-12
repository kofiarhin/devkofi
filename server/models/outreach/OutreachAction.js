const mongoose = require('mongoose');

// Ledger of outreach events. `_id` is the deterministic action key, so a
// reservation can only be won once. Message bodies are never stored here.
const outreachActionSchema = new mongoose.Schema(
  {
    _id: { type: String, required: true },
    receiptAliasOf: { type: String, default: undefined },
    companyId: { type: String, required: true, index: true },
    type: {
      type: String,
      enum: ['initial', 'follow_up', 'reply', 'bounce', 'opt_out'],
      required: true,
    },
    direction: { type: String, enum: ['outbound', 'inbound'], required: true },
    mailbox: { type: String, lowercase: true, trim: true, required: true },
    status: {
      type: String,
      enum: ['INTENT', 'SENDING', 'SENT', 'UNKNOWN', 'FAILED', 'RECORDED'],
      required: true,
    },
    bounceKind: { type: String, enum: ['hard', 'soft', 'policy', null], default: null },
    gmail: {
      messageId: { type: String, default: null },
      threadId: { type: String, default: null },
    },
    occurredAt: { type: Date, required: true },
    reviewedAt: { type: Date, default: null },
    runId: { type: String, default: null },
  },
  { timestamps: true, collection: 'outreach_actions' }
);

outreachActionSchema.index({ companyId: 1, occurredAt: 1 });

module.exports = mongoose.model('OutreachAction', outreachActionSchema);
