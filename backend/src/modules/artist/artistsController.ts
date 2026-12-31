import { Request, Response } from 'express';
import { generateVerificationCode } from '../../utils';
import { comparePassword, hashPassword } from '../../utils/bcrypt';
import { sendEmail } from '../../utils/nodemailer';
import { sendSMS } from '../../utils/sms';
import { validateEmailExistence } from '../../utils/emailValidator';
import Artist from './artistModel';
import PendingArtist from './pendingArtistModel';
import { validateArtist, validateStrongPassword } from './artistValidator';
import Art from '../art/artModel';
import { generateToken, verifyToken } from '../../utils/jwt';
import { getCurrentUser } from '../../utils/currentUser';
import { AiVerificationService } from '../../services/aiVerificationService';

export default class ArtistsController {
  public static async createArtist(req: Request, res: Response) {
    try {
      // Honeypot bot-trap check: real users leave this hidden field empty
      const honeypotValue =
        typeof req.body?.website === 'string'
          ? req.body.website.trim()
          : typeof req.body?.honeypot === 'string'
            ? req.body.honeypot.trim()
            : '';

      if (honeypotValue.length > 0) {
        return res.status(400).json({
          success: false,
          message: 'Registration blocked by spam protection.',
        });
      }

      const artist = validateArtist(req.body);
      const normalizedEmail = artist.email.trim().toLowerCase();

      const [existingEmail, existingPhoneNumber, domainCheck] = await Promise.all([
        Artist.findOne({ email: normalizedEmail }).select('_id').lean(),
        Artist.findOne({ phoneNumber: artist.phoneNumber }).select('_id').lean(),
        validateEmailExistence(normalizedEmail),
      ]);

      if (existingEmail) {
        return res.status(400).json({
          success: false,
          message: 'Email already exists',
        });
      }
      if (existingPhoneNumber) {
        return res.status(400).json({
          success: false,
          message: 'Phone number already exists',
        });
      }

      if (!domainCheck.valid) {
        return res.status(400).json({
          success: false,
          message:
            domainCheck.message ||
            'The email address provided does not exist. Please enter a valid email.',
        });
      }

      const emailCode = generateVerificationCode();
      const expiresAt = new Date(Date.now() + 15 * 60 * 1000); // 15 mins

      // Dispatch verification email and hash password in parallel
      const [emailResult, hashedPassword] = await Promise.all([
        sendEmail({
          to: normalizedEmail,
          subject: 'Verify Your Email Address - SpedArt',
          body: `
            <p>Welcome to <strong>SpedArt</strong>, ${artist.stageName || artist.firstName}!</p>
            <p>Thank you for signing up as an artist. Please enter the verification code below to verify your email address:</p>
            <div style="text-align: center; margin: 24px 0;">
              <span style="display: inline-block; padding: 12px 28px; font-size: 32px; font-weight: bold; letter-spacing: 6px; color: #4F46E5; background-color: #EEF2FF; border-radius: 8px; border: 1px dashed #6366F1;">
                ${emailCode}
              </span>
            </div>
            <p style="color: #6B7280; font-size: 14px;">This code will expire in 15 minutes. Please do not share this code with anyone.</p>
          `,
        }),
        hashPassword(artist.password),
      ]);

      if (!emailResult.sent) {
        console.error('[createArtist] Email send failed:', emailResult.error);
        return res.status(400).json({
          success: false,
          message:
            'We could not send a verification email to that address. Please check your email and try again.',
        });
      }

      // Hold signup in PendingArtist until email verification succeeds (never pollute Artist table)
      await PendingArtist.findOneAndUpdate(
        { email: normalizedEmail },
        {
          firstName: artist.firstName,
          lastName: artist.lastName,
          stageName: artist.stageName,
          phoneNumber: artist.phoneNumber,
          email: normalizedEmail,
          password: hashedPassword,
          emailVerification: {
            code: emailCode,
            expiresAt,
          },
          createdAt: new Date(),
        },
        { upsert: true, new: true }
      );

      return res.status(201).json({
        success: true,
        message: 'Verification code sent to your email. Please check your inbox.',
        artist: {
          firstName: artist.firstName,
          lastName: artist.lastName,
          email: normalizedEmail,
          phoneNumber: artist.phoneNumber,
          isEmailVerified: false,
          isPhoneVerified: true,
        },
      });
    } catch (error: any) {
      console.log(error);
      res.status(500).json({
        success: false,
        message: error?.message || 'Internal server error',
      });
    }
  }

