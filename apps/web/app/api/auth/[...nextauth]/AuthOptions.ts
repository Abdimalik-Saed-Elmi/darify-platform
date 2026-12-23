import { CredentialsSignin, type NextAuthConfig } from "next-auth";
import Credentials from "next-auth/providers/credentials";
import { API_URL } from "../../../../lib/config";
import { visitorAddressHeader } from "../../../../lib/visitor-address";
import { User } from "../../../types/global";
import { cookies } from "next/headers";

// Session duration (2 hours)
const SESSION_DURATION = 2 * 60 * 60;
const COOKIE_BUFFER = 30; // 30s buffer

// Helper function to format retry after time
function formatRetryAfter(seconds: number): string {
  if (seconds < 60) {
    return `${seconds} second${seconds !== 1 ? 's' : ''}`;
  } else if (seconds < 3600) {
    const minutes = Math.ceil(seconds / 60);
    return `${minutes} minute${minutes !== 1 ? 's' : ''}`;
  } else {
    const hours = Math.ceil(seconds / 3600);
    return `${hours} hour${hours !== 1 ? 's' : ''}`;
  }
}

/**
 * A step of the authenticator app, told to the sign-in page by its code (`result.code` of signIn):
 *   app-code-required       the password is right; the login signs in with the code from its app
 *   app-code-wrong          the code or recovery code is not right (it counts toward the lock)
 *   app-enrolment:<token>   the password is right; the login (an administrator) must set an app up first.
 *                           The token may only set the app up, for 15 minutes; nothing else accepts it.
 *   app-unavailable         the server cannot keep an app secret (its SMS_CREDENTIALS_KEY is not set)
 */
class AppStep extends CredentialsSignin {
  constructor(code: string) {
    super();
    this.code = code;
  }
}

