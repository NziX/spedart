import mongoose from 'mongoose';

export interface IPendingArtistDocument extends mongoose.Document {
  firstName: string;
  lastName: string;
  stageName: string;
  phoneNumber: string;
  email: string;
  password: string;
  emailVerification: {
    code: number;
    expiresAt: Date;
  };
  createdAt: Date;
}

const pendingArtistSchema = new mongoose.Schema(
  {
    firstName: {
      type: String,
      required: true,
    },
    lastName: {
      type: String,
      required: true,
    },
    stageName: {
      type: String,
      required: true,
    },
    phoneNumber: {
      type: String,
      required: true,
    },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    password: {
      type: String,
      required: true,
    },
    emailVerification: {
      code: {
        type: Number,
        required: true,
      },
      expiresAt: {
        type: Date,
        required: true,
      },
    },
    // Auto-delete unverified pending registrations after 24 hours
    createdAt: {
      type: Date,
      default: Date.now,
      expires: 86400,
    },
  },
  {
    timestamps: false,
  }
);

const PendingArtist = mongoose.model<IPendingArtistDocument>(
  'PendingArtist',
  pendingArtistSchema
);

export default PendingArtist;