  public static async verifyEmail(req: Request, res: Response) {
    try {
      const { email, code } = req.body;
      if (!email || !code) {
        return res.status(400).json({
          success: false,
          message: 'Email and verification code are required',
        });
      }

      const normalizedEmail = String(email).trim().toLowerCase();

      // 1. Check PendingArtist first (new flow: account is only created after email verification)
      const pending = await PendingArtist.findOne({ email: normalizedEmail });
      if (pending) {
        if (
          !pending.emailVerification ||
          pending.emailVerification.code?.toString() !== code.toString().trim()
        ) {
          return res.status(400).json({
            success: false,
            message: 'Invalid email verification code',
          });
        }

        if (
          pending.emailVerification.expiresAt &&
          pending.emailVerification.expiresAt < new Date()
        ) {
          return res.status(400).json({
            success: false,
            message:
              'Email verification code has expired. Please request a new one.',
          });
        }

        const existingArtist = await Artist.findOne({
          $or: [{ email: normalizedEmail }, { phoneNumber: pending.phoneNumber }],
        });
        if (existingArtist) {
          await PendingArtist.deleteOne({ _id: pending._id });
          return res.status(400).json({
            success: false,
            message: 'An account with this email or phone number already exists.',
          });
        }

        const createdArtist = await Artist.create({
          firstName: pending.firstName,
          lastName: pending.lastName,
          stageName: pending.stageName,
          phoneNumber: pending.phoneNumber,
          email: pending.email,
          password: pending.password,
          status: 'pending',
          isEmailVerified: true,
          isPhoneVerified: true,
        });

        await PendingArtist.deleteOne({ _id: pending._id });

        return res.status(200).json({
          success: true,
          message: 'Email verified successfully!',
          isEmailVerified: true,
          isPhoneVerified: true,
          artist: {
            _id: createdArtist._id,
            firstName: createdArtist.firstName,
            lastName: createdArtist.lastName,
            email: createdArtist.email,
            phoneNumber: createdArtist.phoneNumber,
            isEmailVerified: true,
            isPhoneVerified: true,
          },
        });
      }

      // 2. Fallback for legacy unverified Artist records already in DB
      const artist = await Artist.findOne({ email: normalizedEmail });
      if (!artist) {
        return res.status(404).json({
          success: false,
          message: 'Registration not found or expired. Please sign up again.',
        });
      }

      if (artist.isEmailVerified) {
        return res.status(200).json({
          success: true,
          message: 'Email is already verified',
          isEmailVerified: true,
          isPhoneVerified: artist.isPhoneVerified,
        });
      }

      if (
        !artist.emailVerification ||
        artist.emailVerification.code?.toString() !== code.toString().trim()
      ) {
        return res.status(400).json({
          success: false,
          message: 'Invalid email verification code',
        });
      }

      if (
        artist.emailVerification.expiresAt &&
        artist.emailVerification.expiresAt < new Date()
      ) {
        return res.status(400).json({
          success: false,
          message: 'Email verification code has expired. Please request a new one.',
        });
      }

      artist.isEmailVerified = true;
      artist.emailVerification = undefined;
      await artist.save();

      return res.status(200).json({
        success: true,
        message: 'Email verified successfully!',
        isEmailVerified: true,
        isPhoneVerified: artist.isPhoneVerified,
      });
    } catch (error: any) {
      console.log(error);
      return res.status(500).json({
        success: false,
        message: error?.message || 'Internal server error',
      });
    }
  }

