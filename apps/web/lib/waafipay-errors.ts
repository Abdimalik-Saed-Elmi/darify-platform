export type WaafiPayOutcomeKey =

  | "declined"

  | "cancelled"

  | "timeout"

  | "wrong_pin"

  | "insufficient_balance"

  | "invalid_account"

  | "config_error"

  | "failed";



export const WAAFI_NO_PAYMENT_ROUTE_MESSAGE =

  "No payment route found for this mobile number. The customer may not have a Waafi/EVC/ZAAD wallet, or the number is incorrect.";



export type WaafiMessageContext = {

  responseMsg?: string;

  errorCode?: string;

  paramsDescription?: string;

};



const WAAFI_USER_MESSAGES: Record<string, string> = {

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



/** Synchronous WaafiPay API errors (50xx, 52xx, 53xx). 2001 is success/pending. */
export function isWaafiFailureResponseCode(responseCode?: string): boolean {

  if (!responseCode || responseCode === "2001") return false;

  return (

    responseCode.startsWith("50") ||

    responseCode.startsWith("52") ||

    responseCode.startsWith("53")

  );

}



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



export function getWaafiFriendlyMessage(

  responseCode?: string,

  input?: string | WaafiMessageContext,

): string {

  const ctx = normalizeWaafiMessageInput(input);



  if (responseCode === "5027" || ctx.errorCode === "E10105") {

    return WAAFI_NO_PAYMENT_ROUTE_MESSAGE;

  }



  if (responseCode === "5206") {

    return resolveGenericPaymentFailureMessage(ctx);

  }



  if (responseCode && WAAFI_USER_MESSAGES[responseCode]) {

    return WAAFI_USER_MESSAGES[responseCode];

  }

  if (ctx.responseMsg?.trim()) return ctx.responseMsg.trim();

  return "Payment could not be completed";

}



function resolve5206Outcome(ctx: WaafiMessageContext): WaafiPayOutcomeKey {

  const message = resolveGenericPaymentFailureMessage(ctx);

  if (message.startsWith("Insufficient balance")) return "insufficient_balance";

  if (message.startsWith("Incorrect PIN")) return "wrong_pin";

  return "failed";

}



export function resolveWaafiOutcome(input: {

  status: string;

  responseCode?: string;

  responseMsg?: string;

  errorCode?: string;

  paramsDescription?: string;

}): WaafiPayOutcomeKey | null {

  const { status, responseCode = "" } = input;



  if (status === "COMPLETED") return null;



  if (responseCode === "5027" || input.errorCode === "E10105") {

    return "invalid_account";

  }

  if (responseCode === "5310") return "declined";

  if (responseCode === "5306" || status === "CANCELLED") return "cancelled";

  if (responseCode === "5309") return "timeout";

  if (responseCode === "5206") {

    return resolve5206Outcome({

      responseMsg: input.responseMsg,

      errorCode: input.errorCode,

      paramsDescription: input.paramsDescription,

    });

  }

  if (/^530[1-5]$/.test(responseCode)) return "config_error";



  if (isWaafiFailureResponseCode(responseCode)) return "failed";



  if (status === "PENDING" || status === "PROCESSING") return null;

  if (status === "FAILED" || status === "CANCELLED") return "failed";



  return null;

}



export function isWaafiTerminalStatus(status: string): boolean {

  return status === "COMPLETED" || status === "FAILED" || status === "CANCELLED";

}



export type WaafiPaymentInProgressData = {

  referenceId: string;

  transactionId?: string;

  status?: string;

  phone?: string;

  amount?: number;

  /** Being checked with WaafiPay (OUTCOME_UNKNOWN): no new attempt is offered. */

  checking?: boolean;



  /** Round 3: false while WaafiPay has not answered the attempt; "Cancel & try again" is not offered then. */



  cancellable?: boolean;

};



function normalizeWaafiPaymentState(state?: string): string {

  return state?.trim().toUpperCase().replace(/[\s_-]/g, "") ?? "";

}



export function extractWaafiPaymentState(

  rawResponse?: Record<string, unknown> | null,

): string | undefined {

  if (!rawResponse || typeof rawResponse !== "object") return undefined;



  const params = rawResponse.params as Record<string, unknown> | undefined;

  if (typeof params?.state === "string" && params.state.trim()) {

    return params.state.trim();

  }



  if (typeof rawResponse.state === "string" && rawResponse.state.trim()) {

    return rawResponse.state.trim();

  }



  const mapped = rawResponse.mapped as Record<string, unknown> | undefined;

  if (mapped) return extractWaafiPaymentState(mapped);



  return undefined;

}



export function isWaafiPaymentCompletedState(state?: string): boolean {

  const normalized = normalizeWaafiPaymentState(state);

  return normalized === "SUCCESS" || normalized === "APPROVED";

}



export function isWaafiPaymentSuccessful(input: {

  status?: string;

  responseCode?: string;

  rawResponse?: Record<string, unknown> | null;

}): boolean {

  if (input.status === "COMPLETED") return true;

  if (input.responseCode !== "2001") return false;

  return isWaafiPaymentCompletedState(extractWaafiPaymentState(input.rawResponse));

}

/** Round 2: the API's codes for an outcome being checked with WaafiPay, in plain words. */

export const WAAFI_CHECKING_MESSAGE =

  "We are checking this payment with WaafiPay. Do not pay again.";



export const WAAFI_CHECKING_CODES: Record<string, string> = {

  OUTCOME_UNKNOWN: WAAFI_CHECKING_MESSAGE,

  REFUND_IN_PROGRESS:

    "A refund of this payment is already on its way to WaafiPay. Wait for its answer; do not refund again.",

  NOT_ANSWERED_YET:



    "WaafiPay has not answered this payment yet, so it cannot be cancelled. Wait for its answer, and do not pay again.",



  REFUND_OUTCOME_UNKNOWN:

    "We are checking this refund with WaafiPay. Do not refund again or record it by hand.",

};



/** The plain words for an API code, if it is one of the checking codes. */

export function waafiCheckingMessage(code?: string): string | undefined {

  return code ? WAAFI_CHECKING_CODES[code] : undefined;

}
