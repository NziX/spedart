import { Request, Response } from "express";
import { v4 as uuidv4 } from "uuid";
import { axios } from "../../utils/axios.config";
import { generateTrackToken } from "../../utils/jwt";
import Art from "../art/artModel";
import Artist from "../artist/artistModel";
import Payment from "./paymentModel";
import {
  adminWithdrawSchema,
  validatePayment,
  withdrawPaymentSchema,
} from "./paymentValidator";
import {
  IPaymentResponse,
  IWebHookResponse,
  TDepositRequest,
  TPayoutRequest,
} from "./types";
import calculateCharge from "../../utils/calculateCharge";
import { getCurrentAdmin, getCurrentUser } from "../../utils/currentUser";

const PENDING_PAYOUT_TTL_MS = 15 * 60 * 1000;

function createHttpError(message: string, statusCode = 400): Error & { statusCode: number } {
  const err = new Error(message) as Error & { statusCode: number };
  err.statusCode = statusCode;
  return err;
}

function roundCurrency(value: number): number {
  return Math.round(((Number(value) || 0) + Number.EPSILON) * 100) / 100;
}

function normalizeRwfPayoutAmount(rawAmount: number): number {
  if (!Number.isFinite(rawAmount) || rawAmount <= 0) {
    return 0;
  }
  // Treat floating-point dust (e.g. 920.0000000000001) as the nearest integer RWF
  if (Math.abs(rawAmount - Math.round(rawAmount)) < 0.001) {
    return Math.round(rawAmount);
  }
  // PawaPay RWF transactions only support whole-number integers
  return Math.floor(rawAmount);
}

function formatRwandaPhone(raw: string): {
  formatted: string;
  correspondent: "MTN_MOMO_RWA" | "AIRTEL_OAPI_RWA";
} {
  let digits = (raw || "").replace(/\D/g, "");
  if (digits.startsWith("00250")) {
    digits = digits.slice(2);
  }
  if (digits.startsWith("2500") && digits.length === 13) {
    digits = `250${digits.slice(4)}`;
  }

  let phone = digits;
  if (digits.startsWith("250") && digits.length === 12) {
    phone = digits;
  } else if (digits.startsWith("0") && digits.length === 10) {
    phone = `250${digits.slice(1)}`;
  } else if (digits.length === 9) {
    phone = `250${digits}`;
  } else if (!phone.startsWith("250")) {
    phone = `250${digits}`;
  }

  let correspondent: "MTN_MOMO_RWA" | "AIRTEL_OAPI_RWA" = "MTN_MOMO_RWA";
  if (phone.startsWith("25072") || phone.startsWith("25073")) {
    correspondent = "AIRTEL_OAPI_RWA";
  }

  return { formatted: phone, correspondent };
}

function isValidRwandaPhone(formatted: string): boolean {
  return /^2507[2389]\d{7}$/.test(formatted);
}

function isProductionRuntime(): boolean {
  return (
    process.env.ENVIRONMENT === "production" ||
    (process.env.NODE_ENV === "production" &&
      process.env.ENVIRONMENT !== "development" &&
      process.env.ENVIRONMENT !== "sandbox")
  );
}

function getPawapayBaseUrl(): string {
  const url = isProductionRuntime()
    ? process.env.PAWAPAY_BASE_URL_PROD || "https://api.pawapay.cloud"
    : process.env.PAWAPAY_BASE_URL_DEV ||
      process.env.PAWAPAY_BASE_URL_PROD ||
      "https://api.sandbox.pawapay.cloud";
  return url.replace(/\/+$/, "");
}

