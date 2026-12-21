import axios from "axios";
import { WaafiPayEnvironment } from "@prisma/client";
import prisma from "@/lib/prisma";
import { usePostgres } from "@/lib/db-provider";
import { decryptSmsSecret } from "@/utils/sms-credentials-crypto";
import Logger from "@/utils/logger";

export interface WaafiPayCredentials {
  merchantUid: string;
  apiUserId: string;
  apiKey: string;
  environment: WaafiPayEnvironment | "SANDBOX" | "PRODUCTION";
  apiUrl?: string;
}

interface InitiatePurchaseParams {
  companyId: string;
  amount: number;
  phone: string;
  referenceId: string;
  description: string;
  currency?: string;
}

export interface WaafiPayResponse {
  responseCode: string;
  responseMsg?: string;
  errorCode?: string;
  error?: string;
  params?: {
    state?: string;
    referenceId?: string;
    requestId?: string;
    [key: string]: unknown;
  };
  [key: string]: unknown;
}

const DEFAULT_URLS = {
  SANDBOX: "https://sandbox.waafipay.com/asm",
  PRODUCTION: "https://api.waafipay.net/asm",
} as const;

/** WaafiPay referenceId: alphanumeric, dash, underscore, dot only. */
export function validateWaafiReferenceId(referenceId: string): boolean {
  return /^[a-zA-Z0-9._-]+$/.test(referenceId);
}

/**
 * Whole cents, rounded down, per WaafiPay rules. 19.99 * 100 is 1998.9999999999998 in binary, so a millionth of a
 * cent is added first: an amount that is whole cents stays itself.
 */
export function truncateWaafiAmount(amount: number): number {
  return Math.floor(amount * 100 + 1e-6) / 100;
}

/** Gateway amounts are whole cents (truncateWaafiAmount); this absorbs Float noise only. */
const WAAFI_AMOUNT_TOLERANCE = 0.005;

/**
 * M1: does a callback's amount (and currency, when given) match what the
 * transaction asked the customer to pay? A missing amount does not match.
 */
export function webhookAmountMatches(
  expected: { amount: number; currency: string },
  reported: { amount?: unknown; currency?: unknown },
): boolean {
  const amount = typeof reported.amount === "string" ? Number(reported.amount) : reported.amount;
  if (typeof amount !== "number" || !Number.isFinite(amount)) return false;
  if (Math.abs(amount - expected.amount) > WAAFI_AMOUNT_TOLERANCE) return false;
  if (reported.currency != null && String(reported.currency).trim().toUpperCase() !== expected.currency.trim().toUpperCase()) {
    return false;
  }
  return true;
}

/**
 * How long WaafiPay gives the payer to approve on the phone. The real length is not known (WaafiPay is asked): this one
 * setting is it, and the two limits below follow from it.
 */
export const WAAFI_APPROVAL_WINDOW_MS = 5 * 60_000;

/**
 * How long each call waits. A purchase waits longer than WaafiPay's own window, so that WaafiPay answers first, with
 * the approval or its own "timed out". Running out of time is never "failed" (WaafiOutcomeUnknown).
 */
export const WAAFI_TIME_LIMIT_MS = { purchase: WAAFI_APPROVAL_WINDOW_MS + 60_000, reversal: 120_000, verify: 30_000 } as const;

/** Room for the clocks of two servers to differ: one wrote the time, the database judges it. */
const WAAFI_CLOCK_ROOM_MS = 2 * 60_000;

/**
 * The request may have reached WaafiPay, and what came of it is not known: the time limit ran out, the line dropped,
 * or a server error said nothing about the money. Never to be read as "failed".
 */
export class WaafiOutcomeUnknown extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WaafiOutcomeUnknown";
  }
}

/** The request never left, so nothing can have happened at WaafiPay. */
const NEVER_SENT = new Set(["ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN", "EHOSTUNREACH", "ENETUNREACH", "ERR_INVALID_URL"]);