  public static async verifyPhone(req: Request, res: Response) {
    try {
      const { email, phoneNumber, code } = req.body;
      if ((!email && !phoneNumber) || !code) {
        return res.status(400).json({
          success: false,
          message: 'Phone number and verification code are required',
        });
      }

      const query = email ? { email } : { phoneNumber };
      const artist = await Artist.findOne(query);
      if (!artist) {
        return res.status(404).json({
          success: false,
          message: 'Artist not found',
        });
      }

      if (artist.isPhoneVerified) {
        return res.status(200).json({
          success: true,
          message: 'Phone number is already verified',
          isEmailVerified: artist.isEmailVerified,
          isPhoneVerified: true,
        });
      }

      if (
        !artist.phoneVerification ||
        artist.phoneVerification.code?.toString() !== code.toString().trim()
      ) {
        return res.status(400).json({
          success: false,
          message: 'Invalid phone verification code',
        });
      }

      if (
        artist.phoneVerification.expiresAt &&
        artist.phoneVerification.expiresAt < new Date()
      ) {
        return res.status(400).json({
          success: false,
          message: 'Phone verification code has expired. Please request a new one.',
        });
      }

      artist.isPhoneVerified = true;
      artist.phoneVerification = undefined;
      await artist.save();

      return res.status(200).json({
        success: true,
        message: 'Phone number verified successfully!',
        isEmailVerified: artist.isEmailVerified,
        isPhoneVerified: true,
      });
    } catch (error: any) {
      console.log(error);
      return res.status(500).json({
        success: false,
        message: error?.message || 'Internal server error',
      });
    }
  }

  public static async resendEmailCode(req: Request, res: Response) {
    try {
      const { email } = req.body;
      if (!email) {
        return res.status(400).json({
          success: false,
          message: 'Email is required',
        });
      }

      const normalizedEmail = String(email).trim().toLowerCase();
      const pending = await PendingArtist.findOne({ email: normalizedEmail });

      if (pending) {
        const code = generateVerificationCode();
        pending.emailVerification = {
          code,
          expiresAt: new Date(Date.now() + 15 * 60 * 1000),
        };
        await pending.save();

        const emailResult = await sendEmail({
          to: pending.email,
          subject: 'Your New Verification Code - SpedArt',
          body: `
            <p>Hello ${pending.stageName || pending.firstName},</p>
            <p>Here is your new verification code for your <strong>SpedArt</strong> account:</p>
            <div style="text-align: center; margin: 24px 0;">
              <span style="display: inline-block; padding: 12px 28px; font-size: 32px; font-weight: bold; letter-spacing: 6px; color: #4F46E5; background-color: #EEF2FF; border-radius: 8px; border: 1px dashed #6366F1;">
                ${code}
              </span>
            </div>
            <p style="color: #6B7280; font-size: 14px;">This code will expire in 15 minutes.</p>
          `,
        });

        if (!emailResult.sent) {
          return res.status(400).json({
            success: false,
            message:
              emailResult.error ||
              'Could not deliver verification email to this address. Please verify that your email exists and is active.',
          });
        }

        return res.status(200).json({
          success: true,
          message: 'Verification code resent to your email.',
        });
      }

      const artist = await Artist.findOne({ email: normalizedEmail });
      if (!artist) {
        return res.status(404).json({
          success: false,
          message: 'Registration not found or expired. Please sign up again.',
        });
      }

      if (artist.isEmailVerified) {
        return res.status(400).json({
          success: false,
          message: 'Email is already verified',
        });
      }

      const code = generateVerificationCode();
      artist.emailVerification = {
        code,
        expiresAt: new Date(Date.now() + 15 * 60 * 1000),
      };
      await artist.save();

      const emailResult = await sendEmail({
        to: artist.email,
        subject: 'Your New Verification Code - SpedArt',
        body: `
          <p>Hello ${artist.stageName || artist.firstName},</p>
          <p>Here is your new verification code for your <strong>SpedArt</strong> account:</p>
          <div style="text-align: center; margin: 24px 0;">
            <span style="display: inline-block; padding: 12px 28px; font-size: 32px; font-weight: bold; letter-spacing: 6px; color: #4F46E5; background-color: #EEF2FF; border-radius: 8px; border: 1px dashed #6366F1;">
              ${code}
            </span>
          </div>
          <p style="color: #6B7280; font-size: 14px;">This code will expire in 15 minutes.</p>
        `,
      });

      if (!emailResult.sent) {
        return res.status(400).json({
          success: false,
          message:
            emailResult.error ||
            'Could not deliver verification email to this address. Please verify that your email exists and is active.',
        });
      }

      return res.status(200).json({
        success: true,
        message: 'A new verification code has been sent to your email.',
      });
    } catch (error: any) {
      console.log(error);
      return res.status(500).json({
        success: false,
        message: error?.message || 'Internal server error',
      });
    }
  }