/** The sign-in a finished app set-up gave: its token, checked by asking the server who it is. */
async function signInWithToken(sessionToken: string) {
  const response = await fetch(`${API_URL}/api/v1/auth/profile`, {
    headers: { Authorization: `Bearer ${sessionToken}` },
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data?.success || !data.data?.user) return null;
  const cookieStore = await cookies();
  cookieStore.set({
    name: "auth_token",
    value: sessionToken,
    httpOnly: true,
    path: "/",
    expires: new Date(Date.now() + (SESSION_DURATION + COOKIE_BUFFER) * 1000),
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
  });
  return { ...data.data.user, accessToken: sessionToken } as User & { accessToken: string };
}

declare module "next-auth" {
  interface Session {
    user: User & { emailVerified?: Date | null };
    accessToken?: string;
  }

  interface User {
    id: string;
    name: string;
    email: string;
    role: import("../../../types/global").Role;
    isActive: boolean;
    companyId?: string;
    buildingIds?: string[];
    buildingId?: string;
    branchId?: string;
    company?: {
      id: string;
      companyName: string;
      type: string;
      isActive: boolean;
      logo?: string;
      logoUrl?: string;
      updatedAt?: string;
      themeColors?: {
        primary: string;
        secondary: string;
      };
    };
    building?: {
      id: string;
      name: string;
      city?: string;
      country?: string;
    };
    branch?: {
      id: string;
      name: string;
      city?: string;
      country?: string;
    };
    accessToken?: string;
    emailVerified?: Date | null;
    /** Set on a sign-in with a recovery code: how many of the login's recovery codes are left. */
    recoveryCodesLeft?: number;
  }
}

export const authConfig: NextAuthConfig = {
  providers: [
    Credentials({
      name: "Credentials",
      credentials: {
        email: { label: "Email", type: "text", placeholder: "email@site.com" },
        password: {
          label: "Password",
          type: "password",
          placeholder: "password",
        },
        domain: { label: "Domain", type: "text", placeholder: "company.com" },
        otp: { label: "OTP", type: "text", placeholder: "123456" },
        appCode: { label: "Code from the authenticator app", type: "text" },
        recoveryCode: { label: "Recovery code", type: "text" },
        sessionToken: { label: "Sign-in token", type: "text" },
      },
      async authorize(credentials, req) {
        const startTime = Date.now(); // Performance tracking
        
        try {
          if (typeof credentials?.sessionToken === "string" && credentials.sessionToken) {
            return await signInWithToken(credentials.sessionToken);
          }
          if (!credentials?.email || !credentials?.password) {
            return null;
          }

          // Get the current domain from the request headers or URL
          let currentDomain = 'skyport.so';
          
          if (req) {
            const host = req.headers?.get('host') || req.headers?.get('x-forwarded-host');
            if (host) {
              currentDomain = host.replace(/^www\./, ''); // Remove www prefix
            }
          }
          
          // Fallback to credentials domain if provided
          if (credentials.domain && typeof credentials.domain === 'string') {
            currentDomain = credentials.domain;
          }

          // Check if OTP is provided - if yes, verify OTP; if no, send OTP
          if (credentials.otp) {
            // OTP provided - verify and complete login
            let response;
            let data;
            
            try {
              response = await fetch(`${API_URL}/api/v1/auth/verify-otp`, {
                method: "POST",
                headers: {
                  "Content-Type": "application/json",
                  ...visitorAddressHeader(req?.headers),
                },
                credentials: 'include',
                body: JSON.stringify({
                  email: credentials.email,
                  otp: credentials.otp,
                  domain: currentDomain,
                  rememberMe: false, // Can be added to credentials if needed
                }),
              });

              data = await response.json();
            } catch (fetchError: any) {
              // Handle connection errors
              if (fetchError.code === 'ECONNREFUSED' || fetchError.cause?.code === 'ECONNREFUSED') {
                console.error(`[Auth Error] Status: 503, Message: Cannot connect to API server at ${API_URL}`);
                throw new Error(`Cannot connect to API server. Please ensure the backend server is running on ${API_URL}`);
              }
              throw fetchError;
            }

            if (!response.ok || !data.success) {
              // Handle rate limiting errors
              if (response.status === 429 || data.code === 'RATE_LIMIT_EXCEEDED') {
                const retryAfter = data.retryAfter || 900;
                const maxAttempts = data.maxAttempts || 10;
                const windowMinutes = data.windowMinutes || 15;
                
                const rateLimitData = {
                  type: 'RATE_LIMIT_EXCEEDED',
                  retryAfter: typeof retryAfter === 'number' ? retryAfter : 900,
                  retryAfterFormatted: typeof retryAfter === 'number' 
                    ? formatRetryAfter(retryAfter) 
                    : retryAfter,
                  maxAttempts,
                  windowMinutes,
                };
                
                // Create a custom error that preserves rate limit data
                // Auth.js v5 sanitizes error messages, so we'll use both message and a custom property
                const errorMessage = `RATE_LIMIT:${JSON.stringify(rateLimitData)}`;
                const rateLimitError = new Error(errorMessage);
                // Add rate limit data as a property that might be preserved
                (rateLimitError as any).rateLimitData = rateLimitData;
                (rateLimitError as any).code = 'RATE_LIMIT_EXCEEDED';
                throw rateLimitError;
              }
              
              // Handle OTP-specific errors
              if (data.code === 'INVALID_OTP') {
                throw new Error(`OTP_ERROR:${JSON.stringify({ code: 'INVALID_OTP', message: data.error || 'Invalid OTP' })}`);
              }
              
              throw new Error(data.error || "OTP verification failed");
            }

            const accessToken = data.data?.token || "";

            if (accessToken) {
              const expirationTime = new Date(
                Date.now() + (SESSION_DURATION + COOKIE_BUFFER) * 1000
              );

              const cookieStore = await cookies();
              cookieStore.set({
                name: "auth_token",
                value: accessToken,
                httpOnly: true,
                path: "/",
                expires: expirationTime,
                secure: process.env.NODE_ENV === "production",
                sameSite: "lax",
              });
            }

            // Performance logging (only in development)
            if (process.env.NODE_ENV === 'development') {
              const duration = Date.now() - startTime;
              console.log(`[NextAuth OTP Verification Performance] ${credentials.email}: ${duration}ms`);
            }

            return {
              ...data.data.user,
              accessToken,
            } as User & { accessToken: string };
          } else {
            // No OTP provided - send OTP via login endpoint
            let response;
            let data;
            
            try {
              response = await fetch(`${API_URL}/api/v1/auth/login`, {
                method: "POST",
                headers: {
                  "Content-Type": "application/json",
                  ...visitorAddressHeader(req?.headers),
                },
                credentials: 'include',
                body: JSON.stringify({
                  email: credentials.email,
                  password: credentials.password,
                  domain: currentDomain,
                  ...(typeof credentials.appCode === "string" && credentials.appCode && { appCode: credentials.appCode }),
                  ...(typeof credentials.recoveryCode === "string" && credentials.recoveryCode && { recoveryCode: credentials.recoveryCode }),
                }),
              });

              data = await response.json();
            } catch (fetchError: any) {
              // Handle connection errors
              if (fetchError.code === 'ECONNREFUSED' || fetchError.cause?.code === 'ECONNREFUSED') {
                console.error(`[Auth Error] Status: 503, Message: Cannot connect to API server at ${API_URL}`);
                throw new Error(`Cannot connect to API server. Please ensure the backend server is running on ${API_URL}`);
              }
              throw fetchError;
            }

            if (!response.ok || !data.success) {
              // Handle rate limiting errors
              if (response.status === 429 || data.code === 'RATE_LIMIT_EXCEEDED') {
                const retryAfter = data.retryAfter || 900;
                const maxAttempts = data.maxAttempts || 10;
                const windowMinutes = data.windowMinutes || 15;
                
                const rateLimitData = {
                  type: 'RATE_LIMIT_EXCEEDED',
                  retryAfter: typeof retryAfter === 'number' ? retryAfter : 900,
                  retryAfterFormatted: typeof retryAfter === 'number' 
                    ? formatRetryAfter(retryAfter) 
                    : retryAfter,
                  maxAttempts,
                  windowMinutes,
                };
                
                // Create a custom error that preserves rate limit data
                // Auth.js v5 sanitizes error messages, so we'll use both message and a custom property
                const errorMessage = `RATE_LIMIT:${JSON.stringify(rateLimitData)}`;
                const rateLimitError = new Error(errorMessage);
                // Add rate limit data as a property that might be preserved
                (rateLimitError as any).rateLimitData = rateLimitData;
                (rateLimitError as any).code = 'RATE_LIMIT_EXCEEDED';
                throw rateLimitError;
              }

              if (data.code === "INVALID_APP_CODE" || data.code === "INVALID_RECOVERY_CODE") throw new AppStep("app-code-wrong");
              if (data.code === "APP_KEY_MISSING") throw new AppStep("app-unavailable");

              throw new Error(data.error || "Authentication failed");
            }

            // The authenticator app: the password is right, and the code of the app is asked for, or the app is set up first.
            if (data.data?.appCodeRequired) throw new AppStep("app-code-required");
            if (data.data?.appEnrolmentRequired && typeof data.data.enrolmentToken === "string") {
              throw new AppStep(`app-enrolment:${data.data.enrolmentToken}`);
            }

            // Check if OTP was sent
            if (data.data?.otpSent) {
              // OTP sent - throw special error to indicate OTP is required
              // This is NOT a real error, just a way to signal NextAuth that OTP is needed
              const otpData = {
                type: 'OTP_REQUIRED',
                email: data.data.email,
                expiresAt: data.data.expiresAt,
                channel: data.data.channel ?? 'email',
                maskedDestination: data.data.maskedDestination ?? data.data.email,
              };
              
              const errorMessage = `OTP_REQUIRED:${JSON.stringify(otpData)}`;
              // Log as info, not error, since this is expected behavior
              if (process.env.NODE_ENV === 'development') {
                console.log('ℹ️ OTP required for login:', credentials.email);
              }
              throw new Error(errorMessage);
            }

            // Fallback: if no OTP flow, proceed with normal login (shouldn't happen with new flow)
            const accessToken = data.data?.token || "";

            if (accessToken) {
              const expirationTime = new Date(
                Date.now() + (SESSION_DURATION + COOKIE_BUFFER) * 1000
              );

              const cookieStore = await cookies();
              cookieStore.set({
                name: "auth_token",
                value: accessToken,
                httpOnly: true,
                path: "/",
                expires: expirationTime,
                secure: process.env.NODE_ENV === "production",
                sameSite: "lax",
              });
            }

            return {
              ...data.data.user,
              ...(typeof data.data?.recoveryCodesLeft === "number" && { recoveryCodesLeft: data.data.recoveryCodesLeft }),
              accessToken,
            } as User & { accessToken: string };
          }
        } catch (error: any) {
          // A step of the authenticator app: told to the sign-in page as it is.
          if (error instanceof CredentialsSignin) throw error;

          // Check if this is an expected OTP_REQUIRED signal (not a real error)
          if (error?.message && error.message.startsWith("OTP_REQUIRED:")) {
            // This is expected - just re-throw to signal NextAuth
            throw error;
          }
          
          // Log actual errors
          if (error?.message && (
            error.message.startsWith("RATE_LIMIT:") || 
            error.message.startsWith("OTP_ERROR:")
          )) {
            // These are also expected error types, but log them
            const status = (error as any)?.status || (error as any)?.statusCode || 'N/A';
            console.error(`[Auth Error] Status: ${status}, Message: ${error.message}`);
            throw error;
          }
          
          // Log unexpected errors
          if (error) {
            const status = (error as any)?.status || (error as any)?.statusCode || 'N/A';
            const message = error?.message || 'Unknown error';
            console.error(`[Auth Error] Status: ${status}, Message: ${message}`);
          }
          
          return null;
        }
      },
    }),
  ],
  callbacks: {
    authorized({ auth }) {
      return !!auth;
    },
    jwt: async ({ token, user, trigger, session }) => {
      if (user) {
        token.data = user;
        token.accessToken = (user as { accessToken?: string }).accessToken;
      }
      if (trigger === "update" && session) {
        const data = (token.data ?? {}) as {
          company?: Record<string, unknown>;
        };
        const payload = session as {
          company?: Record<string, unknown>;
          user?: { company?: Record<string, unknown> };
        };
        const incoming = payload.company ?? payload.user?.company;
        if (incoming) {
          data.company = { ...(data.company ?? {}), ...incoming };
          token.data = data;
        }
      }
      return token;
    },
    session: async ({ session, token }) => {
      if (token.data) {
        const userData = token.data as any;
        const c = userData.company;
        const buildingIds: string[] = Array.isArray(userData.buildingIds)
          ? userData.buildingIds.filter(Boolean)
          : [];
        const buildingId =
          buildingIds[0] ??
          userData.buildingId ??
          userData.branchId ??
          undefined;
        const branchId =
          userData.branchId ?? buildingId ?? undefined;
        const building = userData.building ?? userData.branch;
        const branch = userData.branch ?? userData.building;

        session.user = {
          ...(token.data as User),
          emailVerified: null,
          buildingIds,
          buildingId,
          branchId,
          building,
          branch,
          company: c
            ? {
                id: c.id,
                companyName: c.companyName ?? c.name ?? "",
                // Always "": see the note on `type` in app/types/global.d.ts. The field it carried is gone.
                type: "",
                isActive: c.isActive,
                logo: c.logoUrl ?? c.logo,
                logoUrl: c.logoUrl ?? c.logo,
                updatedAt: c.updatedAt,
                themeColors:
                  c.primaryColor && c.secondaryColor
                    ? {
                        primary: c.primaryColor,
                        secondary: c.secondaryColor,
                      }
                    : c.themeColors,
              }
            : undefined,
        };
        session.accessToken = token.accessToken as string | undefined;
      }
      return session;
    },
  },
  pages: {
    signIn: "/auth/sign-in",
  },
  session: {
    strategy: "jwt",
    maxAge: SESSION_DURATION, // 2h
  },
};