/** The one place WaafiPay is called. Throws WaafiOutcomeUnknown, or an Error when the request certainly failed. */
async function askWaafi(
  apiUrl: string,
  body: object,
  timeout: number,
  fallbackMessage: string,
): Promise<WaafiPayResponse> {
  try {
    return (await axios.post<WaafiPayResponse>(apiUrl, body, { timeout })).data;
  } catch (error: unknown) {
    if (!axios.isAxiosError(error)) throw error;
    const data = error.response?.data as WaafiPayResponse | undefined;
    const message = data
      ? data.responseMsg || (typeof data.error === "string" ? data.error : undefined) || fallbackMessage
      : error.message;
    const status = error.response?.status;
    const refused =
      status === undefined
        ? NEVER_SENT.has(error.code ?? "")
        : (status < 500 && status !== 408) || isWaafiRefusalCode(data?.responseCode ?? "");
    throw refused ? new Error(message) : new WaafiOutcomeUnknown(message);
  }
}

export function resolveWaafiPayApiUrl(creds: WaafiPayCredentials): string {
  if (creds.apiUrl?.trim()) return creds.apiUrl.trim();
  const envKey =
    String(creds.environment).toUpperCase() === "PRODUCTION"
      ? "PRODUCTION"
      : "SANDBOX";
  return DEFAULT_URLS[envKey];
}

/** Somalia mobile wallet: digits only, always 252XXXXXXXXX for WaafiPay accountNo. */
export function normalizeWaafiPhoneNumber(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  if (!digits) throw new Error("Phone number is required");
  if (digits.startsWith("252")) return digits;
  return `252${digits.replace(/^0/, "")}`;
}

export async function getCompanyWaafiPayCredentials(
  companyId: string,
): Promise<WaafiPayCredentials | null> {
  const row = await prisma.companyWaafiPaySettings.findUnique({
    where: { companyId },
  });
  if (!row?.apiKeyEncrypted) return null;

  return {
    merchantUid: row.merchantUid,
    apiUserId: row.apiUserId,
    apiKey: decryptSmsSecret(row.apiKeyEncrypted),
    environment: row.environment,
    apiUrl: row.apiUrl ?? undefined,
  };
}

/** Platform-level WaafiPay credentials (global admin subscription billing). */
export async function getPlatformWaafiPayCredentials(): Promise<WaafiPayCredentials | null> {
  const row = await prisma.platformIntegrationSettings.findFirst();
  if (
    !row?.waafiEnabled ||
    !row.apiKeyEncrypted ||
    !row.merchantUid ||
    !row.apiUserId
  ) {
    return null;
  }

  return {
    merchantUid: row.merchantUid,
    apiUserId: row.apiUserId,
    apiKey: decryptSmsSecret(row.apiKeyEncrypted),
    environment: row.environment,
    apiUrl: row.apiUrl ?? undefined,
  };
}

export const initiatePlatformPurchase = async (
  params: InitiatePurchaseParams,
): Promise<WaafiPayResponse> => {
  const { amount, phone, referenceId, description, currency } = params;

  if (!amount || amount <= 0) throw new Error("Amount must be greater than 0");
  if (!phone) throw new Error("Phone number is required");
  if (!referenceId) throw new Error("Reference ID is required");

  const creds = await getPlatformWaafiPayCredentials();
  if (!creds) {
    throw new Error(
      "Platform WaafiPay is not configured. Add credentials in Global Settings → Integrations.",
    );
  }

  const phoneNumber = normalizeWaafiPhoneNumber(phone);
  const apiUrl = resolveWaafiPayApiUrl(creds);
  const requestId = `${Date.now()}`;
  const invoiceId = `${Date.now()}${Math.floor(Math.random() * 100)}`;
  const payCurrency = currency ?? "USD";
  const payAmount = truncateWaafiAmount(amount);

  const paymentBody = {
    schemaVersion: "1.0",
    requestId,
    timestamp: Date.now(),
    channelName: "WEB",
    serviceName: "API_PURCHASE",
    serviceParams: {
      merchantUid: creds.merchantUid,
      apiUserId: creds.apiUserId,
      apiKey: creds.apiKey,
      paymentMethod: "MWALLET_ACCOUNT",
      payerInfo: { accountNo: phoneNumber },
      transactionInfo: {
        referenceId,
        invoiceId,
        amount: payAmount,
        currency: payCurrency,
        description,
      },
    },
  };

  Logger.info(
    `Initiating platform WaafiPay purchase: ${referenceId}, Amount: ${amount} ${payCurrency}`,
  );

  const data = await askWaafi(apiUrl, paymentBody, WAAFI_TIME_LIMIT_MS.purchase, "Payment processing failed");
  Logger.info(`Platform WaafiPay response for ${referenceId}:`, data);
  return data;
};