  public static async resendPhoneCode(req: Request, res: Response) {
    try {
      const { email, phoneNumber } = req.body;
      if (!email && !phoneNumber) {
        return res.status(400).json({
          success: false,
          message: 'Email or phone number is required',
        });
      }

      const query = email ? { email } : { phoneNumber };
      const artist = await Artist.findOne(query);
      if (!artist) {
        return res.status(404).json({
          success: false,
          message: 'Artist not found',
        });
      }

      if (artist.isPhoneVerified) {
        return res.status(400).json({
          success: false,
          message: 'Phone number is already verified',
        });
      }

      const code = generateVerificationCode();
      artist.phoneVerification = {
        code,
        expiresAt: new Date(Date.now() + 15 * 60 * 1000),
      };
      await artist.save();

      await sendSMS({
        to: artist.phoneNumber,
        body: `Your Supported phone verification code is: ${code}. Valid for 15 minutes.`,
      });

      return res.status(200).json({
        success: true,
        message: 'A new verification code has been sent to your phone number.',
      });
    } catch (error: any) {
      console.log(error);
      return res.status(500).json({
        success: false,
        message: error?.message || 'Internal server error',
      });
    }
  }

  public static async submitNationalId(req: Request, res: Response) {
    try {
      const { email, idNumber, frontImage, backImage } = req.body;

      if (!email) {
        return res.status(400).json({
          success: false,
          message: 'Email address is required.',
        });
      }

      if (!idNumber || !idNumber.trim()) {
        return res.status(400).json({
          success: false,
          message: 'National ID or Passport number is required.',
        });
      }

      if (!frontImage || !backImage) {
        return res.status(400).json({
          success: false,
          message: 'Both Front and Back photos of your National ID are required.',
        });
      }

      const artist = await Artist.findOne({
        email: { $regex: new RegExp(`^${email.trim()}$`, 'i') },
      });
      if (!artist) {
        return res.status(404).json({
          success: false,
          message: 'Artist not found.',
        });
      }

      // 1. Run automated ID legality & authenticity validation
      const docCheck = await AiVerificationService.verifyIdDocument({
        frontImageUrl: frontImage.trim(),
        backImageUrl: backImage.trim(),
        idNumber: idNumber.trim(),
        artistName: `${artist.firstName} ${artist.lastName}`,
      });

      if (!docCheck.passed) {
        return res.status(400).json({
          success: false,
          message:
            docCheck.reason ||
            'The uploaded document does not appear to be an authentic government-issued ID card or passport. Please upload a clear photo of your official National ID.',
        });
      }

      artist.nationalId = {
        idNumber: idNumber.trim(),
        frontImage: frontImage.trim(),
        backImage: backImage.trim(),
        submittedAt: new Date(),
        isVerified: false,
        autoVerification: {
          status: 'pending',
          isLegalId: docCheck.isLegalId,
          idDocumentType: docCheck.documentType,
          extractedIdNumber: docCheck.extractedIdNumber,
          idNumberMatches: docCheck.idNumberMatches,
          documentLegalityScore: docCheck.legalityScore,
          documentLegalityReason: docCheck.reason,
          isSamePerson: false,
          faceMatchConfidence: 0,
          faceMatchReason: 'Pending live facecam verification capture.',
          isLivePhoto: false,
          verifiedAt: new Date(),
          engine: docCheck.engine,
          rejectionReason: null,
        },
      };

      await artist.save();

      return res.status(200).json({
        success: true,
        message: 'National ID documents validated and saved. Next, confirm your identity with live facecam.',
        nationalId: artist.nationalId,
      });
    } catch (error: any) {
      console.log(error);
      return res.status(500).json({
        success: false,
        message: error?.message || 'Internal server error while submitting National ID.',
      });
    }
  }

