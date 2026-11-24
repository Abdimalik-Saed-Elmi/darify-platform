import logger from "@/utils/logger";

const HORMUUD_BASE = (
  process.env.HORMUUD_API_BASE || "https://smsapi.hormuud.com"
).replace(/\/$/, "");

export type HormuudTokenResponse = {
  access_token?: string;
  expires_in?: number;
  token_type?: string;
};

export type HormuudSendResponse = {
  ResponseCode?: string;
  ResponseMessage?: string;
  Data?: {
    MessageID?: string;
    Description?: string;
    DeliveryCallBack?: string;
    Details?: Record<string, unknown>;
  };
};

export class HormuudApiError extends Error {
  readonly providerResponse?: HormuudSendResponse;
  readonly httpStatus?: number;

  constructor(
    message: string,
    providerResponse?: HormuudSendResponse,
    httpStatus?: number,
  ) {
    super(message);
    this.name = "HormuudApiError";
    this.providerResponse = providerResponse;
    this.httpStatus = httpStatus;
  }
}

type TokenCacheEntry = { token: string; expiresAtMs: number };
const tokenCache = new Map<string, TokenCacheEntry>();
const CACHE_SKEW_MS = 60_000;

function cacheKey(username: string, password: string): string {
  return `${username}\0${password}`;
}

export async function fetchHormuudToken(
  username: string,
  password: string,
): Promise<{ accessToken: string; expiresInSec?: number }> {
  const params = new URLSearchParams();
  params.set("grant_type", "password");
  params.set("username", username);
  params.set("password", password);

  const url = `${HORMUUD_BASE}/token`;
  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: params.toString(),
    signal: AbortSignal.timeout(25_000),
  });

  const text = await res.text();
  let json: HormuudTokenResponse = {};
  try {
    json = JSON.parse(text) as HormuudTokenResponse;
  } catch {
    logger.warn("Hormuud token non-JSON response", { status: res.status });
  }

  if (!res.ok || !json.access_token) {
    throw new Error(
      json && typeof json === "object" && "error" in json
        ? `Hormuud auth failed: ${String((json as { error?: string }).error)}`
        : `Hormuud auth failed (HTTP ${res.status})`,
    );
  }

  return {
    accessToken: json.access_token,
    expiresInSec:
      typeof json.expires_in === "number" ? json.expires_in : undefined,
  };
}

export async function getCachedHormuudToken(
  username: string,
  password: string,
): Promise<string> {
  const key = cacheKey(username, password);
  const now = Date.now();
  const hit = tokenCache.get(key);
  if (hit && hit.expiresAtMs > now) {
    return hit.token;
  }
  const { accessToken, expiresInSec } = await fetchHormuudToken(
    username,
    password,
  );
  const ttlMs =
    (expiresInSec ?? 3600) * 1000 - CACHE_SKEW_MS;
  tokenCache.set(key, {
    token: accessToken,
    expiresAtMs: now + Math.max(ttlMs, 30_000),
  });
  return accessToken;
}

/** Invalidate cached token after credential rotation or auth errors. */
export function invalidateHormuudTokenCache(username: string, password: string) {
  tokenCache.delete(cacheKey(username, password));
}

/**
 * Normalize MSISDN for Hormuud (digits only; Somalia-friendly defaults).
 */
export function normalizeSmsPhone(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  let d = trimmed.replace(/\D/g, "");
  if (!d || d.length < 8) return null;
  if (d.startsWith("252")) return d;
  if (d.startsWith("0")) return `252${d.slice(1)}`;
  if (d.length === 9 && d.startsWith("61")) return `252${d}`;
  return d;
}

/**
 * Hormuud expects local MSISDN (e.g. 61xxxxxxx), not international 252… prefix.
 */
export function formatHormuudMobile(normalized: string): string {
  const d = normalized.replace(/\D/g, "");
  if (d.startsWith("252")) return d.slice(3);
  if (d.startsWith("0")) return d.slice(1);
  return d;
}