/** Verify merchant credentials against WaafiPay (API_GETSERVICES). */
export async function verifyWaafiPayCredentials(
  creds: WaafiPayCredentials,
): Promise<{ ok: boolean; message: string }> {
  const apiUrl = resolveWaafiPayApiUrl(creds);
  const body = {
    schemaVersion: "1.0",
    requestId: `${Date.now()}`,
    timestamp: Date.now(),
    channelName: "WEB",
    serviceName: "API_GETSERVICES",
    serviceParams: {
      merchantUid: creds.merchantUid,
      apiUserId: creds.apiUserId,
      apiKey: creds.apiKey,
    },
  };

  const data = await askWaafi(apiUrl, body, WAAFI_TIME_LIMIT_MS.verify, "WaafiPay could not check the credentials");

  if (data.responseCode?.startsWith("53")) {
    throw new Error(getErrorMessage(data));
  }

  return {
    ok: true,
    message: data.responseMsg || "WaafiPay credentials verified",
  };
}

export const initiatePurchase = async (
  params: InitiatePurchaseParams,
): Promise<WaafiPayResponse> => {
  try {
    const { companyId, amount, phone, referenceId, description, currency } =
      params;

    if (!amount || amount <= 0) {
      throw new Error("Amount must be greater than 0");
    }
    if (!phone) throw new Error("Phone number is required");
    if (!referenceId) throw new Error("Reference ID is required");

    const creds = await getCompanyWaafiPayCredentials(companyId);
    if (!creds) {
      throw new Error(
        "WaafiPay is not configured for this company. Add credentials in Settings → Integrations.",
      );
    }

    const settings = await prisma.companyWaafiPaySettings.findUnique({
      where: { companyId },
    });

    const phoneNumber = normalizeWaafiPhoneNumber(phone);
    const apiUrl = resolveWaafiPayApiUrl(creds);
    const requestId = `${Date.now()}`;
    const invoiceId = `${Date.now()}${Math.floor(Math.random() * 100)}`;
    const payCurrency =
      currency ?? settings?.defaultCurrency ?? "USD";
    const payAmount = truncateWaafiAmount(amount);

    const paymentBody = {
      schemaVersion: "1.0",
      requestId,
      timestamp: Date.now(),
      channelName: "WEB",
      serviceName: "API_PURCHASE",
      serviceParams: {
        merchantUid: creds.merchantUid,
        apiUserId: creds.apiUserId,
        apiKey: creds.apiKey,
        paymentMethod: "MWALLET_ACCOUNT",
        payerInfo: {
          accountNo: phoneNumber,
        },
        transactionInfo: {
          referenceId,
          invoiceId,
          amount: payAmount,
          currency: payCurrency,
          description,
        },
      },
    };

    Logger.info(
      `Initiating WaafiPay purchase for company ${companyId}: ${referenceId}, Amount: ${amount} ${payCurrency}`,
    );

    const data = await askWaafi(apiUrl, paymentBody, WAAFI_TIME_LIMIT_MS.purchase, "Payment processing failed");
    Logger.info(`WaafiPay response for ${referenceId}:`, data);

    const hasError =
      data.responseCode &&
      (data.responseCode.startsWith("5") ||
        (data.errorCode && data.errorCode !== "0"));

    if (hasError) {
      Logger.error("WaafiPay Error Details:", {
        responseCode: data.responseCode,
        errorCode: data.errorCode,
        responseMsg: data.responseMsg,
        apiUrl,
        companyId,
      });
    }

    return data;
  } catch (error: unknown) {
    Logger.error("WaafiPay initiatePurchase error:", error);
    throw error;
  }
};

/** Extract WaafiPay purchase transactionId from API or webhook raw responses. */
export function extractWaafiTransactionId(
  rawResponse: unknown,
): string | undefined {
  if (!rawResponse || typeof rawResponse !== "object") return undefined;

  const r = rawResponse as Record<string, unknown>;
  const params = r.params as Record<string, unknown> | undefined;

  if (params?.transactionId != null) {
    const id = String(params.transactionId).trim();
    if (id) return id;
  }

  const mapped = r.mapped as Record<string, unknown> | undefined;
  if (mapped) {
    const fromMapped = extractWaafiTransactionId(mapped);
    if (fromMapped) return fromMapped;
  }

  const webhook = r.webhook as
    | { payment?: { transaction_id?: string } }
    | undefined;
  const webhookTxId = webhook?.payment?.transaction_id?.trim();
  if (webhookTxId) return webhookTxId;

  return undefined;
}