  public static async submitLiveFace(req: Request, res: Response) {
    try {
      const { email, liveFacePhoto } = req.body;

      if (!email) {
        return res.status(400).json({
          success: false,
          message: 'Email address is required.',
        });
      }

      if (!liveFacePhoto) {
        return res.status(400).json({
          success: false,
          message: 'Live face verification capture is required.',
        });
      }

      const artist = await Artist.findOne({
        email: { $regex: new RegExp(`^${email.trim()}$`, 'i') },
      });

      if (!artist) {
        return res.status(404).json({
          success: false,
          message: 'Artist not found.',
        });
      }

      if (!artist.nationalId || !artist.nationalId.frontImage) {
        return res.status(400).json({
          success: false,
          message: 'National ID scan is missing. Please scan or upload your National ID first.',
        });
      }

      // 2. Run automated biometric face matching and ID legality verification
      const fullVerification = await AiVerificationService.verifyNationalIdAndFace({
        frontImageUrl: artist.nationalId.frontImage,
        backImageUrl: artist.nationalId.backImage,
        liveFaceImageUrl: liveFacePhoto.trim(),
        idNumber: artist.nationalId.idNumber || '',
        artistName: `${artist.firstName} ${artist.lastName}`,
      });

      artist.nationalId.liveFacePhoto = liveFacePhoto.trim();
      artist.nationalId.faceVerifiedAt = new Date();
      artist.nationalId.autoVerification = fullVerification;

      if (fullVerification.status === 'passed') {
        artist.nationalId.isVerified = true;
      }

      await artist.save();

      if (fullVerification.status === 'rejected') {
        return res.status(400).json({
          success: false,
          verificationStatus: 'rejected',
          message:
            fullVerification.rejectionReason ||
            'Biometric verification failed: The person in the live camera does not match the portrait on your National ID.',
          autoVerification: fullVerification,
          nationalId: artist.nationalId,
        });
      }

      return res.status(200).json({
        success: true,
        verificationStatus: fullVerification.status,
        message:
          fullVerification.status === 'passed'
            ? `Identity verified successfully! Biometric match confirmed (${fullVerification.faceMatchConfidence}% confidence).`
            : 'Live face capture recorded. Your application has been submitted for admin review.',
        autoVerification: fullVerification,
        nationalId: artist.nationalId,
      });
    } catch (error: any) {
      console.log(error);
      return res.status(500).json({
        success: false,
        message: error?.message || 'Internal server error while saving live face capture.',
      });
    }
  }

  public static async completeOnboardingProfile(req: Request, res: Response) {
    try {
      const { email, bio, profilePicture } = req.body;

      if (!email) {
        return res.status(400).json({
          success: false,
          message: 'Email address is required.',
        });
      }

      const artist = await Artist.findOne({
        email: { $regex: new RegExp(`^${email.trim()}$`, 'i') },
      });

      if (!artist) {
        return res.status(404).json({
          success: false,
          message: 'Artist not found.',
        });
      }

      if (bio !== undefined) artist.bio = bio;
      if (profilePicture !== undefined) artist.profilePicture = profilePicture;

      await artist.save();

      return res.status(200).json({
        success: true,
        message: 'Onboarding profile details saved successfully.',
        artist: {
          _id: artist._id,
          firstName: artist.firstName,
          lastName: artist.lastName,
          stageName: artist.stageName,
          email: artist.email,
          phoneNumber: artist.phoneNumber,
          bio: artist.bio,
          profilePicture: artist.profilePicture,
          status: artist.status,
          nationalId: artist.nationalId,
          isEmailVerified: artist.isEmailVerified,
        },
      });
    } catch (error: any) {
      console.log(error);
      return res.status(500).json({
        success: false,
        message: error?.message || 'Internal server error while saving profile.',
      });
    }
  }

