import mongoose from 'mongoose';

export interface ITestimonialDocument extends mongoose.Document {
  name: string;
  role: string;
  content: string;
  createdAt: Date;
}

const testimonialSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 80,
    },
    role: {
      type: String,
      default: 'Music Fan',
      trim: true,
      maxlength: 60,
    },
    content: {
      type: String,
      required: true,
      trim: true,
      maxlength: 500,
    },
  },
  {
    timestamps: true,
  }
);

const Testimonial = mongoose.model<ITestimonialDocument>(
  'Testimonial',
  testimonialSchema
);

export default Testimonial;
