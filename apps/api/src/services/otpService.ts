import bcrypt from 'bcryptjs';

const OTP_LENGTH = 6;
const OTP_EXPIRATION_MINUTES = 10;
const MAX_VERIFICATION_ATTEMPTS = 5;
const OTP_RATE_LIMIT_WINDOW_MINUTES = 15;
const MAX_OTP_REQUESTS_PER_WINDOW = 3;

export type OTPPurpose = 'login' | 'password_reset';

type OTPRecord = {
  id: string;
  email: string;
  purpose: OTPPurpose;
  otp: string;
  expiresAt: Date;
  userId: string | null;
  isUsed: boolean;
  attempts: number;
  createdAt: Date;
};

const otpStore: OTPRecord[] = [];

const now = () => new Date();

const cleanupStore = () => {
  const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000);
  for (let i = otpStore.length - 1; i >= 0; i -= 1) {
    const item = otpStore[i];
    if (item.expiresAt < now() || (item.isUsed && item.createdAt < cutoff)) {
      otpStore.splice(i, 1);
    }
  }
};

const createId = () => `${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;

export function generateOTP(): string {
  const min = 10 ** (OTP_LENGTH - 1);
  const max = 10 ** OTP_LENGTH - 1;
  return Math.floor(min + Math.random() * (max - min + 1)).toString();
}

export async function hashOTP(otp: string): Promise<string> {
  return bcrypt.hash(otp, 10);
}

export async function verifyOTP(otp: string, hashedOTP: string): Promise<boolean> {
  return bcrypt.compare(otp, hashedOTP);
}

export async function checkOTPRateLimit(
  email: string,
  purpose: OTPPurpose = 'login',
): Promise<{ allowed: boolean; retryAfter?: number }> {
  cleanupStore();
  const windowStart = new Date(Date.now() - OTP_RATE_LIMIT_WINDOW_MINUTES * 60 * 1000);

  const recentOTPs = otpStore
    .filter(
      (item) =>
        item.email === email &&
        item.purpose === purpose &&
        item.createdAt >= windowStart,
    )
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());

  if (recentOTPs.length >= MAX_OTP_REQUESTS_PER_WINDOW) {
    const oldest = recentOTPs[0];
    const retryAfter = Math.ceil(
      (oldest.createdAt.getTime() + OTP_RATE_LIMIT_WINDOW_MINUTES * 60 * 1000 - Date.now()) / 1000,
    );
    return { allowed: false, retryAfter: Math.max(0, retryAfter) };
  }

  return { allowed: true };
}

export async function createOTP(
  email: string,
  userId?: string,
  purpose: OTPPurpose = 'login',
): Promise<{ otp: string; expiresAt: Date }> {
  const rateLimitCheck = await checkOTPRateLimit(email, purpose);
  if (!rateLimitCheck.allowed) {
    throw new Error(
      `OTP_RATE_LIMIT_EXCEEDED:${rateLimitCheck.retryAfter || OTP_RATE_LIMIT_WINDOW_MINUTES * 60}`,
    );
  }

  const otp = generateOTP();
  const hashedOTP = await hashOTP(otp);
  const expiresAt = new Date(Date.now() + OTP_EXPIRATION_MINUTES * 60 * 1000);

  for (const item of otpStore) {
    if (
      item.email === email &&
      item.purpose === purpose &&
      !item.isUsed &&
      item.expiresAt > now()
    ) {
      item.isUsed = true;
    }
  }

  otpStore.push({
    id: createId(),
    email,
    purpose,
    otp: hashedOTP,
    expiresAt,
    userId: userId || null,
    isUsed: false,
    attempts: 0,
    createdAt: now(),
  });

  return { otp, expiresAt };
}

export async function validateOTP(
  email: string,
  otp: string,
  purpose: OTPPurpose = 'login',
): Promise<{
  valid: boolean;
  error?: string;
  loginOTP?: OTPRecord;
}> {
  cleanupStore();

  const loginOTP = otpStore
    .filter((item) => item.email === email && item.purpose === purpose && !item.isUsed)
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0];

  if (!loginOTP) {
    return { valid: false, error: 'OTP not found or already used' };
  }

  if (now() > loginOTP.expiresAt) {
    return { valid: false, error: 'OTP has expired' };
  }

  if (loginOTP.attempts >= MAX_VERIFICATION_ATTEMPTS) {
    return {
      valid: false,
      error: 'Maximum verification attempts exceeded. Please request a new OTP.',
    };
  }

  const isValid = await verifyOTP(otp, loginOTP.otp);
  loginOTP.attempts += 1;

  if (!isValid) {
    const remainingAttempts = MAX_VERIFICATION_ATTEMPTS - loginOTP.attempts;
    return {
      valid: false,
      error: `Invalid OTP. ${
        remainingAttempts > 0
          ? `${remainingAttempts} attempt${remainingAttempts !== 1 ? 's' : ''} remaining.`
          : 'Please request a new OTP.'
      }`,
    };
  }

  return { valid: true, loginOTP };
}

export async function markOTPAsUsed(otpId: string): Promise<void> {
  const item = otpStore.find((record) => record.id === otpId);
  if (item) {
    item.isUsed = true;
  }
}

export async function cleanupExpiredOTPs(): Promise<number> {
  const before = otpStore.length;
  cleanupStore();
  return before - otpStore.length;
}