  public static async loginArtist(req: Request, res: Response) {
    try {
      const { email, password } = req.body;
      const normalizedEmail =
        typeof email === 'string' ? email.trim().toLowerCase() : '';
      const artist = await Artist.findOne({ email: normalizedEmail });
      if (!artist) {
        return res.status(400).json({
          success: false,
          message: 'Invalid email or password',
        });
      }

      const isMatch = await comparePassword(password, artist.password);
      if (!isMatch) {
        return res.status(400).json({
          success: false,
          message: 'Invalid email or password',
        });
      }

      if (artist.isBlocked) {
        return res.status(403).json({
          success: false,
          message: 'Your account has been blocked',
        });
      }

      // Check if email is verified (phone verification not required)
      if (artist.isEmailVerified === false) {
        return res.status(403).json({
          success: false,
          requiresVerification: true,
          email: artist.email,
          phoneNumber: artist.phoneNumber,
          isEmailVerified: artist.isEmailVerified ?? false,
          message:
            'Please verify your email address to complete your account setup.',
        });
      }

      // Check approval status
      if (artist.status === 'pending') {
        return res.status(403).json({
          success: false,
          status: 'pending',
          message: 'Your account is awaiting approval.',
        });
      }

      if (artist.status === 'rejected') {
        return res.status(403).json({
          success: false,
          status: 'rejected',
          message: artist.rejectionReason
            ? `Your account was rejected: ${artist.rejectionReason}`
            : 'Your account has been rejected.',
          rejectionReason: artist.rejectionReason,
        });
      }

      const payload = {
        id: artist._id,
        email: artist.email,
      };

      const token = generateToken(payload);

      const safeArtist = artist.toObject ? artist.toObject() : { ...artist };
      delete (safeArtist as any).password;
      if (safeArtist.nationalId) {
        safeArtist.nationalId = {
          idNumber: safeArtist.nationalId.idNumber,
          frontImage: safeArtist.nationalId.frontImage ? 'uploaded' : undefined,
          backImage: safeArtist.nationalId.backImage ? 'uploaded' : undefined,
          liveFacePhoto: safeArtist.nationalId.liveFacePhoto ? 'uploaded' : undefined,
          isVerified: safeArtist.nationalId.isVerified,
          submittedAt: safeArtist.nationalId.submittedAt,
          faceVerifiedAt: safeArtist.nationalId.faceVerifiedAt,
          autoVerification: safeArtist.nationalId.autoVerification,
        };
      }
      delete (safeArtist as any).verificationCode;
      delete (safeArtist as any).emailVerification;
      delete (safeArtist as any).phoneVerification;

      res.status(200).json({
        success: true,
        message: 'Login successfull',
        artist: safeArtist,
        token,
      });
    } catch (error) {
      console.log(error);
      res.status(500).json({
        message: 'Internal server error',
      });
    }
  }

  public static async getAllArtistIds(req: Request, res: Response) {
    try {
      const artists = await Artist.find({
        $or: [{ status: 'approved' }, { status: { $exists: false } }],
        isBlocked: false,
      });
      res.status(200).json({
        success: true,
        artists: artists.map((artist) => artist._id),
      });
    } catch (error) {
      console.log(error);
      res.status(500).json({
        success: false,
        message: 'Failed to get artist ids',
      });
    }
  }

  public static async getArtists(req: Request, res: Response) {
    try {
      const artists = await Artist.find({
        $or: [{ status: 'approved' }, { status: { $exists: false } }],
        isBlocked: false,
      })
        .select(
          '-password -nationalId -verificationCode -emailVerification -phoneVerification -paymentInfo'
        )
        .lean();

      const artistsWithArtCount = await Promise.all(
        artists.map(async (artist) => {
          const artCount = await Art.countDocuments({
            artist: artist._id,
          });
          return { ...artist, artCount };
        })
      );

      res.status(200).json({
        success: true,
        artists: artistsWithArtCount,
      });
    } catch (error) {
      console.log(error);
      res.status(500).json({
        message: 'Internal server error',
      });
    }
  }

