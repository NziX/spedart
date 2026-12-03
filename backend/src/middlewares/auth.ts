import { Request, Response, NextFunction } from 'express';
import { verifyToken } from '../utils/jwt';
import TokenService from '../modules/token/tokenService';
import { requireApprovedArtist } from './requireApprovedArtist';
import Payment from '../modules/payment/paymentModel';
import Admin from '../modules/admin/adminModel';

const artistAuthValidator = requireApprovedArtist;

const trackAuthValidator = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  const streamToken = req.query.streamToken as string;
  const { artId } = req.params;

  if (!streamToken) {
    return res.status(401).json({ message: 'Unauthorized, No stream token' });
  }

  let decoded: any;
  try {
    decoded = verifyToken(streamToken);
    if (!decoded) {
      return res
        .status(401)
        .json({ message: 'Unauthorized, token verification failed' });
    }
  } catch (err) {
    console.error('Token verification error:', err);
    return res
      .status(401)
      .json({ message: 'Unauthorized, failed to verify token' });
  }

  const tokenPayload =
    decoded && typeof decoded === 'object' && decoded.payload !== undefined
      ? decoded.payload
      : decoded;

  let tokenArtId: string | undefined;
  let referenceId: string | undefined;
  let tokenVersion: number | undefined;

  if (typeof tokenPayload === 'object' && tokenPayload !== null) {
    tokenArtId = tokenPayload.artId ? tokenPayload.artId.toString() : undefined;
    referenceId = tokenPayload.referenceId ? tokenPayload.referenceId.toString() : undefined;
    tokenVersion = tokenPayload.v;
  } else if (typeof tokenPayload === 'string') {
    referenceId = tokenPayload;
  }

  // Require current token version (v2) so all pre-reset tokens are invalidated
  if (tokenVersion !== 2) {
    return res.status(401).json({
      success: false,
      message: 'Unauthorized. Please purchase this song to listen.',
    });
  }

  // 1. If token specifically embeds an artId, it must match the requested artId
  if (tokenArtId && artId && tokenArtId !== artId.toString()) {
    return res.status(403).json({
      success: false,
      message: 'Unauthorized. This stream token is only valid for the purchased song.',
    });
  }

  // 2. If referenceId is present, verify payment record in DB
  if (referenceId) {
    try {
      const payment = await Payment.findOne({ referenceId });
      if (!payment) {
        return res.status(401).json({
          success: false,
          message: 'Invalid payment reference',
        });
      }

      if (payment.status !== 'PAID') {
        return res.status(402).json({
          success: false,
          message: 'Payment has not been completed',
        });
      }

      if (payment.type === 'PURCHASE') {
        const paymentArtId = (payment.art?._id || payment.art)?.toString();
        if (paymentArtId && artId && paymentArtId !== artId.toString()) {
          return res.status(403).json({
            success: false,
            message: 'Unauthorized. This purchase is for a different song.',
          });
        }
      }
    } catch (dbErr) {
      console.error('Error verifying payment in trackAuthValidator:', dbErr);
    }
  } else if (!tokenArtId) {
    return res.status(401).json({
      success: false,
      message: 'Invalid stream token structure',
    });
  }

  const usedStreamToken = await TokenService.findToken(streamToken);

  if (usedStreamToken) {
    return res
      .status(400)
      .json({ success: false, message: 'Invalid stream token' });
  }

  next();
};

const adminAuthValidator = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ message: 'Unauthorized' });
  }

  const token = authHeader.split(' ')[1];

  try {
    const payload = verifyToken(token) as any;

    if (!payload || !payload._id) {
      return res.status(401).json({ message: 'Unauthorized' });
    }

    if (payload.role !== 'admin') {
      return res.status(403).json({ message: 'Forbidden' });
    }

    const admin = await Admin.findById(payload._id).select('-password');
    if (!admin || admin.role !== 'admin') {
      return res.status(401).json({ message: 'Unauthorized: admin account invalid' });
    }

    (req as any).admin = admin;
  } catch (error) {
    return res.status(401).json({ message: 'Unauthorized' });
  }

  next();
};

export { artistAuthValidator, requireApprovedArtist, adminAuthValidator, trackAuthValidator };
