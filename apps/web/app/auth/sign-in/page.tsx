"use client";
import { Suspense, useState, useEffect } from "react";
import { signIn } from "next-auth/react";
import { useRouter, useSearchParams } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import Link from "next/link";
import { Eye, EyeOff, Mail, Lock, ShieldCheck, Loader2 } from "lucide-react";
import { Label } from "@/components/ui/label";
import { AuthCard, AuthShell } from "./_components/AuthShell";
import {
  AuthAlert,
  AuthField,
  authInputClassName,
  authPrimaryButtonClassName,
} from "./_components/auth-ui";
import { cn } from "@/lib/utils";
import { safeCallbackUrl } from "@/lib/safe-callback-url";
import { AppCodeStep, AppEnrolmentStep } from "./_components/AppStepPanel";

function SignInPageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const [error, setError] = useState<string | null>(null);
  const [lockoutTime, setLockoutTime] = useState<number | null>(null);
  const [rateLimitInfo, setRateLimitInfo] = useState<{
    retryAfter: number;
    retryAfterFormatted: string;
    maxAttempts: number;
    windowMinutes: number;
  } | null>(null);
  const [email, setEmail] = useState<string>("");
  const [password, setPassword] = useState<string>("");
  const [loading, setLoading] = useState<boolean>(false);
  const [showPassword, setShowPassword] = useState(false);
  
  // OTP states
  const [otpRequired, setOtpRequired] = useState<boolean>(false);
  const [otp, setOtp] = useState<string>("");
  const [otpExpiresAt, setOtpExpiresAt] = useState<Date | null>(null);
  const [otpTimeLeft, setOtpTimeLeft] = useState<number | null>(null);
  const [resendCooldown, setResendCooldown] = useState<number>(0);
  const [otpChannel, setOtpChannel] = useState<"email" | "whatsapp">("email");
  const [otpDestination, setOtpDestination] = useState<string>("");
  // The authenticator app: its code is asked for, or (an administrator with none) it is set up first.
  const [appStep, setAppStep] = useState<{ kind: "code" } | { kind: "enrol"; token: string } | null>(null);
  const goOn = () => {
    const redirectUrl = safeCallbackUrl(searchParams.get("callbackUrl"), "/dashboard/global");
    router.prefetch(redirectUrl);
    window.location.href = redirectUrl;
  };

  // Prefetch dashboard routes early to start compilation
  useEffect(() => {
    // Prefetch the default dashboard route to start compilation early
    // This helps reduce the compilation time when user logs in
    const defaultDashboard = "/dashboard/global";
    router.prefetch(defaultDashboard);
    
    // Also prefetch other common dashboard routes based on callbackUrl
    const callbackUrl = safeCallbackUrl(searchParams.get("callbackUrl"), "");
    if (callbackUrl.startsWith("/dashboard/")) {
      router.prefetch(callbackUrl);
    }
  }, [router, searchParams]);

  // Load rate limit info from localStorage on mount
  useEffect(() => {
    const storedRateLimit = localStorage.getItem('rateLimitInfo');
    const storedLockoutTime = localStorage.getItem('lockoutTime');
    
    if (storedRateLimit && storedLockoutTime) {
      try {
        const rateLimitData = JSON.parse(storedRateLimit);
        const lockoutTimeValue = parseInt(storedLockoutTime, 10);
        const currentTime = Math.floor(Date.now() / 1000);
        const storedTimestamp = parseInt(localStorage.getItem('lockoutTimestamp') || '0', 10);
        
        // Calculate remaining time
        const elapsed = currentTime - storedTimestamp;
        const remaining = Math.max(0, lockoutTimeValue - elapsed);
        
        if (remaining > 0) {
          setLockoutTime(remaining);
          setRateLimitInfo({
            ...rateLimitData,
            retryAfter: remaining,
            retryAfterFormatted: formatTime(remaining),
          });
        } else {
          // Timer expired, clear storage
          localStorage.removeItem('rateLimitInfo');
          localStorage.removeItem('lockoutTime');
          localStorage.removeItem('lockoutTimestamp');
        }
      } catch (error) {
        console.error('Failed to load rate limit info:', error);
        localStorage.removeItem('rateLimitInfo');
        localStorage.removeItem('lockoutTime');
        localStorage.removeItem('lockoutTimestamp');
      }
    }
  }, []);

  // Timer effect - updates every second
  useEffect(() => {
    if (lockoutTime !== null && lockoutTime > 0) {
      const interval = setInterval(() => {
        const timeLeft = lockoutTime - 1;
        if (timeLeft <= 0) {
          setLockoutTime(null);
          setRateLimitInfo(null);
          // Clear localStorage when timer expires
          localStorage.removeItem('rateLimitInfo');
          localStorage.removeItem('lockoutTime');
          localStorage.removeItem('lockoutTimestamp');
        } else {
          setLockoutTime(timeLeft);
          // Update rate limit info if it exists
          if (rateLimitInfo) {
            const updatedInfo = {
              ...rateLimitInfo,
              retryAfter: timeLeft,
              retryAfterFormatted: formatTime(timeLeft),
            };
            setRateLimitInfo(updatedInfo);
            // Update localStorage
            localStorage.setItem('rateLimitInfo', JSON.stringify(updatedInfo));
            localStorage.setItem('lockoutTime', timeLeft.toString());
          }
        }
      }, 1000);
      return () => clearInterval(interval);
    }
  }, [lockoutTime, rateLimitInfo]);

  // OTP expiration timer
  useEffect(() => {
    if (otpExpiresAt && otpTimeLeft !== null && otpTimeLeft > 0) {
      const interval = setInterval(() => {
        const now = new Date();
        const expires = new Date(otpExpiresAt);
        const remaining = Math.max(0, Math.floor((expires.getTime() - now.getTime()) / 1000));
        
        if (remaining <= 0) {
          setOtpTimeLeft(null);
          setOtpExpiresAt(null);
        } else {
          setOtpTimeLeft(remaining);
        }
      }, 1000);
      return () => clearInterval(interval);
    }
  }, [otpExpiresAt, otpTimeLeft]);

  // Resend cooldown timer
  useEffect(() => {
    if (resendCooldown > 0) {
      const interval = setInterval(() => {
        setResendCooldown((prev) => {
          if (prev <= 1) {
            return 0;
          }
          return prev - 1;
        });
      }, 1000);
      return () => clearInterval(interval);
    }
  }, [resendCooldown]);

  // Helper function to format time
  const formatTime = (seconds: number): string => {
    if (seconds < 60) {
      return `${seconds} second${seconds !== 1 ? 's' : ''}`;
    } else if (seconds < 3600) {
      const minutes = Math.floor(seconds / 60);
      const secs = seconds % 60;
      if (secs === 0) {
        return `${minutes} minute${minutes !== 1 ? 's' : ''}`;
      }
      return `${minutes} minute${minutes !== 1 ? 's' : ''} ${secs} second${secs !== 1 ? 's' : ''}`;
    } else {
      const hours = Math.floor(seconds / 3600);
      const minutes = Math.floor((seconds % 3600) / 60);
      if (minutes === 0) {
        return `${hours} hour${hours !== 1 ? 's' : ''}`;
      }
      return `${hours} hour${hours !== 1 ? 's' : ''} ${minutes} minute${minutes !== 1 ? 's' : ''}`;
    }
  };

  const handleResendOTP = async () => {
    if (resendCooldown > 0 || loading) return;
    
    setLoading(true);
    setError(null);
    
    try {
      const result = await signIn("credentials", { email, password, redirect: false });
      
      if (result?.error) {
        const errorMessage = result.error;
        const resultString = JSON.stringify(result);
        
        // Check for OTP_REQUIRED or Configuration error (Auth.js v5 sanitization)
        if (errorMessage && errorMessage.startsWith("OTP_REQUIRED:")) {
          try {
            const otpJson = errorMessage.replace("OTP_REQUIRED:", "");
            const otpData = JSON.parse(otpJson);
            setOtpExpiresAt(new Date(otpData.expiresAt));
            const now = new Date();
            const expires = new Date(otpData.expiresAt);
            setOtpTimeLeft(Math.max(0, Math.floor((expires.getTime() - now.getTime()) / 1000)));
            setOtpChannel(otpData.channel === "whatsapp" ? "whatsapp" : "email");
            setOtpDestination(
              typeof otpData.maskedDestination === "string"
                ? otpData.maskedDestination
                : otpData.email || email,
            );
            setResendCooldown(60); // 60 second cooldown
            setOtpRequired(true);
            setError(null);
          } catch (parseError) {
            console.error("Failed to parse OTP data:", parseError);
            setError("Failed to resend OTP. Please try again.");
          }
        } else if (errorMessage === "Configuration" && !resultString.includes("RATE_LIMIT:")) {
          // Handle Auth.js v5 sanitization - treat as OTP sent successfully
          const expiresAt = new Date(Date.now() + 10 * 60 * 1000); // 10 minutes default
          setOtpExpiresAt(expiresAt);
          setOtpTimeLeft(Math.max(0, Math.floor((expiresAt.getTime() - Date.now()) / 1000)));
          setResendCooldown(60); // 60 second cooldown
          setOtpRequired(true);
          setError(null);
          console.log("✅ OTP resent successfully (Configuration workaround)");
        } else {
          setError("Failed to resend OTP. Please try again.");
        }
      }
    } catch (error) {
      console.error("Error resending OTP:", error);
      setError("An error occurred while resending OTP.");
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    
    // Check if user is still locked out before submitting
    const storedLockoutTime = localStorage.getItem('lockoutTime');
    const storedTimestamp = localStorage.getItem('lockoutTimestamp');
    
    if (storedLockoutTime && storedTimestamp) {
      const lockoutTimeValue = parseInt(storedLockoutTime, 10);
      const storedTime = parseInt(storedTimestamp, 10);
      const currentTime = Math.floor(Date.now() / 1000);
      const remaining = Math.max(0, lockoutTimeValue - (currentTime - storedTime));
      
      if (remaining > 0) {
        // Still locked out, restore the timer
        setLockoutTime(remaining);
        const storedRateLimit = localStorage.getItem('rateLimitInfo');
        if (storedRateLimit) {
          try {
            const rateLimitData = JSON.parse(storedRateLimit);
            setRateLimitInfo({
              ...rateLimitData,
              retryAfter: remaining,
              retryAfterFormatted: formatTime(remaining),
            });
          } catch (error) {
            console.error('Failed to parse rate limit info:', error);
          }
        }
        setError("Too many login attempts. Please wait before trying again.");
        return;
      } else {
        // Lockout expired, clear storage
        localStorage.removeItem('rateLimitInfo');
        localStorage.removeItem('lockoutTime');
        localStorage.removeItem('lockoutTimestamp');
        setLockoutTime(null);
        setRateLimitInfo(null);
      }
    } else {
      setLockoutTime(null);
      setRateLimitInfo(null);
    }

    if (loading) return;
    
    // If OTP is required, verify OTP instead of credentials
    if (otpRequired) {
      if (!otp || otp.length !== 6) {
        setError("Please enter the 6-digit OTP code");
        return;
      }
      
      setLoading(true);
      
      try {
        const result = await signIn("credentials", { email, password, otp, redirect: false });
        
        if (result?.error) {
          setLoading(false);
          const errorMessage = result.error;
          
          // Check for OTP errors
          if (errorMessage && errorMessage.startsWith("OTP_ERROR:")) {
            try {
              const otpErrorJson = errorMessage.replace("OTP_ERROR:", "");
              const otpError = JSON.parse(otpErrorJson);
              setError(otpError.message || "Invalid OTP. Please try again.");
            } catch (parseError) {
              setError("Invalid OTP. Please try again.");
            }
          } else if (errorMessage && errorMessage.startsWith("RATE_LIMIT:")) {
            // Handle rate limiting
            try {
              const rateLimitJson = errorMessage.replace("RATE_LIMIT:", "");
              const rateLimitData = JSON.parse(rateLimitJson);
              
              setLockoutTime(rateLimitData.retryAfter);
              const rateLimitInfoData = {
                retryAfter: rateLimitData.retryAfter,
                retryAfterFormatted: rateLimitData.retryAfterFormatted || formatTime(rateLimitData.retryAfter),
                maxAttempts: rateLimitData.maxAttempts || 10,
                windowMinutes: rateLimitData.windowMinutes || 15,
              };
              setRateLimitInfo(rateLimitInfoData);
              
              localStorage.setItem('rateLimitInfo', JSON.stringify(rateLimitInfoData));
              localStorage.setItem('lockoutTime', rateLimitData.retryAfter.toString());
              localStorage.setItem('lockoutTimestamp', Math.floor(Date.now() / 1000).toString());
              
              setError("Too many attempts. Please wait before trying again.");
            } catch (parseError) {
              setError("Invalid OTP. Please try again.");
            }
          } else {
            setError(errorMessage || "Invalid OTP. Please try again.");
          }
        } else {
          // Success - redirect immediately
          // A callback is a path on this site or it is ignored: this read the query string straight
          // into window.location.href, which sent a just-authenticated person wherever a link said.
          const redirectUrl = safeCallbackUrl(searchParams.get("callbackUrl"), "/dashboard/global");
          
          // Prefetch the dashboard route to start compilation early
          router.prefetch(redirectUrl);
          
          // Use window.location.href for immediate redirect (bypasses Next.js router delay)
          // This forces a full page reload but triggers compilation immediately
          window.location.href = redirectUrl;
        }
      } catch (error) {
        console.error("🚨 Error during OTP verification:", error);
        setError("An unexpected error occurred. Please try again.");
        setLoading(false);
      }
      return;
    }
    
    // Normal login flow - credentials submission
    if (!email || !password) {
      setError("Email and password are required");
      return;
    }

    setLoading(true);

    try {
      const result = await signIn("credentials", { email, password, redirect: false });

      if (result?.error) {
        setLoading(false);
        let errorMessage = result.error;
        
        // Auth.js v5 wraps errors - extract the actual error message
        // When error is "Configuration" or "CredentialsSignin", the real error is in the cause
        const resultAny = result as any;
        const resultString = JSON.stringify(result);

        // The authenticator app's steps come as the result's code (see AuthOptions.ts).
        const appCode = typeof result.code === "string" ? result.code : "";
        if (appCode === "app-code-required") {
          setError(null);
          setAppStep({ kind: "code" });
          return;
        }
        if (appCode.startsWith("app-enrolment:")) {
          setError(null);
          setAppStep({ kind: "enrol", token: appCode.slice("app-enrolment:".length) });
          return;
        }
        if (appCode === "app-unavailable") {
          setError("Sign-in with an authenticator app is not available on this server yet. Ask the person who runs it.");
          return;
        }
        
        // PRIORITY 0: Check for OTP_REQUIRED FIRST (before any other detection)
        // This is the most common success case - credentials verified, OTP sent
        let otpError: string | null = null;
        
        // Check for OTP_REQUIRED in multiple locations
        if (resultAny.cause?.message && typeof resultAny.cause.message === 'string' && resultAny.cause.message.includes("OTP_REQUIRED:")) {
          otpError = resultAny.cause.message;
        } else if (resultAny.error?.cause?.message && typeof resultAny.error.cause.message === 'string' && resultAny.error.cause.message.includes("OTP_REQUIRED:")) {
          otpError = resultAny.error.cause.message;
        } else if (resultString.includes("OTP_REQUIRED:")) {
          const otpMatch = resultString.match(/OTP_REQUIRED:(\{[^\}]+\})/);
          if (otpMatch) {
            otpError = `OTP_REQUIRED:${otpMatch[1]}`;
          }
        } else if (errorMessage === "Configuration" && email && !resultString.includes("RATE_LIMIT:") && !resultString.includes("OTP_ERROR:")) {
          // Generic Configuration error with valid email = OTP flow (Auth.js v5 sanitization)
          // Default to a safe OTP flow if backend logged "ℹ️ OTP required for login:"
          otpError = `OTP_REQUIRED:${JSON.stringify({
            type: 'OTP_REQUIRED',
            email: email,
            expiresAt: new Date(Date.now() + 10 * 60 * 1000).toISOString()
          })}`;
        }
        
        // If OTP is detected, show OTP input immediately
        if (otpError) {
          try {
            const otpMatch = otpError.match(/OTP_REQUIRED:(\{.*\})/);
            const otpJson = otpMatch ? otpMatch[1] : otpError.replace("OTP_REQUIRED:", "");
            const otpData = JSON.parse(otpJson);
            
            const expiresAt = otpData.expiresAt ? new Date(otpData.expiresAt) : new Date(Date.now() + 10 * 60 * 1000);
            setOtpExpiresAt(expiresAt);
            setOtpTimeLeft(Math.max(0, Math.floor((expiresAt.getTime() - Date.now()) / 1000)));
            setOtpChannel(otpData.channel === "whatsapp" ? "whatsapp" : "email");
            setOtpDestination(
              typeof otpData.maskedDestination === "string"
                ? otpData.maskedDestination
                : otpData.email || email,
            );
            setOtpRequired(true);
            setError(null); // Clear error since OTP was sent successfully
            setResendCooldown(60); // 60 second cooldown for resend
            setLoading(false);
            
            // Clear any stale rate limit state that might confuse the UI
            setLockoutTime(null);
            setRateLimitInfo(null);
            
            console.log("✅ OTP sent successfully, showing OTP input");
            return; // Exit early - don't process as error
          } catch (parseError) {
            console.error("Failed to parse OTP data:", parseError, "- raw:", otpError);
            // Don't return - fall through to error handling
          }
        }
        
        // PRIORITY 1: Now check for RATE_LIMIT errors
        let rateLimitError: string | null = null;
        let rateLimitData: any = null;
        
        // Check for rateLimitData property on error object (custom property we added)
        if (resultAny.cause?.rateLimitData) {
          rateLimitData = resultAny.cause.rateLimitData;
          rateLimitError = `RATE_LIMIT:${JSON.stringify(rateLimitData)}`;
        } else if (resultAny.error?.cause?.rateLimitData) {
          rateLimitData = resultAny.error.cause.rateLimitData;
          rateLimitError = `RATE_LIMIT:${JSON.stringify(rateLimitData)}`;
        } else if (resultAny.cause?.code === 'RATE_LIMIT_EXCEEDED' || resultAny.error?.cause?.code === 'RATE_LIMIT_EXCEEDED') {
          // If we have the code but not the data, use defaults
          rateLimitData = {
            type: 'RATE_LIMIT_EXCEEDED',
            retryAfter: 900,
            retryAfterFormatted: '15 minutes',
            maxAttempts: 10,
            windowMinutes: 15
          };
          rateLimitError = `RATE_LIMIT:${JSON.stringify(rateLimitData)}`;
        }
        // Check in cause.message
        else if (resultAny.cause?.message && typeof resultAny.cause.message === 'string' && resultAny.cause.message.includes("RATE_LIMIT:")) {
          rateLimitError = resultAny.cause.message;
        }
        // Check in error.cause.message
        else if (resultAny.error?.cause?.message && typeof resultAny.error.cause.message === 'string' && resultAny.error.cause.message.includes("RATE_LIMIT:")) {
          rateLimitError = resultAny.error.cause.message;
        }
        // Check in the stringified result (fallback)
        else if (resultString.includes("RATE_LIMIT:")) {
          const rateLimitMatch = resultString.match(/RATE_LIMIT:(\{[^\}]+\})/);
          if (rateLimitMatch) {
            try {
              JSON.parse(rateLimitMatch[1]);
              rateLimitError = `RATE_LIMIT:${rateLimitMatch[1]}`;
            } catch (e) {
              console.warn("Failed to parse RATE_LIMIT JSON:", rateLimitMatch[1]);
            }
          }
        }
        
        // If we found a rate limit error, use it immediately
        if (rateLimitError) {
          errorMessage = rateLimitError;
        }
        
        // If not a rate limit or OTP error, try to extract from nested error objects
        if (typeof errorMessage === 'string' && (errorMessage === "Configuration" || errorMessage === "CredentialsSignin")) {
          // Try to extract from the result object - check multiple locations
          if (resultAny.cause?.message && !resultAny.cause.message.includes("RATE_LIMIT:") && !resultAny.cause.message.includes("OTP_REQUIRED:")) {
            errorMessage = resultAny.cause.message;
          } else if (resultAny.error?.cause?.message && !resultAny.error.cause.message.includes("RATE_LIMIT:") && !resultAny.error.cause.message.includes("OTP_REQUIRED:")) {
            errorMessage = resultAny.error.cause.message;
          } else if (resultAny.details?.error && !resultAny.details.error.includes("RATE_LIMIT:") && !resultAny.details.error.includes("OTP_REQUIRED:")) {
            errorMessage = resultAny.details.error;
          }
        }
        
        // Log for debugging (minimal - only essential info, no stack traces)
        if (result.error !== errorMessage && errorMessage !== "Configuration") {
          console.log("Auth error:", result.error, "→", errorMessage);
        }
        
        // Now handle the detected error type (RATE_LIMIT or others)
        if (errorMessage && (typeof errorMessage === 'string' && errorMessage.includes("RATE_LIMIT:"))) {
          // Handle rate limiting
          try {
            const rateLimitJson = errorMessage.replace("RATE_LIMIT:", "");
            const rateLimitData = JSON.parse(rateLimitJson);
            
            setLockoutTime(rateLimitData.retryAfter);
            const rateLimitInfoData = {
              retryAfter: rateLimitData.retryAfter,
              retryAfterFormatted: rateLimitData.retryAfterFormatted || formatTime(rateLimitData.retryAfter),
              maxAttempts: rateLimitData.maxAttempts || 10,
              windowMinutes: rateLimitData.windowMinutes || 15,
            };
            setRateLimitInfo(rateLimitInfoData);
            
            // Clear OTP state if it was set incorrectly
            setOtpRequired(false);
            
            localStorage.setItem('rateLimitInfo', JSON.stringify(rateLimitInfoData));
            localStorage.setItem('lockoutTime', rateLimitData.retryAfter.toString());
            localStorage.setItem('lockoutTimestamp', Math.floor(Date.now() / 1000).toString());
            
            setError("Too many login attempts. Please wait before trying again.");
            return; // Exit early
          } catch (parseError) {
            console.error("Failed to parse rate limit data:", parseError);
            const defaultRetryAfter = 15 * 60;
            setLockoutTime(defaultRetryAfter);
            const rateLimitInfoData = {
              retryAfter: defaultRetryAfter,
              retryAfterFormatted: formatTime(defaultRetryAfter),
              maxAttempts: 10,
              windowMinutes: 15,
            };
            setRateLimitInfo(rateLimitInfoData);
            setOtpRequired(false);
            
            localStorage.setItem('rateLimitInfo', JSON.stringify(rateLimitInfoData));
            localStorage.setItem('lockoutTime', defaultRetryAfter.toString());
            localStorage.setItem('lockoutTimestamp', Math.floor(Date.now() / 1000).toString());
            
            setError("Too many login attempts. Please wait before trying again.");
            return;
          }
        } else if (errorMessage && typeof errorMessage === 'string' && (errorMessage.includes("Too many login attempts") || errorMessage.includes("RATE_LIMIT"))) {
          // Fallback rate limit handling
          let retryAfterSeconds = 15 * 60;
          const timeMatch = errorMessage.match(/try again in ([\d\s\w]+)/i);
          
          if (timeMatch) {
            const timeStr = timeMatch[1].toLowerCase();
            const minutesMatch = timeStr.match(/(\d+)\s*minute/i);
            const secondsMatch = timeStr.match(/(\d+)\s*second/i);
            const hoursMatch = timeStr.match(/(\d+)\s*hour/i);
            
            if (hoursMatch) {
              retryAfterSeconds = parseInt(hoursMatch[1], 10) * 3600;
            } else if (minutesMatch) {
              retryAfterSeconds = parseInt(minutesMatch[1], 10) * 60;
            } else if (secondsMatch) {
              retryAfterSeconds = parseInt(secondsMatch[1], 10);
            }
          }

          setLockoutTime(retryAfterSeconds);
          const rateLimitInfoData = {
            retryAfter: retryAfterSeconds,
            retryAfterFormatted: formatTime(retryAfterSeconds),
            maxAttempts: 10,
            windowMinutes: 15,
          };
          setRateLimitInfo(rateLimitInfoData);
          
          localStorage.setItem('rateLimitInfo', JSON.stringify(rateLimitInfoData));
          localStorage.setItem('lockoutTime', retryAfterSeconds.toString());
          localStorage.setItem('lockoutTimestamp', Math.floor(Date.now() / 1000).toString());
          
          setError("Too many login attempts. Please wait before trying again.");
        } else {
          // Regular error handling
          // Only show "Invalid email or password" if it's not an OTP-related error
          if (errorMessage === "CredentialsSignin" && !errorMessage.includes("OTP")) {
            setError("Invalid email or password. After 5 wrong tries a login is locked for 15 minutes.");
          } else if (!errorMessage.startsWith("OTP_REQUIRED:") && !errorMessage.startsWith("OTP_ERROR:")) {
            // Don't show error if it's OTP-related (already handled above)
            // Sanitize error message - ensure it's a string and doesn't contain stack traces
            const sanitizedError = typeof errorMessage === 'string' 
              ? errorMessage.split('\n')[0].trim() // Take only first line, remove stack traces
              : "An error occurred. Please try again.";
            setError(sanitizedError);
          }
        }
      } else {
        // Success - redirect immediately
        // The same rule on the other success path (see lib/safe-callback-url.ts).
        const redirectUrl = safeCallbackUrl(searchParams.get("callbackUrl"), "/dashboard/global");
        
        // Prefetch the dashboard route to start compilation early
        router.prefetch(redirectUrl);
        
        // Use window.location.href for immediate redirect (bypasses Next.js router delay)
        // This forces a full page reload but triggers compilation immediately
        window.location.href = redirectUrl;
      }
    } catch (error) {
      console.error("🚨 Error during sign-in:", error);
      setError("An unexpected error occurred. Please try again.");
      setLoading(false);
    }
  };


  const isLocked = lockoutTime !== null && lockoutTime > 0;
  const submitLabel = loading
    ? otpRequired
      ? "Verifying..."
      : "Signing in..."
    : isLocked
      ? `Please wait ${formatTime(lockoutTime!)}`
      : otpRequired
        ? "Verify code"
        : "Sign in";

  if (appStep) {
    const back = () => {
      setAppStep(null);
      setPassword("");
    };
    return (
      <AuthShell>
        <AuthCard
          title={appStep.kind === "code" ? "Enter the code from your app" : "Set up your authenticator app"}
          subtitle={appStep.kind === "code" ? `Signing in as ${email}.` : `Signing in as ${email}. This is asked once.`}
        >
          {appStep.kind === "code" ? (
            <AppCodeStep email={email} password={password} onSignedIn={goOn} onBack={back} />
          ) : (
            <AppEnrolmentStep enrolmentToken={appStep.token} onSignedIn={goOn} onBack={back} />
          )}
        </AuthCard>
      </AuthShell>
    );
  }

  return (
    <AuthShell>
      <AuthCard
        title={otpRequired ? "Verify your identity" : "Sign in"}
        subtitle={
          otpRequired
            ? `We sent a 6-digit code via ${otpChannel === "whatsapp" ? "WhatsApp" : "email"}. Enter it below to continue.`
            : "Sign in to your property management dashboard."
        }
      >
        {error && !rateLimitInfo && !otpRequired && !error.startsWith("OTP_REQUIRED:") && (
          <AuthAlert variant="error" title="Could not sign in">
            {error.startsWith("OTP_ERROR:") ||
            error.startsWith("RATE_LIMIT:") ||
            error.startsWith("OTP_REQUIRED:")
              ? "An error occurred. Please try again."
              : typeof error === "string"
                ? error
                : "An error occurred. Please try again."}
          </AuthAlert>
        )}

        {otpRequired && !error && !rateLimitInfo && (
          <AuthAlert variant="info" title="Verification code sent">
            Sent via {otpChannel === "whatsapp" ? "WhatsApp" : "email"} to{" "}
            <strong className="font-semibold">
              {otpDestination || email}
            </strong>
          </AuthAlert>
        )}

        {rateLimitInfo && lockoutTime !== null && (
          <AuthAlert variant="warning" title="Too many login attempts">
            <p>
              Maximum <strong>{rateLimitInfo.maxAttempts}</strong> attempts per{" "}
              {rateLimitInfo.windowMinutes} minutes.
            </p>
            {lockoutTime > 0 ? (
              <p className="mt-1">
                Try again in <strong>{formatTime(lockoutTime)}</strong>
              </p>
            ) : (
              <p className="mt-1 font-semibold text-[color:var(--ink)]">You can try again now.</p>
            )}
            {lockoutTime > 0 && (
              <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-[var(--warn)]/20">
                <div
                  className="h-full rounded-full bg-[var(--warn)] transition-all duration-1000"
                  style={{
                    width: `${(lockoutTime / rateLimitInfo.retryAfter) * 100}%`,
                  }}
                />
              </div>
            )}
          </AuthAlert>
        )}

        <form className="space-y-5" onSubmit={handleSubmit}>
          <div className="space-y-4">
            <AuthField id="email" label="Email" icon={Mail}>
              <Input
                id="email"
                name="email"
                type="email"
                required
                autoComplete="email"
                className={cn(authInputClassName, "pl-10")}
                placeholder="Enter your email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                disabled={isLocked || otpRequired}
              />
            </AuthField>

            <AuthField id="password" label="Password" icon={Lock}>
              <Input
                id="password"
                name="password"
                type={showPassword ? "text" : "password"}
                required
                autoComplete="current-password"
                className={cn(authInputClassName, "pl-10 pr-11")}
                placeholder="Enter your password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                disabled={isLocked || otpRequired}
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute right-3.5 top-1/2 -translate-y-1/2 rounded-lg p-1 text-[color:var(--ink-3)] transition-colors hover:bg-accent hover:text-[color:var(--ink)] outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
                aria-label={showPassword ? "Hide password" : "Show password"}
              >
                {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
              </button>
            </AuthField>

            {otpRequired && (
              <div className="space-y-2.5 rounded-lg border border-[color:var(--line)] bg-[var(--bg)] p-4">
                <Label htmlFor="otp" className="text-sm font-medium text-[color:var(--ink-2)]">
                  Verification code
                </Label>
                <Input
                  id="otp"
                  name="otp"
                  type="text"
                  inputMode="numeric"
                  required
                  maxLength={6}
                  className={cn(
                    authInputClassName,
                    "h-12 text-center font-mono text-xl tracking-[0.4em]",
                  )}
                  placeholder="000000"
                  value={otp}
                  onChange={(e) => {
                    const value = e.target.value.replace(/\D/g, "").slice(0, 6);
                    setOtp(value);
                  }}
                  disabled={loading || (otpTimeLeft !== null && otpTimeLeft <= 0)}
                  autoFocus
                />
                {otpTimeLeft !== null && otpTimeLeft > 0 && (
                  <p className="text-center text-xs text-[color:var(--ink-3)]">
                    Expires in {formatTime(otpTimeLeft)}
                  </p>
                )}
                {otpTimeLeft !== null && otpTimeLeft <= 0 && (
                  <p className="text-center text-xs font-medium text-[color:var(--bad)]">Code expired</p>
                )}
                <div className="flex items-center justify-between border-t border-[color:var(--line)] pt-3 text-xs">
                  <span className="text-[color:var(--ink-3)]">Didn&apos;t receive it?</span>
                  <button
                    type="button"
                    onClick={handleResendOTP}
                    disabled={resendCooldown > 0 || loading}
                    className="rounded-sm font-semibold text-[color:var(--brand)] hover:underline outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:text-[color:var(--ink-3)] disabled:no-underline"
                  >
                    {resendCooldown > 0 ? `Resend in ${resendCooldown}s` : "Resend code"}
                  </button>
                </div>
              </div>
            )}
          </div>

          {!otpRequired && (
            <div className="flex justify-end -mt-2">
              <Link
                href="/auth/forgot-password"
                className="rounded-sm text-sm font-medium text-[color:var(--brand)] hover:underline outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
              >
                Forgot password?
              </Link>
            </div>
          )}

          <Button
            type="submit"
            disabled={loading || isLocked || (otpRequired && (!otp || otp.length !== 6))}
            className={authPrimaryButtonClassName}
          >
            {loading && <Loader2 className="size-4 animate-spin" />}
            {submitLabel}
          </Button>

          <div className="flex items-center justify-center gap-2 rounded-lg border border-[color:var(--line-soft)] bg-[var(--bg)] px-3 py-2.5 text-center text-[11px] text-[color:var(--ink-3)]">
            <ShieldCheck className="size-3.5 shrink-0 text-[color:var(--brand)]" />
            Secure property management · Role-based access
          </div>
        </form>
      </AuthCard>
    </AuthShell>
  );
};

export default function SignInPage() {
  return (
    <Suspense
      fallback={
        <AuthShell>
          <div className="flex flex-col items-center justify-center py-20">
            <Loader2 className="size-8 animate-spin text-[color:var(--brand-mint)]" />
            <p className="mt-3 text-sm text-[color:var(--ink-on-rail)]">Loading property management portal…</p>
          </div>
        </AuthShell>
      }
    >
      <SignInPageContent />
    </Suspense>
  );
}