  public static async getArtist(req: Request, res: Response) {
    try {
      const { artistId } = req.params;
      const artist = await Artist.findById(artistId).select(
        '-password -nationalId -verificationCode -emailVerification -phoneVerification -paymentInfo'
      );
      const arts = await Art.find({ artist: artistId });

      if (!artist) {
        return res.status(404).json({
          success: false,
          message: 'Artist not found',
        });
      }
      res.status(200).json({
        success: true,
        artist,
        arts,
      });
    } catch (error) {
      console.log(error);
      res.status(500).json({
        message: 'Internal server error',
      });
    }
  }

  public static async updateArtist(req: Request, res: Response) {
    try {
      const loggedInUser = await getCurrentUser(req);

      const artist = validateArtist(req.body);
      const safeUpdates: Record<string, any> = {
        firstName: artist.firstName,
        lastName: artist.lastName,
        stageName: artist.stageName,
      };
      if (artist.bio !== undefined) safeUpdates.bio = artist.bio;
      if (artist.profilePicture !== undefined)
        safeUpdates.profilePicture = artist.profilePicture;
      if (artist.socials !== undefined) safeUpdates.socials = artist.socials;
      if (artist.paymentInfo !== undefined)
        safeUpdates.paymentInfo = artist.paymentInfo;

      const updatedArtist = await Artist.findByIdAndUpdate(
        loggedInUser?._id,
        safeUpdates,
        { new: true }
      ).select('-password -verificationCode -emailVerification -phoneVerification');
      if (!updatedArtist) {
        return res.status(404).json({
          success: false,
          message: 'Artist not found',
        });
      }
      res.status(200).json({
        success: true,
        artist: updatedArtist,
      });
    } catch (error) {
      console.log(error);
      res.status(500).json({
        message: 'Internal server error',
      });
    }
  }

  public static async sendVerificationCode(req: Request, res: Response) {
    try {
      const normalizedEmail =
        typeof req.body?.email === 'string'
          ? req.body.email.trim().toLowerCase()
          : '';
      if (!normalizedEmail) {
        return res.status(400).json({
          success: false,
          message: 'Email is required',
        });
      }
      const artist = await Artist.findOne({ email: normalizedEmail });
      if (!artist) {
        return res.status(404).json({
          success: false,
          message: 'That email is not registered',
        });
      }
      const code = generateVerificationCode();
      artist.verificationCode = {
        code,
        expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      };
      await artist.save();
      const response = await sendEmail({
        to: normalizedEmail,
        subject: 'Reset Your Password - SpedArt',
        body: `
          <p>Hello,</p>
          <p>We received a request to reset your password for your <strong>SpedArt</strong> account.</p>
          <div style="text-align: center; margin: 24px 0;">
            <span style="display: inline-block; padding: 12px 28px; font-size: 32px; font-weight: bold; letter-spacing: 6px; color: #4F46E5; background-color: #EEF2FF; border-radius: 8px; border: 1px dashed #6366F1;">
              ${code}
            </span>
          </div>
          <p style="color: #6B7280; font-size: 14px;">This code will expire in 60 minutes. If you did not request a password reset, you can safely ignore this email.</p>
        `,
      });
      if (!response.sent) {
        return res.status(500).json({
          success: false,
          message: 'Failed to send verification code',
        });
      }
      res.status(200).json({
        success: true,
        message: 'Verification code sent',
        artist: {
          _id: artist._id,
          email: artist.email,
          stageName: artist.stageName,
          firstName: artist.firstName,
        },
      });
    } catch (error) {
      console.log(error);
      res.status(500).json({
        message: 'Internal server error',
      });
    }
  }