/** Reverse a completed API_PURCHASE via API_REVERSAL (within 24h, unsettled). */
export async function reversePurchase(params: {
  companyId: string;
  transactionId: string;
  description?: string;
}): Promise<WaafiPayResponse> {
  const { companyId, transactionId, description } = params;

  if (!transactionId?.trim()) {
    throw new Error("WaafiPay transaction ID is required for refund");
  }

  const creds = await getCompanyWaafiPayCredentials(companyId);
  if (!creds) {
    throw new Error(
      "WaafiPay is not configured for this company. Add credentials in Settings → Integrations.",
    );
  }

  const apiUrl = resolveWaafiPayApiUrl(creds);
  const requestId = `${Date.now()}`;

  const body = {
    schemaVersion: "1.0",
    requestId,
    timestamp: Date.now(),
    channelName: "WEB",
    serviceName: "API_REVERSAL",
    serviceParams: {
      merchantUid: creds.merchantUid,
      apiUserId: creds.apiUserId,
      apiKey: creds.apiKey,
      transactionId: transactionId.trim(),
      description: description ?? "Refund",
    },
  };

  Logger.info(
    `Initiating WaafiPay reversal for company ${companyId}: transactionId=${transactionId}`,
  );

  try {
    const data = await askWaafi(apiUrl, body, WAAFI_TIME_LIMIT_MS.reversal, "Refund processing failed");
    Logger.info(`WaafiPay reversal response for ${transactionId}:`, data);
    return data;
  } catch (error: unknown) {
    Logger.error("WaafiPay reversePurchase error:", error);
    throw error;
  }
}

export const verifyPayment = async (_referenceId: string): Promise<WaafiPayResponse> => {
  throw new Error(
    "Payment verification endpoint not yet implemented. Relying on webhook callbacks.",
  );
};

/**
 * An attempt or a refund older than this with no answer from WaafiPay has an unknown outcome: the call that sent it has
 * certainly stopped waiting. Longer than a purchase's wait, with room for two servers' clocks.
 */
export const WAAFI_STALE_PROCESSING_MS = WAAFI_TIME_LIMIT_MS.purchase + WAAFI_CLOCK_ROOM_MS;

/**
 * The database's clock. Age is judged by this one clock, so two servers whose clocks differ judge an attempt alike.
 */
export async function databaseNow(): Promise<Date> {
  if (usePostgres) {
    const sql = prisma as unknown as { $queryRawUnsafe: <T>(query: string) => Promise<T> };
    const [row] = await sql.$queryRawUnsafe<Array<{ now: Date }>>("SELECT now() AS now");
    return new Date(row.now);
  }
  // Prisma hands the command's answer back as extended JSON: { $date: ... }. Anything it cannot read is an error, never
  // a silent "now" of this server, whose clock is the one this exists not to trust.
  const hello = (await prisma.$runCommandRaw({ hello: 1 })) as { localTime?: { $date: string | number } | Date | string };
  const at = hello.localTime;
  const now = new Date(at instanceof Date ? at.getTime() : typeof at === "object" && at ? at.$date : (at as string));
  if (Number.isNaN(now.getTime())) throw new Error(`The database did not say what time it is: ${JSON.stringify(at)}`);
  return now;
}

/** Older than WAAFI_STALE_PROCESSING_MS by the database's clock (databaseNow). */
export const isWaafiStale = (since: Date, now: Date): boolean => now.getTime() - since.getTime() > WAAFI_STALE_PROCESSING_MS;

export const WAAFI_USER_ACTION_FAILURE_CODES = [
  "5306",
  "5309",
  "5310",
] as const;

export const WAAFI_CONFIG_ERROR_CODES = [
  "5301",
  "5302",
  "5303",
  "5304",
  "5305",
] as const;

/** Synchronous WaafiPay API errors (50xx routing/validation, 52xx payment, 53xx config). */
export function isWaafiFailureCode(responseCode: string): boolean {
  if (!responseCode || responseCode === "2001") return false;
  return (
    responseCode.startsWith("50") ||
    responseCode.startsWith("52") ||
    responseCode.startsWith("53")
  );
}

