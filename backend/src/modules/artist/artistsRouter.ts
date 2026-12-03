import { Router } from 'express';
import ArtistsController from './artistsController';
import {
  adminAuthValidator,
  artistAuthValidator,
  requireApprovedArtist,
} from '../../middlewares/auth';
import { signupRateLimiter, authRateLimiter } from '../../middlewares/rateLimit';

const router = Router();

router.post('/signup', signupRateLimiter, ArtistsController.createArtist);
router.post('/login', authRateLimiter, ArtistsController.loginArtist);
router.get('/', ArtistsController.getArtists);
router.get('/all-ids', ArtistsController.getAllArtistIds);
router.get(
  '/total-artists',
  adminAuthValidator,
  ArtistsController.getTotalArtists
);
router.get('/me', requireApprovedArtist, ArtistsController.getCurrentArtist);
router.get('/:artistId', ArtistsController.getArtist);
router.put('/', requireApprovedArtist, ArtistsController.updateArtist);
router.post('/send-verification-code', authRateLimiter, ArtistsController.sendVerificationCode);
router.post('/verify-code', authRateLimiter, requireApprovedArtist, ArtistsController.verifyCode);
router.post(
  '/reset-password',
  authRateLimiter,
  requireApprovedArtist,
  ArtistsController.resetPassword
);
router.put(
  '/change-password',
  requireApprovedArtist,
  ArtistsController.changePassword
);

// Email and Phone verification routes
router.post('/verify-email', authRateLimiter, ArtistsController.verifyEmail);
router.post('/verify-phone', ArtistsController.verifyPhone);
router.post('/resend-email-code', signupRateLimiter, ArtistsController.resendEmailCode);
router.post('/resend-phone-code', ArtistsController.resendPhoneCode);
router.post('/submit-national-id', ArtistsController.submitNationalId);
router.post('/submit-live-face', ArtistsController.submitLiveFace);
router.post('/complete-profile', ArtistsController.completeOnboardingProfile);

const artistsRouter = router;
export default artistsRouter;