  public static async verifyCode(req: Request, res: Response) {
    try {
      const { email, code } = req.body;
      if (!code) {
        return res.status(400).json({
          success: false,
          message: 'Verification code is required',
        });
      }

      let artist: any = null;
      if (typeof email === 'string' && email.trim().length > 0) {
        artist = await Artist.findOne({ email: email.trim().toLowerCase() });
      } else {
        const loggedInUser = await getCurrentUser(req);
        if (loggedInUser?._id) {
          artist = await Artist.findById(loggedInUser._id);
        }
      }

      if (!artist) {
        return res.status(404).json({
          success: false,
          message: 'Artist not found',
        });
      }
      if (
        !artist.verificationCode?.code ||
        artist.verificationCode.code.toString() !== code.toString().trim()
      ) {
        return res.status(400).json({
          success: false,
          message: 'Invalid code',
        });
      }
      if (
        artist.verificationCode.expiresAt &&
        artist.verificationCode.expiresAt < new Date()
      ) {
        return res.status(400).json({
          success: false,
          message: 'Code expired. Please request a new reset code.',
        });
      }
      artist.verificationCode = undefined;
      await artist.save();

      const resetToken = generateToken(
        {
          _id: artist._id,
          email: artist.email,
          purpose: 'password_reset',
        },
        '15m'
      );

      res.status(200).json({
        success: true,
        message: 'Code verified',
        resetToken,
        artist: {
          _id: artist._id,
          email: artist.email,
          stageName: artist.stageName,
        },
      });
    } catch (error) {
      console.log(error);
      res.status(500).json({
        message: 'Internal server error',
      });
    }
  }

  public static async resetPassword(req: Request, res: Response) {
    try {
      const { password, resetToken } = req.body;
      try {
        validateStrongPassword(password);
      } catch (validationErr: any) {
        return res.status(400).json({
          success: false,
          message: validationErr.message,
        });
      }

      let artistId: string | undefined;
      if (typeof resetToken === 'string' && resetToken.trim().length > 0) {
        try {
          const decoded = verifyToken(resetToken.trim()) as any;
          if (!decoded || decoded.purpose !== 'password_reset' || !decoded._id) {
            return res.status(401).json({
              success: false,
              message: 'Invalid or expired reset session. Please verify your code again.',
            });
          }
          artistId = decoded._id;
        } catch {
          return res.status(401).json({
            success: false,
            message: 'Reset session expired. Please request a new verification code.',
          });
        }
      } else {
        const loggedInUser = await getCurrentUser(req);
        artistId = loggedInUser?._id?.toString();
      }

      if (!artistId) {
        return res.status(401).json({
          success: false,
          message: 'Unauthorized reset request. Please verify your code first.',
        });
      }

      const artist = await Artist.findById(artistId);
      if (!artist) {
        return res.status(404).json({
          success: false,
          message: 'Artist not found',
        });
      }
      artist.password = password;
      await artist.save();
      res.status(200).json({
        success: true,
        message: 'Password reset successfull',
      });
    } catch (error) {
      console.log(error);
      res.status(500).json({
        message: 'Internal server error',
      });
    }
  }

  public static async getCurrentArtist(req: Request, res: Response) {
    try {
      const currentArtist = await getCurrentUser(req);
      const artist = await Artist.findById(currentArtist?._id).select(
        '-password -verificationCode -emailVerification -phoneVerification'
      );
      if (!artist) {
        return res.status(404).json({
          success: false,
          message: 'Artist not found',
        });
      }
      res.status(200).json({
        success: true,
        artist,
      });
    } catch (error) {}
  }

  public static async changePassword(req: Request, res: Response) {
    try {
      const loggedInUser = await getCurrentUser(req);
      const { oldPassword, newPassword } = req.body;
      try {
        validateStrongPassword(newPassword);
      } catch (validationErr: any) {
        return res.status(400).json({
          success: false,
          message: validationErr.message,
        });
      }
      const artist = await Artist.findById(loggedInUser?._id);
      if (!artist) {
        return res.status(404).json({
          success: false,
          message: 'Artist not found',
        });
      }
      const isMatch = await comparePassword(oldPassword, artist.password);
      if (!isMatch) {
        return res.status(400).json({
          success: false,
          message: 'Invalid Current password',
        });
      }
      artist.password = newPassword;
      await artist.save();
      res.status(200).json({
        success: true,
        message: 'Password changed',
      });
    } catch (error) {
      console.log(error);
      res.status(500).json({
        message: 'Internal server error',
      });
    }
  }

  public static async getTotalArtists(req: Request, res: Response) {
    try {
      const artists = await Artist.count();
      res.status(200).json({
        success: true,
        totalArtists: artists,
      });
    } catch (error) {
      console.log(error);
      res.status(500).json({
        success: false,
        message: 'Failed to get total artists',
      });
    }
  }
}