function getPawapayToken(): string {
  const raw = process.env.PAWAPAY_TOKEN || "";
  return raw
    .trim()
    .replace(/^['"]|['"]$/g, "")
    .replace(/^Bearer\s+/i, "")
    .trim();
}

function isPawapayConfigured(): boolean {
  const token = getPawapayToken();
  return Boolean(
    token && token !== "your_pawapay_token" && token.length > 0
  );
}

function extractPawapayErrorMessage(err: any, fallback: string): string {
  const data = err?.response?.data;
  if (typeof data === "string" && data.trim()) {
    return data.trim();
  }
  return (
    data?.rejectionReason?.rejectionMessage ||
    data?.failureReason?.failureMessage ||
    data?.errorMessage ||
    data?.message ||
    data?.rejectionReason?.rejectionCode ||
    err?.message ||
    fallback
  );
}

function extractPawapayPollRecord(payload: any): IPaymentResponse | null {
  if (!payload) return null;
  if (Array.isArray(payload)) {
    return payload[0] || null;
  }
  if (payload?.data && typeof payload.data === "object") {
    return payload.data;
  }
  return payload;
}

export default class SupportsController {
  CREDIT_PERCENTAGE = 0.1;

  public static async createPayment(req: Request, res: Response) {
    try {
      const paymentRequest = validatePayment(req.body);
      const artist = await Artist.findById(paymentRequest.artist);
      const referenceId = uuidv4();
      const chargeAmount = calculateCharge(paymentRequest.amount);

      if (!artist) {
        return res.status(400).json({
          success: false,
          message: "Artist not found",
        });
      }

      const rawPhone = paymentRequest.providedBy?.phoneNumber || "";
      const { formatted: formattedPhone, correspondent } =
        formatRwandaPhone(rawPhone);

      if (!isValidRwandaPhone(formattedPhone)) {
        return res.status(400).json({
          success: false,
          message:
            "Please enter a valid Rwandan Mobile Money number (e.g. 078xxxxxxx or 072xxxxxxx).",
        });
      }

      const paymentResult = await SupportsController.makePayment({
        amount: paymentRequest.amount,
        formattedNumber: formattedPhone,
        correspondent,
        referenceId,
      });

      const isPaidImmediately =
        paymentResult.status === "PAID" || paymentResult.status === "COMPLETED";

      const newPayment = await Payment.create({
        ...paymentRequest,
        status: isPaidImmediately ? "PAID" : "PENDING",
        referenceId: paymentResult.depositId || referenceId,
        idempotencyKey: referenceId,
        charge: chargeAmount.charge,
        afterCharge: chargeAmount.afterCharge,
      });

      if (isPaidImmediately) {
        await Artist.findByIdAndUpdate(artist._id, {
          $inc: { balance: chargeAmount.afterCharge },
        });

        const trackToken = generateTrackToken({
          payload: {
            referenceId: newPayment.referenceId,
            artId: (newPayment.art?._id || newPayment.art)?.toString(),
            v: 2,
          },
        });

        return res.status(200).json({
          success: true,
          paid: true,
          message: "Payment completed successfully!",
          support: newPayment,
          referenceId: newPayment.referenceId,
          trackToken,
        });
      }

      return res.status(200).json({
        success: true,
        pending: true,
        message:
          "Payment initiated! Please authorize the prompt on your phone.",
        support: newPayment,
        referenceId: newPayment.referenceId,
      });
    } catch (error: any) {
      console.error("Error creating payment:", error);
      const statusCode = error?.statusCode || 500;
      return res.status(statusCode).json({
        success: false,
        message: extractPawapayErrorMessage(
          error,
          error?.message || "Internal server error"
        ),
      });
    }
  }

  private static async makePayment(body: {
    amount: number;
    formattedNumber: string;
    correspondent: "MTN_MOMO_RWA" | "AIRTEL_OAPI_RWA";
    referenceId: string;
  }): Promise<{ depositId: string; status: string; isLive: boolean }> {
    const wholeAmount = normalizeRwfPayoutAmount(body.amount);
    if (wholeAmount < 1) {
      throw createHttpError("Payment amount must be at least 1 RWF", 400);
    }

    if (!isPawapayConfigured()) {
      if (isProductionRuntime() || process.env.ALLOW_MOCK_PAYMENTS !== "true") {
        throw createHttpError(
          "Mobile Money payments are not active because PAWAPAY_TOKEN is not configured on the server. No payment was processed.",
          503
        );
      }
      return {
        depositId: body.referenceId,
        status: "PAID",
        isLive: false,
      };
    }

    try {
      const paymentBody: TDepositRequest = {
        amount: wholeAmount.toFixed(0),
        depositId: body.referenceId,
        currency: "RWF",
        correspondent: body.correspondent,
        country: "RWA",
        customerTimestamp: new Date().toISOString().split(".")[0] + "Z",
        payer: {
          type: "MSISDN",
          address: {
            value: body.formattedNumber,
          },
        },
        statementDescription: "SpedArt",
      };

      const token = getPawapayToken();
      const baseUrl = getPawapayBaseUrl();

      const payment = await axios.post<IPaymentResponse>(
        `${baseUrl}/deposits`,
        paymentBody,
        {
          headers: {
            Authorization: `Bearer ${token}`,
          },
          timeout: 15000,
        }
      );

      const gatewayStatus = (payment.data?.status || "PENDING").toUpperCase();
      if (gatewayStatus === "REJECTED" || gatewayStatus === "FAILED") {
        const reason =
          payment.data?.rejectionReason?.rejectionMessage ||
          payment.data?.failureReason?.failureMessage ||
          payment.data?.rejectionReason?.rejectionCode ||
          payment.data?.errorMessage ||
          payment.data?.message ||
          "Payment request was rejected by the mobile money provider.";
        throw createHttpError(reason, 400);
      }

      if (gatewayStatus === "DUPLICATE_IGNORED") {
        throw createHttpError(
          "Duplicate payment reference detected. Please try again.",
          409
        );
      }

      return {
        depositId: payment.data?.depositId || body.referenceId,
        status: gatewayStatus,
        isLive: true,
      };
    } catch (e: any) {
      if ((e as any)?.statusCode) {
        throw e;
      }

      console.error(
        "PawaPay deposit error:",
        e?.response?.data || e?.message || e
      );

      const providerHttpStatus = e?.response?.status;
      if (providerHttpStatus === 401 || providerHttpStatus === 403) {
        throw createHttpError(
          `Mobile money gateway authentication failed (HTTP ${providerHttpStatus}). Please check PawaPay API configuration.`,
          502
        );
      }

      const reason = extractPawapayErrorMessage(
        e,
        "Mobile money payment could not be initiated. Please check your phone number and try again."
      );
      const mappedStatus =
        providerHttpStatus && providerHttpStatus >= 400 && providerHttpStatus < 500
          ? 400
          : 502;
      throw createHttpError(reason, mappedStatus);
    }
  }

  private static async makeWithdrawPayment(body: {
    amount: number;
    formattedNumber: string;
    correspondent: "MTN_MOMO_RWA" | "AIRTEL_OAPI_RWA";
    referenceId: string;
  }): Promise<{ payoutId: string; status: string; isLive: boolean }> {
    const wholeAmount = normalizeRwfPayoutAmount(body.amount);
    if (wholeAmount < 1) {
      throw createHttpError("Withdrawal amount must be at least 1 RWF", 400);
    }

    if (!isPawapayConfigured()) {
      if (isProductionRuntime() || process.env.ALLOW_MOCK_PAYMENTS !== "true") {
        throw createHttpError(
          "Real Mobile Money payouts are not active because PAWAPAY_TOKEN is not configured on the server. No money was sent.",
          503
        );
      }
      return {
        payoutId: body.referenceId,
        status: "PAID",
        isLive: false,
      };
    }

    try {
      const paymentBody: TPayoutRequest = {
        payoutId: body.referenceId,
        amount: wholeAmount.toFixed(0),
        currency: "RWF",
        correspondent: body.correspondent,
        country: "RWA",
        customerTimestamp: new Date().toISOString().split(".")[0] + "Z",
        recipient: {
          type: "MSISDN",
          address: {
            value: body.formattedNumber,
          },
        },
        statementDescription: "SpedArt",
      };

      const token = getPawapayToken();
      const baseUrl = getPawapayBaseUrl();

      const payment = await axios.post<IPaymentResponse>(
        `${baseUrl}/payouts`,
        paymentBody,
        {
          headers: {
            Authorization: `Bearer ${token}`,
          },
          timeout: 15000,
        }
      );

      const gatewayStatus = (payment.data?.status || "PENDING").toUpperCase();
      if (gatewayStatus === "REJECTED" || gatewayStatus === "FAILED") {
        const reason =
          payment.data?.rejectionReason?.rejectionMessage ||
          payment.data?.failureReason?.failureMessage ||
          payment.data?.rejectionReason?.rejectionCode ||
          payment.data?.errorMessage ||
          payment.data?.message ||
          "Payout request was rejected by the mobile money provider.";
        throw createHttpError(reason, 400);
      }

      if (gatewayStatus === "DUPLICATE_IGNORED") {
        throw createHttpError(
          "Duplicate payout reference detected. Please try again.",
          409
        );
      }

      return {
        payoutId: payment.data?.payoutId || body.referenceId,
        status: gatewayStatus,
        isLive: true,
      };
    } catch (e: any) {
      if ((e as any)?.statusCode) {
        throw e;
      }

      console.error(
        "PawaPay payout error:",
        e?.response?.data || e?.message || e
      );

      const providerHttpStatus = e?.response?.status;
      if (providerHttpStatus === 401 || providerHttpStatus === 403) {
        throw createHttpError(
          `Mobile money gateway authentication failed (HTTP ${providerHttpStatus}). Please check PawaPay API configuration.`,
          502
        );
      }

      const reason = extractPawapayErrorMessage(
        e,
        "Mobile money payout failed. Please check the recipient phone number and try again."
      );
      const mappedStatus =
        providerHttpStatus && providerHttpStatus >= 400 && providerHttpStatus < 500
          ? 400
          : 502;
      throw createHttpError(reason, mappedStatus);
    }
  }

  /**
   * Reconciles a single PENDING payout against PawaPay (or marks stale >15m payouts FAILED)
   * so neither artists nor admins stay blocked after missed/delayed webhooks.
   */
  private static async reconcilePendingPayout(
    payment: any
  ): Promise<"PAID" | "FAILED" | "PENDING"> {
    if (!payment || payment.status !== "PENDING") {
      return payment?.status === "PAID" ? "PAID" : "FAILED";
    }

    const ageMs = Date.now() - new Date(payment.createdAt).getTime();
    if (ageMs > PENDING_PAYOUT_TTL_MS && !isPawapayConfigured()) {
      await Payment.findOneAndUpdate(
        { _id: payment._id, status: "PENDING" },
        { status: "FAILED" }
      );
      if (payment.type === "WITHDRAW" && payment.artist) {
        await Artist.findByIdAndUpdate(payment.artist, {
          pendingWithdrawal: false,
        });
      }
      return "FAILED";
    }

    if (isPawapayConfigured()) {
      try {
        const baseUrl = getPawapayBaseUrl();
        const token = getPawapayToken();
        const checkRes = await axios.get(
          `${baseUrl}/payouts/${payment.referenceId}`,
          {
            headers: { Authorization: `Bearer ${token}` },
            timeout: 8000,
          }
        );

        const record = extractPawapayPollRecord(checkRes.data);
        const remoteStatus = (record?.status || "").toUpperCase();

        if (remoteStatus === "COMPLETED" || remoteStatus === "PAID") {
          const settled = await Payment.findOneAndUpdate(
            { _id: payment._id, status: "PENDING" },
            { status: "PAID" },
            { new: true }
          );
          if (settled && settled.type === "WITHDRAW" && settled.artist) {
            const withdrawAmount =
              normalizeRwfPayoutAmount(settled.afterCharge || settled.amount || 0);
            await Artist.findByIdAndUpdate(settled.artist, {
              $inc: {
                balance: -withdrawAmount,
                paidAmount: withdrawAmount,
              },
              pendingWithdrawal: false,
            });
          }
          return "PAID";
        }

        if (remoteStatus === "FAILED" || remoteStatus === "REJECTED") {
          const failed = await Payment.findOneAndUpdate(
            { _id: payment._id, status: "PENDING" },
            { status: "FAILED" },
            { new: true }
          );
          if (failed && failed.type === "WITHDRAW" && failed.artist) {
            await Artist.findByIdAndUpdate(failed.artist, {
              pendingWithdrawal: false,
            });
          }
          return "FAILED";
        }
      } catch (pollErr: any) {
        console.error(
          "Error polling PawaPay payout status:",
          pollErr?.response?.data || pollErr?.message
        );
      }
    }

    if (ageMs > PENDING_PAYOUT_TTL_MS) {
      await Payment.findOneAndUpdate(
        { _id: payment._id, status: "PENDING" },
        { status: "FAILED" }
      );
      if (payment.type === "WITHDRAW" && payment.artist) {
        await Artist.findByIdAndUpdate(payment.artist, {
          pendingWithdrawal: false,
        });
      }
      return "FAILED";
    }

    return "PENDING";
  }

  private static async reconcileArtistPendingWithdrawals(
    artistId: any
  ): Promise<boolean> {
    const pendingList = await Payment.find({
      artist: artistId,
      type: "WITHDRAW",
      status: "PENDING",
    }).sort({ createdAt: -1 });

    let hasActivePending = false;
    for (const item of pendingList) {
      const outcome = await SupportsController.reconcilePendingPayout(item);
      if (outcome === "PENDING") {
        hasActivePending = true;
      }
    }

    if (!hasActivePending) {
      await Artist.findByIdAndUpdate(artistId, {
        pendingWithdrawal: false,
      });
    }
    return hasActivePending;
  }

  private static async getAdminIncomeSummary(): Promise<{
    totalInterest: number;
    withdrawnIncome: number;
    pendingWithdrawal: number;
    availableBalance: number;
    hasActivePending: boolean;
  }> {
    const pendingAdminPayouts = await Payment.find({
      type: "ADMIN_WITHDRAW",
      status: "PENDING",
    }).sort({ createdAt: -1 });

    let hasActivePending = false;
    for (const item of pendingAdminPayouts) {
      const outcome = await SupportsController.reconcilePendingPayout(item);
      if (outcome === "PENDING") {
        hasActivePending = true;
      }
    }

    const paidEarnings = await Payment.find({
      status: "PAID",
      type: { $nin: ["WITHDRAW", "ADMIN_WITHDRAW"] },
    });
    const totalInterest = roundCurrency(
      paidEarnings.reduce((acc, curr) => acc + (curr?.charge || 0), 0)
    );

    const paidAdminWithdrawals = await Payment.find({
      type: "ADMIN_WITHDRAW",
      status: "PAID",
    });
    const withdrawnIncome = roundCurrency(
      paidAdminWithdrawals.reduce((acc, curr) => acc + (curr?.amount || 0), 0)
    );

    const activePendingWithdrawals = await Payment.find({
      type: "ADMIN_WITHDRAW",
      status: "PENDING",
    });
    const pendingWithdrawal = roundCurrency(
      activePendingWithdrawals.reduce((acc, curr) => acc + (curr?.amount || 0), 0)
    );

    const availableBalance = Math.max(
      0,
      roundCurrency(totalInterest - withdrawnIncome - pendingWithdrawal)
    );

    return {
      totalInterest,
      withdrawnIncome,
      pendingWithdrawal,
      availableBalance,
      hasActivePending,
    };
  }

  public static async paymentWebhook(req: Request, res: Response) {
    try {
      const reqBody = req.body as IWebHookResponse;
      if (!reqBody) {
        return res.status(400).json({
          message: "No request body found",
          success: false,
        });
      }

      const txId = reqBody.depositId || reqBody.payoutId;

      if (reqBody.status === "COMPLETED") {
        const payment = await Payment.findOneAndUpdate(
          {
            $or: [{ referenceId: txId }, { idempotencyKey: txId }],
            status: { $ne: "PAID" },
          },
          {
            status: "PAID",
          },
          { new: true }
        );

        if (payment) {
          if (payment.type === "WITHDRAW" && payment.artist) {
            const withdrawAmount =
              parseInt(reqBody?.amount) || payment.afterCharge || 0;
            await Artist.findByIdAndUpdate(payment.artist, {
              $inc: {
                balance: -withdrawAmount,
                paidAmount: withdrawAmount,
              },
              pendingWithdrawal: false,
            });
          } else if (payment.type !== "ADMIN_WITHDRAW" && payment.artist) {
            await Artist.findByIdAndUpdate(payment.artist, {
              $inc: {
                balance: payment.afterCharge,
              },
            });
          }
        }
      } else if (reqBody.status === "FAILED") {
        const payment = await Payment.findOneAndUpdate(
          {
            $or: [{ referenceId: txId }, { idempotencyKey: txId }],
          },
          {
            status: "FAILED",
          },
          { new: true }
        );

        if (payment && payment.type === "WITHDRAW" && payment.artist) {
          await Artist.findByIdAndUpdate(payment.artist, {
            pendingWithdrawal: false,
          });
        }
      }

      return res.status(200).json({
        message: "Payment Updated",
        success: true,
      });
    } catch (error) {
      console.log("Webhook Error", error);
      return res.status(500).json({
        message: "Webhook Error Occured",
        success: false,
      });
    }
  }

  public static async withdrawPayments(req: Request, res: Response) {
    let lockedArtistId: any = null;
    try {
      const reqBody = withdrawPaymentSchema.safeParse(req.body);
      const loggedInUser = await getCurrentUser(req);

      if (!loggedInUser) {
        return res.status(401).json({
          success: false,
          message: "Unauthorized",
        });
      }

      if (!reqBody.success) {
        return res.status(400).json({
          success: false,
          message: reqBody.error.errors[0].message,
        });
      }

      const rawAmount = reqBody.data.amount;
      const rawPhone =
        reqBody.data.phoneNumber ||
        loggedInUser.paymentInfo?.momo ||
        loggedInUser.phoneNumber;

      if (!rawPhone) {
        return res.status(400).json({
          success: false,
          message: "Phone number is required for withdrawal",
        });
      }

      const { formatted: formattedPhone, correspondent } =
        formatRwandaPhone(rawPhone);
      if (!isValidRwandaPhone(formattedPhone)) {
        return res.status(400).json({
          success: false,
          message:
            "Please enter a valid Rwandan Mobile Money number (e.g. 078xxxxxxx or 072xxxxxxx).",
        });
      }

      const withdrawAmount = normalizeRwfPayoutAmount(rawAmount);
      if (withdrawAmount < 1) {
        return res.status(400).json({
          message: "Minimum withdrawal amount is 1 RWF",
          success: false,
        });
      }

      const hasPending = await SupportsController.reconcileArtistPendingWithdrawals(
        loggedInUser._id
      );
      if (hasPending) {
        return res.status(409).json({
          success: false,
          message:
            "A withdrawal is already pending. Please wait for the current withdrawal to complete before initiating a new one.",
        });
      }

      const freshArtist = await Artist.findById(loggedInUser._id);
      const currentBalance = roundCurrency(freshArtist?.balance || 0);
      if (withdrawAmount > currentBalance || rawAmount > currentBalance + 0.001) {
        return res.status(400).json({
          message: "Insufficient Funds",
          success: false,
        });
      }

      // Acquire an atomic lock to prevent concurrent duplicate payouts
      const lockedArtist = await Artist.findOneAndUpdate(
        {
          _id: loggedInUser._id,
          pendingWithdrawal: { $ne: true },
          balance: { $gte: withdrawAmount },
        },
        { $set: { pendingWithdrawal: true } },
        { new: true }
      );

      if (!lockedArtist) {
        return res.status(409).json({
          success: false,
          message:
            "Could not lock account for withdrawal (a payout may already be in progress or balance changed). Please refresh and try again.",
        });
      }
      lockedArtistId = loggedInUser._id;

      const referenceId = uuidv4();
      const payoutResult = await SupportsController.makeWithdrawPayment({
        amount: withdrawAmount,
        formattedNumber: formattedPhone,
        correspondent,
        referenceId,
      });

      const isCompleted =
        payoutResult.status === "PAID" || payoutResult.status === "COMPLETED";

      const recipientName =
        loggedInUser.stageName ||
        `${loggedInUser.firstName || ""} ${loggedInUser.lastName || ""}`.trim() ||
        "Artist";

      if (isCompleted) {
        const updatedArtist = await Artist.findByIdAndUpdate(
          loggedInUser._id,
          {
            $inc: {
              balance: -withdrawAmount,
              paidAmount: withdrawAmount,
            },
            $set: { pendingWithdrawal: false },
          },
          { new: true }
        );
        lockedArtistId = null;

        const newPayment = await Payment.create({
          status: "PAID",
          currency: "RWF",
          referenceId: payoutResult.payoutId || referenceId,
          idempotencyKey: referenceId,
          charge: 0,
          afterCharge: withdrawAmount,
          amount: withdrawAmount,
          type: "WITHDRAW",
          artist: loggedInUser._id,
          providedBy: {
            name: recipientName,
            email: loggedInUser.email,
            phoneNumber: formattedPhone,
          },
        });

        return res.status(200).json({
          success: true,
          message: `Withdrawal of ${withdrawAmount.toLocaleString()} RWF completed successfully!`,
          payment: newPayment,
          balance: roundCurrency(updatedArtist?.balance || 0),
        });
      } else {
        lockedArtistId = null;

        const newPayment = await Payment.create({
          status: "PENDING",
          currency: "RWF",
          referenceId: payoutResult.payoutId || referenceId,
          idempotencyKey: referenceId,
          charge: 0,
          afterCharge: withdrawAmount,
          amount: withdrawAmount,
          type: "WITHDRAW",
          artist: loggedInUser._id,
          providedBy: {
            name: recipientName,
            email: loggedInUser.email,
            phoneNumber: formattedPhone,
          },
        });

        return res.status(200).json({
          success: true,
          pending: true,
          referenceId: newPayment.referenceId,
          message:
            "Withdrawal initiated. Payout is being processed to your phone.",
          payment: newPayment,
        });
      }
    } catch (error: any) {
      if (lockedArtistId) {
        await Artist.findByIdAndUpdate(lockedArtistId, {
          pendingWithdrawal: false,
        }).catch(() => {});
      }
      console.error("Error Withdrawing Payment:", error);
      const statusCode = error?.statusCode || 500;
      return res.status(statusCode).json({
        success: false,
        message: extractPawapayErrorMessage(
          error,
          "Error withdrawing payment"
        ),
      });
    }
  }

  public static async withdrawAdminIncome(req: Request, res: Response) {
    try {
      const currentAdmin = await getCurrentAdmin(req);
      if (!currentAdmin) {
        return res.status(401).json({
          success: false,
          message: "Unauthorized admin access",
        });
      }

      const reqBody = adminWithdrawSchema.safeParse(req.body);
      if (!reqBody.success) {
        return res.status(400).json({
          success: false,
          message: reqBody.error.errors[0].message,
        });
      }

      const rawAmount = reqBody.data.amount;
      const { formatted: formattedPhone, correspondent } =
        formatRwandaPhone(reqBody.data.phoneNumber);

      if (!isValidRwandaPhone(formattedPhone)) {
        return res.status(400).json({
          success: false,
          message:
            "Please enter a valid Rwandan Mobile Money number (e.g. 078xxxxxxx or 072xxxxxxx).",
        });
      }

      const withdrawAmount = normalizeRwfPayoutAmount(rawAmount);
      if (withdrawAmount < 1) {
        return res.status(400).json({
          success: false,
          message: "Minimum withdrawal amount is 1 RWF",
        });
      }

      const summary = await SupportsController.getAdminIncomeSummary();
      if (summary.hasActivePending) {
        return res.status(409).json({
          success: false,
          message:
            "An admin withdrawal is already pending. Please wait for it to finish before starting another.",
        });
      }

      if (
        withdrawAmount > summary.availableBalance ||
        rawAmount > summary.availableBalance + 0.001
      ) {
        return res.status(400).json({
          success: false,
          message: `Insufficient platform income balance. Available: ${Math.floor(summary.availableBalance).toLocaleString()} RWF.`,
        });
      }

      const referenceId = uuidv4();
      const payoutResult = await SupportsController.makeWithdrawPayment({
        amount: withdrawAmount,
        formattedNumber: formattedPhone,
        correspondent,
        referenceId,
      });

      const isCompleted =
        payoutResult.status === "PAID" || payoutResult.status === "COMPLETED";

      const newPayment = await Payment.create({
        status: isCompleted ? "PAID" : "PENDING",
        currency: "RWF",
        referenceId: payoutResult.payoutId || referenceId,
        idempotencyKey: referenceId,
        charge: 0,
        afterCharge: withdrawAmount,
        amount: withdrawAmount,
        type: "ADMIN_WITHDRAW",
        admin: currentAdmin._id,
        providedBy: {
          name: `Admin (${currentAdmin.username || "Platform"})`,
          email: currentAdmin.email,
          phoneNumber: formattedPhone,
        },
      });

      const updatedSummary = await SupportsController.getAdminIncomeSummary();

      return res.status(200).json({
        success: true,
        pending: !isCompleted,
        referenceId: newPayment.referenceId,
        message: isCompleted
          ? `Platform withdrawal of ${withdrawAmount.toLocaleString()} RWF completed successfully!`
          : `Withdrawal of ${withdrawAmount.toLocaleString()} RWF initiated to ${formattedPhone}.`,
        payment: newPayment,
        ...updatedSummary,
      });
    } catch (error: any) {
      console.error("Error Withdrawing Admin Income:", error);
      const statusCode = error?.statusCode || 500;
      return res.status(statusCode).json({
        success: false,
        message: extractPawapayErrorMessage(
          error,
          "Error withdrawing platform income"
        ),
      });
    }
  }

  public static async verifyWithdrawal(req: Request, res: Response) {
    try {
      const { referenceId } = req.params;
      if (!referenceId) {
        return res.status(400).json({
          success: false,
          message: "Reference ID is required",
        });
      }

      const payment = await Payment.findOne({
        $or: [{ referenceId }, { idempotencyKey: referenceId }],
        type: { $in: ["WITHDRAW", "ADMIN_WITHDRAW"] },
      });

      if (!payment) {
        return res.status(404).json({
          success: false,
          message: "Withdrawal record not found",
        });
      }

      const outcome = await SupportsController.reconcilePendingPayout(payment);
      const refreshed = await Payment.findById(payment._id);

      return res.status(200).json({
        success: outcome === "PAID",
        pending: outcome === "PENDING",
        failed: outcome === "FAILED",
        payment: refreshed || payment,
        message:
          outcome === "PAID"
            ? "Withdrawal completed successfully."
            : outcome === "PENDING"
            ? "Withdrawal is still processing on the mobile network."
            : "Withdrawal failed on the mobile network.",
      });
    } catch (error: any) {
      console.error("Error verifying withdrawal:", error);
      return res.status(500).json({
        success: false,
        message: "Failed to verify withdrawal status",
      });
    }
  }

  public static async verifyPayment(req: Request, res: Response) {
    try {
      const { referenceId } = req.params;
      if (!referenceId) {
        return res.status(400).json({
          success: false,
          message: "Reference ID is required",
        });
      }

      const payment = await Payment.findOne({
        $or: [{ referenceId: referenceId }, { idempotencyKey: referenceId }],
      });

      if (!payment) {
        return res.status(404).json({
          message: "Payment not found",
          success: false,
        });
      }

      if (payment.status === "PAID") {
        const trackToken = generateTrackToken({
          payload: {
            referenceId: payment.referenceId,
            artId: (payment.art?._id || payment.art)?.toString(),
            v: 2,
          },
        });

        return res.status(200).json({
          success: true,
          payment,
          trackToken,
          message: "Payment was successful",
        });
      }

      if (isPawapayConfigured()) {
        try {
          const baseUrl = getPawapayBaseUrl();
          const token = getPawapayToken();
          const checkRes = await axios.get(
            `${baseUrl}/deposits/${payment.referenceId}`,
            {
              headers: {
                Authorization: `Bearer ${token}`,
              },
              timeout: 8000,
            }
          );

          const depositData = extractPawapayPollRecord(checkRes.data);
          const remoteStatus = (depositData?.status || "").toUpperCase();

          if (remoteStatus === "COMPLETED" || remoteStatus === "PAID") {
            const settled = await Payment.findOneAndUpdate(
              { _id: payment._id, status: { $ne: "PAID" } },
              { status: "PAID" },
              { new: true }
            );

            if (settled && settled.artist) {
              await Artist.findByIdAndUpdate(settled.artist, {
                $inc: { balance: settled.afterCharge },
              });
            }

            const trackToken = generateTrackToken({
              payload: {
                referenceId: payment.referenceId,
                artId: (settled?.art?._id || settled?.art || payment.art?._id || payment.art)?.toString(),
                v: 2,
              },
            });

            return res.status(200).json({
              success: true,
              payment: settled || payment,
              trackToken,
              message: "Payment was successful",
            });
          } else if (remoteStatus === "FAILED" || remoteStatus === "REJECTED") {
            payment.status = "FAILED";
            await payment.save();
            return res.status(400).json({
              success: false,
              message:
                depositData?.failureReason?.failureMessage ||
                depositData?.rejectionReason?.rejectionMessage ||
                "Payment failed on mobile network",
            });
          }
        } catch (pawapayErr) {
          console.error("Error polling PawaPay status:", pawapayErr);
        }

        return res.status(402).json({
          message: "Payment Required - Waiting for confirmation on your phone",
          success: false,
        });
      }

      if (!isProductionRuntime() && process.env.ALLOW_MOCK_PAYMENTS === "true") {
        const settled = await Payment.findOneAndUpdate(
          { _id: payment._id, status: { $ne: "PAID" } },
          { status: "PAID" },
          { new: true }
        );

        if (settled && settled.artist) {
          await Artist.findByIdAndUpdate(settled.artist, {
            $inc: { balance: settled.afterCharge },
          });
        }

        const trackToken = generateTrackToken({
          payload: {
            referenceId: payment.referenceId,
            artId: (settled?.art?._id || settled?.art || payment.art?._id || payment.art)?.toString(),
            v: 2,
          },
        });

        return res.status(200).json({
          success: true,
          payment: settled || payment,
          trackToken,
          message: "Payment verified successfully",
        });
      }

      return res.status(503).json({
        message:
          "Mobile Money verification is not configured on the server (PAWAPAY_TOKEN is missing).",
        success: false,
      });
    } catch (e) {
      console.log("Error in verifyPayment:", e);
      return res.status(500).json({
        success: false,
        message: "Internal server error",
      });
    }
  }

  public static async getTotalInterest(req: Request, res: Response) {
    try {
      const summary = await SupportsController.getAdminIncomeSummary();
      res.status(200).json({
        success: true,
        ...summary,
      });
    } catch (error) {
      console.log(error);
      res.status(500).json({
        success: false,
        message: "Failed to get total interest",
      });
    }
  }

  public static async getPayments(req: Request, res: Response) {
    try {
      // Only show real PAID transactions (and active pending withdrawals); never show unpaid/failed supporter attempts
      const supports = await Payment.find({
        $or: [
          { status: "PAID" },
          { type: { $in: ["WITHDRAW", "ADMIN_WITHDRAW"] }, status: "PENDING" },
        ],
      })
        .populate("artist")
        .populate("admin", "username email")
        .sort({ createdAt: -1 });
      const creditRemovedPayments = supports.map((payment) => {
        const paymentObj = payment.toObject();
        const newAmount = paymentObj?.afterCharge || 0;

        return {
          ...paymentObj,
          amount: Math.round(newAmount * 100) / 100, // Round to 2 decimal places
        };
      });

      res.status(200).json({
        success: true,
        supports: creditRemovedPayments,
      });
    } catch (error) {
      console.log(error);
      res.status(500).json({
        message: "Internal server error",
      });
    }
  }

  public static async getPaymentsByArtist(req: Request, res: Response) {
    try {
      const { artistId } = req.params;
      const artist = await Artist.findById(artistId);
      if (!artist) {
        return res.status(400).json({
          success: false,
          message: "Artist not found",
        });
      }
      const payments = await Payment.find({
        artist: artistId,
        status: "PAID",
      }).populate("art");

      const creditRemovedPayments = payments.map((payment) => {
        const paymentObj = payment.toObject();
        const newAmount = paymentObj.afterCharge || 0;

        return {
          ...paymentObj,
          amount: Math.round(newAmount * 100) / 100, // Round to 2 decimal places
        };
      });

      res.status(200).json({
        success: true,
        payments: creditRemovedPayments,
      });
    } catch (error) {
      console.log(error);
      res.status(500).json({
        message: "Internal server error",
      });
    }
  }

  public static async getPaymentsByArt(req: Request, res: Response) {
    try {
      const { artId } = req.params;
      const art = await Art.findById(artId);
      if (!art) {
        return res.status(400).json({
          success: false,
          message: "Art not found",
        });
      }
      const payments = await Payment.find({ art: artId });
      res.status(200).json({
        success: true,
        payments,
      });
    } catch (error) {
      console.log(error);
      res.status(500).json({
        message: "Internal server error",
      });
    }
  }

  public static async getTotalPaymentsByArtist(req: Request, res: Response) {
    try {
      const { artistId } = req.params;
      const artist = await Artist.findById(artistId);
      if (!artist) {
        return res.status(400).json({
          success: false,
          message: "Artist not found",
        });
      }
      const payments = await Payment.find({
        artist: artistId,
        status: "PAID",
        type: { $nin: ["WITHDRAW", "ADMIN_WITHDRAW"] },
      });
      const totalPayments = payments.reduce(
        (acc, curr) => acc + (curr?.afterCharge || 0),
        0,
      );

      res.status(200).json({
        success: true,
        totalPayments: totalPayments,
        paidAmount: artist.paidAmount,
      });
    } catch (error) {
      console.log(error);
      res.status(500).json({
        message: "Internal server error",
      });
    }
  }

  public static async getCurrentMonthRevenueByArtist(
    req: Request,
    res: Response,
  ) {
    try {
      const { artistId } = req.params;
      const artist = await Artist.findById(artistId);
      if (!artist) {
        return res.status(400).json({
          success: false,
          message: "Artist not found",
        });
      }

      const currentDate = new Date();
      const firstDayOfCurrentMonth = new Date(
        currentDate.getFullYear(),
        currentDate.getMonth(),
        1,
      );

      const firstDayOfPreviousMonth = new Date(
        currentDate.getFullYear(),
        currentDate.getMonth() - 1,
        1,
      );

      const paymentsCurrentMonth = await Payment.find({
        artist: artistId,
        status: "PAID",
        type: { $nin: ["WITHDRAW", "ADMIN_WITHDRAW"] },
        createdAt: { $gte: firstDayOfCurrentMonth },
      });

      const paymentsPreviousMonth = await Payment.find({
        artist: artistId,
        createdAt: {
          $gte: firstDayOfPreviousMonth,
          $lt: firstDayOfCurrentMonth,
        },
        status: "PAID",
        type: { $nin: ["WITHDRAW", "ADMIN_WITHDRAW"] },
      });

      const totalRevenueCurrentMonth = paymentsCurrentMonth.reduce(
        (acc, payment) => acc + (payment?.afterCharge || 0),
        0,
      );

      const totalRevenuePreviousMonth = paymentsPreviousMonth.reduce(
        (acc, payment) => acc + (payment?.afterCharge || 0),
        0,
      );

      const percentageChange = totalRevenuePreviousMonth
        ? ((totalRevenueCurrentMonth - totalRevenuePreviousMonth) /
            totalRevenuePreviousMonth) *
          100
        : 0;

      res.status(200).json({
        success: true,
        totalRevenue: totalRevenueCurrentMonth,
        percentageChange: `${percentageChange.toFixed(1)}% from last month`,
      });
    } catch (error) {
      console.log(error);
      return res.status(500).json({
        success: false,
        message: "Failed to get total revenue",
      });
    }
  }

  public static async getTotalIncomeAnalyticsByArtist(
    req: Request,
    res: Response,
  ) {
    try {
      const { artistId } = req.params;
      const { startDate, endDate } = req.query;

      const artist = await Artist.findById(artistId);
      if (!artist) {
        return res.status(400).json({
          success: false,
          message: "Artist not found",
        });
      }

      const dateFilter: any = {};
      if (startDate) dateFilter.$gte = new Date(startDate as string);
      if (endDate) dateFilter.$lte = new Date(endDate as string);

      const payments = await Payment.find({
        artist: artistId,
        createdAt: dateFilter,
        status: "PAID",
      });

      const aggregatedPayments = payments.reduce((acc: any, payment: any) => {
        const date = payment.createdAt.toISOString().split("T")[0];
        if (!acc[date]) {
          acc[date] = { date, support: 0, purchase: 0 };
        }
        if (payment.type === "SUPPORT") {
          acc[date].support += payment?.afterCharge || 0;
        } else if (payment.type === "PURCHASE") {
          acc[date].purchase += payment?.afterCharge || 0;
        }
        return acc;
      }, {});

      const result = Object.values(aggregatedPayments);

      return res.status(200).json({
        success: true,
        stats: result,
      });
    } catch (error) {
      console.log(error);
      return res.status(500).json({
        success: false,
        message: "Failed to get total revenue",
      });
    }
  }

  public static async getArtistBalance(req: Request, res: Response) {
    try {
      const loggedInUser = await getCurrentUser(req);
      if (!loggedInUser) {
        return res.status(401).json({
          success: false,
          message: "Unauthorized",
        });
      }

      const hasPending =
        await SupportsController.reconcileArtistPendingWithdrawals(
          loggedInUser._id
        );
      const freshArtist = await Artist.findById(loggedInUser._id);

      return res.status(200).json({
        balance: roundCurrency(freshArtist?.balance || 0),
        paidAmount: roundCurrency(freshArtist?.paidAmount || 0),
        pendingWithdrawal: hasPending,
        defaultPhone:
          freshArtist?.paymentInfo?.momo || freshArtist?.phoneNumber || "",
        success: true,
      });
    } catch (error) {
      console.log("Error getting artist balance");
      res.status(500).json({
        message: "Error getting artist balance",
        success: false,
      });
    }
  }

  public static async getTotalPayments(req: Request, res: Response) {
    try {
      const payments = await Payment.find({
        status: "PAID",
        type: { $nin: ["WITHDRAW", "ADMIN_WITHDRAW"] },
      });
      const totalPayments = payments.reduce(
        (acc, curr) => acc + (curr.amount || 0),
        0,
      );
      res.status(200).json({
        success: true,
        totalPayments: totalPayments,
      });
    } catch (error) {
      console.log(error);
      res.status(500).json({
        success: false,
        message: "Failed to get total payments",
      });
    }
  }

  public static async resetAllPayments(req: Request, res: Response) {
    try {
      const deletedResult = await Payment.deleteMany({});
      await Artist.updateMany(
        {},
        {
          $set: {
            balance: 0,
            paidAmount: 0,
            pendingWithdrawal: false,
          },
        }
      );

      return res.status(200).json({
        success: true,
        deletedCount: deletedResult.deletedCount ?? 0,
        message: `All payments and balances have been reset to 0 (${deletedResult.deletedCount ?? 0} records cleared). Everyone will need to pay again to listen.`,
      });
    } catch (error) {
      console.error("Error resetting all payments:", error);
      return res.status(500).json({
        success: false,
        message: "Failed to reset payments",
      });
    }
  }

  public static async cleanupUnrealSupporters(req: Request, res: Response) {
    try {
      const deleteResult = await Payment.deleteMany({
        type: { $in: ["SUPPORT", "PURCHASE"] },
        status: { $ne: "PAID" },
      });

      return res.status(200).json({
        success: true,
        deletedCount: deleteResult.deletedCount ?? 0,
        message: `Removed ${deleteResult.deletedCount ?? 0} unreal/unpaid supporter record(s) from the database.`,
      });
    } catch (error) {
      console.error("Error cleaning up unreal supporters:", error);
      return res.status(500).json({
        success: false,
        message: "Failed to clean up unreal supporters",
      });
    }
  }

  public static async deletePayment(req: Request, res: Response) {
    try {
      const { id } = req.params;
      const deleted = await Payment.findByIdAndDelete(id);
      if (!deleted) {
        return res.status(404).json({
          success: false,
          message: "Payment record not found",
        });
      }

      return res.status(200).json({
        success: true,
        message: "Supporter / payment record deleted successfully.",
      });
    } catch (error) {
      console.error("Error deleting payment:", error);
      return res.status(500).json({
        success: false,
        message: "Failed to delete payment record",
      });
    }
  }
}
