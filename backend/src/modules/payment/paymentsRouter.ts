import { Router } from 'express';
import SupportsController from './paymentsController';
import {
  adminAuthValidator,
  artistAuthValidator,
} from '../../middlewares/auth';
import { paymentRateLimiter } from '../../middlewares/rateLimit';

const router = Router();
router.post('/', paymentRateLimiter, SupportsController.createPayment);
router.get('/', adminAuthValidator, SupportsController.getPayments);
router.get(
  '/total-interest',
  adminAuthValidator,
  SupportsController.getTotalInterest
);
router.get('/verify-payment/:referenceId', SupportsController.verifyPayment);
router.get(
  '/by-artist/:artistId',
  artistAuthValidator,
  SupportsController.getPaymentsByArtist
);
router.get(
  '/by-artist/:artistId/admin',
  adminAuthValidator,
  SupportsController.getPaymentsByArtist
);
router.get(
  '/income-analytics/by-artist/:artistId',
  artistAuthValidator,
  SupportsController.getTotalIncomeAnalyticsByArtist
);
router.get(
  '/current-month-revenue/by-artist/:artistId',
  artistAuthValidator,
  SupportsController.getCurrentMonthRevenueByArtist
);
router.get(
  '/total-payments',
  adminAuthValidator,
  SupportsController.getTotalPayments
);
router.get(
  '/total-payments/by-artist/:artistId',
  adminAuthValidator,
  SupportsController.getTotalPaymentsByArtist
);
router.get(
  '/account-balance',
  artistAuthValidator,
  SupportsController.getArtistBalance
);
router.post('/webhook', SupportsController.paymentWebhook);
router.post(
  '/withdraw',
  paymentRateLimiter,
  artistAuthValidator,
  SupportsController.withdrawPayments
);
router.post(
  '/admin-withdraw',
  paymentRateLimiter,
  adminAuthValidator,
  SupportsController.withdrawAdminIncome
);
router.post(
  '/admin-reset-payments',
  adminAuthValidator,
  SupportsController.resetAllPayments
);
router.delete(
  '/admin-cleanup-unreal',
  adminAuthValidator,
  SupportsController.cleanupUnrealSupporters
);
router.get(
  '/verify-withdrawal/:referenceId',
  artistAuthValidator,
  SupportsController.verifyWithdrawal
);
router.get(
  '/verify-withdrawal/:referenceId/admin',
  adminAuthValidator,
  SupportsController.verifyWithdrawal
);
router.delete(
  '/:id',
  adminAuthValidator,
  SupportsController.deletePayment
);

const supportsRouter = router;
export default supportsRouter;