/** A code that says the request was refused. 5309 is WaafiPay's own "timed out", which says nothing of the outcome. */
export function isWaafiRefusalCode(responseCode: string): boolean {
  return isWaafiFailureCode(responseCode) && responseCode !== "5309";
}

export function isWaafiUserActionFailure(responseCode: string): boolean {
  return (WAAFI_USER_ACTION_FAILURE_CODES as readonly string[]).includes(
    responseCode,
  );
}

export function resolveFailedWaafiStatus(
  responseCode: string,
): "FAILED" | "CANCELLED" {
  if (responseCode === "5309" || isWaafiUserActionFailure(responseCode)) {
    return "CANCELLED";
  }
  return "FAILED";
}

/** Normalize WaafiPay payment state for comparison (APPROVED, approved, forApproval, etc.). */
export function normalizeWaafiPaymentState(state?: string): string {
  return state?.trim().toUpperCase().replace(/[\s_-]/g, "") ?? "";
}

/** Extract payment state from API, legacy callback, or webhook-wrapped raw responses. */
export function extractWaafiPaymentState(
  response: WaafiPayResponse | Record<string, unknown> | null | undefined,
): string | undefined {
  if (!response || typeof response !== "object") return undefined;

  const r = response as Record<string, unknown>;
  const params = r.params as Record<string, unknown> | undefined;

  if (typeof params?.state === "string" && params.state.trim()) {
    return params.state.trim();
  }

  if (typeof r.state === "string" && r.state.trim()) {
    return r.state.trim();
  }

  const mapped = r.mapped as Record<string, unknown> | undefined;
  if (mapped) {
    return extractWaafiPaymentState(mapped);
  }

  return undefined;
}

/** WaafiPay uses APPROVED (API_PURCHASE); HPP/webhook mapping uses SUCCESS. */
export function isWaafiPaymentCompletedState(state?: string): boolean {
  const normalized = normalizeWaafiPaymentState(state);
  return normalized === "SUCCESS" || normalized === "APPROVED";
}

/** States that mean the customer still needs to act on their phone. */
export function isWaafiPaymentAwaitingApprovalState(state?: string): boolean {
  const normalized = normalizeWaafiPaymentState(state);
  return (
    normalized === "FORAPPROVAL" ||
    normalized === "PENDING" ||
    normalized === "APPROVALWAIT" ||
    normalized === "WAITINGAPPROVAL"
  );
}

export const mapResponseCodeToStatus = (
  responseCode: string,
  state?: string,
): "COMPLETED" | "FAILED" | "PENDING" | "PROCESSING" | "CANCELLED" => {
  if (responseCode === "2001") {
    if (isWaafiPaymentCompletedState(state)) return "COMPLETED";
    if (isWaafiPaymentAwaitingApprovalState(state)) return "PROCESSING";
    return "PROCESSING";
  }
  if (isWaafiUserActionFailure(responseCode)) return "CANCELLED";
  if (isWaafiFailureCode(responseCode)) return "FAILED";
  return "PROCESSING";
};

export const isPaymentSuccessful = (response: WaafiPayResponse): boolean => {
  if (response.responseCode !== "2001") return false;
  return isWaafiPaymentCompletedState(extractWaafiPaymentState(response));
};

export type WaafiMessageContext = {
  responseMsg?: string;
  errorCode?: string;
  paramsDescription?: string;
};

export const WAAFI_NO_PAYMENT_ROUTE_MESSAGE =
  "No payment route found for this mobile number. The customer may not have a Waafi/EVC/ZAAD wallet, or the number is incorrect.";

const WAAFI_USER_FRIENDLY_MESSAGES: Record<string, string> = {
  "5027": WAAFI_NO_PAYMENT_ROUTE_MESSAGE,
  "5301": "Configuration error — contact admin",
  "5302": "Configuration error — contact admin",
  "5303": "Configuration error — contact admin",
  "5304": "Configuration error — contact admin",
  "5305": "Configuration error — contact admin",
  "5306": "Customer cancelled the payment",
  "5309": "Payment timed out (5 minutes)",
  "5310": "Customer declined the payment",
};

const WAAFI_ERROR_CODE_MESSAGES: Record<string, string> = {
  E10105: WAAFI_NO_PAYMENT_ROUTE_MESSAGE,
  E10205:
    "Insufficient balance — the customer's wallet does not have enough funds",
};

