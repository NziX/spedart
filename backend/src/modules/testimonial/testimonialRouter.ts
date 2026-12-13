import { Router } from 'express';
import TestimonialController from './testimonialController';
import { createRateLimiter } from '../../middlewares/rateLimit';

const testimonialRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 5,
  keyPrefix: 'testimonial_submit',
  message: 'Too many submissions. Please wait a few minutes and try again.',
});

const router = Router();

router.get('/', TestimonialController.getTestimonials);
router.post('/', testimonialRateLimiter, TestimonialController.createTestimonial);

const testimonialRouter = router;
export default testimonialRouter;
