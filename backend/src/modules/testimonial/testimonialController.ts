import { Request, Response } from 'express';
import { z } from 'zod';
import Testimonial from './testimonialModel';

const createTestimonialSchema = z.object({
  name: z
    .string({ required_error: 'Your name is required' })
    .trim()
    .min(2, 'Name must be at least 2 characters')
    .max(80, 'Name is too long'),
  role: z
    .string()
    .trim()
    .max(60, 'Role is too long')
    .optional()
    .default('Music Fan'),
  content: z
    .string({ required_error: 'Please write your experience' })
    .trim()
    .min(10, 'Experience must be at least 10 characters')
    .max(500, 'Experience must be under 500 characters'),
});

export default class TestimonialController {
  public static async getTestimonials(_req: Request, res: Response) {
    try {
      const testimonials = await Testimonial.find()
        .sort({ createdAt: -1 })
        .limit(12)
        .lean();

      return res.status(200).json({
        success: true,
        testimonials,
      });
    } catch (error) {
      console.error('Error fetching testimonials:', error);
      return res.status(500).json({
        success: false,
        message: 'Failed to load testimonials',
      });
    }
  }

  public static async createTestimonial(req: Request, res: Response) {
    try {
      // Honeypot check against spam bots
      if (
        typeof req.body?.website === 'string' &&
        req.body.website.trim().length > 0
      ) {
        return res.status(400).json({
          success: false,
          message: 'Submission blocked by spam protection.',
        });
      }

      const parsed = createTestimonialSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          success: false,
          message: parsed.error.errors[0].message,
        });
      }

      const testimonial = await Testimonial.create({
        name: parsed.data.name,
        role: parsed.data.role || 'Music Fan',
        content: parsed.data.content,
      });

      return res.status(201).json({
        success: true,
        message: 'Thank you for sharing your experience!',
        testimonial,
      });
    } catch (error) {
      console.error('Error creating testimonial:', error);
      return res.status(500).json({
        success: false,
        message: 'Failed to submit experience',
      });
    }
  }
}