export type SendHormuudSmsInput = {
  username: string;
  password: string;
  mobile: string;
  message: string;
  senderid: string;
  refid: string;
  validity?: number;
};

function buildHormuudSendPayload(input: SendHormuudSmsInput) {
  return {
    refid: input.refid,
    mobile: formatHormuudMobile(input.mobile),
    message: input.message,
    senderid: input.senderid,
    /** Required by Hormuud API — use -1 for auto */
    mType: -1,
    eType: -1,
    validity: input.validity ?? 0,
    delivery: 0,
    UDH: "",
  };
}

function describeHormuudFailure(
  json: HormuudSendResponse,
  httpStatus: number,
): string {
  const code = json.ResponseCode?.trim();
  const mapped = hormuudResponseMessage(code);
  const detail = json.Data?.Description?.trim();
  const rawMsg = json.ResponseMessage?.trim();
  const generic =
    !rawMsg ||
    rawMsg.toLowerCase() === "failed" ||
    rawMsg.toLowerCase() === "failed.";

  if (code && code !== "200") {
    if (mapped && !mapped.startsWith("Code ")) {
      if (!generic && rawMsg && !rawMsg.toLowerCase().includes("balance")) {
        return rawMsg.endsWith(".") ? rawMsg : `${rawMsg}.`;
      }
      return mapped;
    }
  }
  if (detail) return detail;
  if (!generic && rawMsg) return rawMsg;
  return `Hormuud send failed (code ${code || httpStatus})`;
}

export async function sendHormuudSms(
  input: SendHormuudSmsInput,
): Promise<HormuudSendResponse> {
  const token = await getCachedHormuudToken(input.username, input.password);
  const payload = buildHormuudSendPayload(input);

  const paths = ["/api/SendSMS", "/api/Outbound/SendSMS"];
  let lastErr: HormuudApiError | null = null;

  for (const path of paths) {
    const url = `${HORMUUD_BASE}${path}`;
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(45_000),
      });
      const text = await res.text();
      let json: HormuudSendResponse = {};
      try {
        json = JSON.parse(text) as HormuudSendResponse;
      } catch {
        lastErr = new HormuudApiError(
          `Hormuud invalid JSON (HTTP ${res.status})`,
          { ResponseMessage: text.slice(0, 500) },
          res.status,
        );
        continue;
      }
      if (json.ResponseCode === "200") {
        return json;
      }
      if (json.ResponseCode === "201") {
        invalidateHormuudTokenCache(input.username, input.password);
        lastErr = new HormuudApiError(
          describeHormuudFailure(json, res.status),
          json,
          res.status,
        );
        continue;
      }
      const errMsg = describeHormuudFailure(json, res.status);
      lastErr = new HormuudApiError(errMsg, json, res.status);
      logger.warn("Hormuud send rejected", {
        path,
        httpStatus: res.status,
        mobile: payload.mobile,
        senderid: payload.senderid,
        responseCode: json.ResponseCode,
        responseMessage: json.ResponseMessage,
        description: json.Data?.Description,
      });
      if (json.ResponseCode === "203" || json.ResponseCode === "204") {
        throw lastErr;
      }
    } catch (e) {
      if (e instanceof HormuudApiError) {
        lastErr = e;
      } else {
        lastErr = new HormuudApiError(
          e instanceof Error ? e.message : String(e),
        );
      }
    }
  }

  throw lastErr || new HormuudApiError("Hormuud SMS send failed");
}

export function hormuudResponseMessage(code?: string): string {
  switch (code) {
    case "200":
      return "SUCCESS";
    case "201":
      return "Authentication Failed";
    case "203":
      return "Invalid Sender ID";
    case "204":
      return "Zero Balance (Prepaid Account)";
    case "205":
      return "Insufficient Balance (Prepaid Account)";
    case "206":
      return "The allowed message parts are exceeded";
    case "207":
      return "Wrong mobile number";
    case "500":
      return "Unknown Error";
    default:
      return code ? `Code ${code}` : "Unknown";
  }
}
