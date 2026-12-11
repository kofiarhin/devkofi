const express = require('express');
const rateLimit = require('express-rate-limit');
const { loginAdmin, logoutAdmin, getAdminSession } = require('../controllers/adminAuthController');
const {
  cancelBooking,
  deleteBooking,
  deleteContactMessage,
  deleteNewsletterSubscriber,
  getBookingById,
  getBookings,
  getContactMessages,
  getContactMessageById,
  getNewsletterSubscribers,
  updateBooking,
  updateContactMessage,
  updateNewsletterSubscriber,
  exportNewsletterSubscribersJson,
  exportNewsletterSubscribersCsv,
} = require('../controllers/adminDashboardController');
const requireAdminAuth = require('../middleware/requireAdminAuth');
const { loginRateLimit } = require('../config/env');

const router = express.Router();

const loginLimiter = rateLimit({
  windowMs: loginRateLimit.windowMs,
  max: loginRateLimit.max,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, error: 'Too many login attempts, please try again later' },
});

router.post('/auth/login', loginLimiter, loginAdmin);
router.post('/auth/logout', logoutAdmin);
router.get('/auth/me', getAdminSession);

router.get('/bookings', requireAdminAuth, getBookings);
router.get('/bookings/:bookingId', requireAdminAuth, getBookingById);
router.patch('/bookings/:bookingId', requireAdminAuth, updateBooking);
router.patch('/bookings/:bookingId/cancel', requireAdminAuth, cancelBooking);
router.delete('/bookings/:bookingId', requireAdminAuth, deleteBooking);

router.get('/contact-messages', requireAdminAuth, getContactMessages);
router.get('/contact-messages/:messageId', requireAdminAuth, getContactMessageById);
router.patch('/contact-messages/:messageId', requireAdminAuth, updateContactMessage);
router.delete('/contact-messages/:messageId', requireAdminAuth, deleteContactMessage);

router.get('/newsletter-subscribers', requireAdminAuth, getNewsletterSubscribers);
router.patch('/newsletter-subscribers/:subscriberId', requireAdminAuth, updateNewsletterSubscriber);
router.delete('/newsletter-subscribers/:subscriberId', requireAdminAuth, deleteNewsletterSubscriber);
router.get('/newsletter/export/csv', requireAdminAuth, exportNewsletterSubscribersCsv);
router.get('/newsletter/export/json', requireAdminAuth, exportNewsletterSubscribersJson);

// Default off: the live sender must share suppression before CRM is enabled.
const outreachEnabled = process.env.OUTREACH_ADMIN_ENABLED === 'true';
router.get('/outreach/status', requireAdminAuth, (_req, res) => {
  res.set('Cache-Control', 'no-store').json({ enabled: outreachEnabled });
});

if (outreachEnabled) {
  const outreach = require('../controllers/adminOutreachController');
  router.get('/outreach/companies', requireAdminAuth, outreach.listCompanies);
  router.post('/outreach/companies', requireAdminAuth, outreach.postCompany);
  router.get('/outreach/companies/:companyId', requireAdminAuth, outreach.getCompany);
  router.patch('/outreach/companies/:companyId', requireAdminAuth, outreach.patchCompany);
  router.get('/outreach/companies/:companyId/conversation', requireAdminAuth, outreach.getConversation);
  router.put('/outreach/companies/:companyId/call-priority', requireAdminAuth, outreach.putCallPriority);
  router.post('/outreach/companies/:companyId/block', requireAdminAuth, outreach.postBlock);
  router.get('/outreach/export/csv', requireAdminAuth, outreach.exportCsv);
  router.get('/outreach/export/json', requireAdminAuth, outreach.exportJson);
}

module.exports = router;