const WAAFI_TEXT_FAILURE_PATTERNS: Array<{
  test: RegExp;
  message: string;
}> = [
  {
    test: /nambarka\s+sirta\s+ah\s+waa\s+khalad/i,
    message: "Incorrect PIN — the customer entered the wrong PIN",
  },
  {
    test: /haraaga\s+xisaabtaadu\s+kuguma\s+filna/i,
    message:
      "Insufficient balance — the customer's wallet does not have enough funds",
  },
  {
    test: /insufficient\s+balance|not\s+enough\s+funds/i,
    message:
      "Insufficient balance — the customer's wallet does not have enough funds",
  },
  {
    test: /wrong\s+pin|incorrect\s+pin|invalid\s+pin/i,
    message: "Incorrect PIN — the customer entered the wrong PIN",
  },
];

function normalizeWaafiMessageInput(
  input?: string | WaafiMessageContext,
): WaafiMessageContext {
  if (typeof input === "string") return { responseMsg: input };
  return input ?? {};
}

function sanitizeWaafiDescription(text: string): string {
  let sanitized = text.trim();
  const paymentFailedMatch = sanitized.match(/^payment\s+failed\s*\((.+)\)\s*$/i);
  if (paymentFailedMatch) sanitized = paymentFailedMatch[1].trim();
  return sanitized
    .replace(/\s*,\s*haraagaagu\s+waa:\s*\)?\s*$/i, "")
    .trim();
}

function resolveGenericPaymentFailureMessage(
  ctx: WaafiMessageContext,
): string {
  if (ctx.errorCode && WAAFI_ERROR_CODE_MESSAGES[ctx.errorCode]) {
    return WAAFI_ERROR_CODE_MESSAGES[ctx.errorCode];
  }

  const combined = [ctx.responseMsg, ctx.paramsDescription]
    .filter((part) => part?.trim())
    .join(" ");

  for (const pattern of WAAFI_TEXT_FAILURE_PATTERNS) {
    if (pattern.test.test(combined)) return pattern.message;
  }

  const raw = ctx.responseMsg?.trim() || ctx.paramsDescription?.trim();
  if (raw) {
    const sanitized = sanitizeWaafiDescription(raw);
    if (sanitized && !/^payment\s+failed$/i.test(sanitized)) {
      return `Payment failed — ${sanitized}`;
    }
  }

  return "Payment could not be completed";
}

export function waafiMessageContextFromResponse(
  response: WaafiPayResponse,
): WaafiMessageContext {
  const paramsDescription =
    typeof response.params?.description === "string"
      ? response.params.description
      : undefined;

  return {
    responseMsg: response.responseMsg,
    errorCode: response.errorCode,
    paramsDescription,
  };
}

export function getUserFriendlyWaafiMessage(
  responseCode: string,
  input?: string | WaafiMessageContext,
): string {
  const ctx = normalizeWaafiMessageInput(input);

  if (responseCode === "5027" || ctx.errorCode === "E10105") {
    return WAAFI_NO_PAYMENT_ROUTE_MESSAGE;
  }

  if (responseCode === "5206") {
    return resolveGenericPaymentFailureMessage(ctx);
  }

  if (WAAFI_USER_FRIENDLY_MESSAGES[responseCode]) {
    return WAAFI_USER_FRIENDLY_MESSAGES[responseCode];
  }
  if (ctx.responseMsg?.trim()) return ctx.responseMsg.trim();
  return getErrorMessage({ responseCode, params: {} });
}

export const getErrorMessage = (response: WaafiPayResponse): string => {
  if (response.responseCode === "5206") {
    return resolveGenericPaymentFailureMessage(
      waafiMessageContextFromResponse(response),
    );
  }

  const friendly = WAAFI_USER_FRIENDLY_MESSAGES[response.responseCode];
  if (friendly) return friendly;
  if (response.responseMsg) return response.responseMsg;

  const errorCodeMap: Record<string, string> = {
    "5301": "Invalid API credentials",
    "5302": "Invalid token",
    "5303": "Invalid result token",
    "5304": "Transaction reference mismatch",
    "5305": "Request ID mismatch",
    "5306": "User cancelled the transaction",
    "5307": "Token expired",
    "5308": "Service not enabled for merchant",
    "5309": "Transaction timeout",
    "5310": "Customer rejected payment",
  };

  return errorCodeMap[response.responseCode] || "Payment processing failed";
};
