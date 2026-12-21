"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { adminToast } from "@/lib/admin-toast";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import {
  AlertCircle,
  CheckCircle,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  MessageCircle,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { PASSWORD_MIN } from "@/lib/password-rules";

type Step = "request" | "confirm";

type PasswordStrength = {
  score: number;
  label: string;
  color: string;
  checks: {
    length: boolean;
    uppercase: boolean;
    lowercase: boolean;
    number: boolean;
    special: boolean;
  };
};

function scorePassword(password: string): PasswordStrength {
  const checks = {
    length: password.length >= PASSWORD_MIN,
    uppercase: /[A-Z]/.test(password),
    lowercase: /[a-z]/.test(password),
    number: /[0-9]/.test(password),
    special: /[^A-Za-z0-9]/.test(password),
  };
  const score = Object.values(checks).filter(Boolean).length;
  let label = "Very weak";
  let color = "bg-red-500";
  if (score >= 5) {
    label = "Strong";
    color = "bg-emerald-500";
  } else if (score >= 4) {
    label = "Good";
    color = "bg-blue-500";
  } else if (score >= 3) {
    label = "Fair";
    color = "bg-yellow-500";
  } else if (score >= 2) {
    label = "Weak";
    color = "bg-orange-500";
  }
  return { score, label, color, checks };
}

export function PasswordResetOtpPanel({
  accountEmail,
}: {
  accountEmail?: string;
}) {
  const [step, setStep] = useState<Step>("request");
  const [loading, setLoading] = useState(false);
  const [channel, setChannel] = useState<"email" | "whatsapp" | null>(null);
  const [maskedDestination, setMaskedDestination] = useState<string>("");
  const [expiresAt, setExpiresAt] = useState<Date | null>(null);
  const [timeLeft, setTimeLeft] = useState<number | null>(null);
  const [otp, setOtp] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [strength, setStrength] = useState<PasswordStrength>(scorePassword(""));

  useEffect(() => {
    setStrength(scorePassword(newPassword));
  }, [newPassword]);

  useEffect(() => {
    if (!expiresAt) return;
    const tick = () => {
      const left = Math.max(
        0,
        Math.floor((expiresAt.getTime() - Date.now()) / 1000),
      );
      setTimeLeft(left);
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [expiresAt]);

  const resetFlow = () => {
    setStep("request");
    setOtp("");
    setNewPassword("");
    setConfirmPassword("");
    setChannel(null);
    setMaskedDestination("");
    setExpiresAt(null);
    setTimeLeft(null);
  };

  const requestOtp = async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{
        otpSent: boolean;
        channel: "email" | "whatsapp";
        maskedDestination: string;
        expiresAt: string;
      }>("/api/v1/settings/password/request-otp", { method: "POST" });

      if (!res.success || !res.data) {
        throw new Error(
          formatApiError(res.error) || "Failed to send verification code",
        );
      }

      setChannel(res.data.channel);
      setMaskedDestination(res.data.maskedDestination);
      setExpiresAt(new Date(res.data.expiresAt));
      setStep("confirm");
      adminToast({
        title: "Verification code sent",
        description: `Sent via ${res.data.channel === "whatsapp" ? "WhatsApp" : "email"} to ${res.data.maskedDestination}`,
      });
    } catch (error) {
      adminToast({
        title: "Cannot send code",
        description:
          error instanceof Error ? error.message : "Please try again",
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  };

  const confirmReset = async () => {
    if (otp.length !== 6) {
      adminToast({
        title: "Invalid code",
        description: "Enter the 6-digit verification code",
        variant: "destructive",
      });
      return;
    }
    if (strength.score < 5) {
      adminToast({
        title: "Weak password",
        description: "Meet all password requirements before continuing",
        variant: "destructive",
      });
      return;
    }
    if (newPassword !== confirmPassword) {
      adminToast({
        title: "Passwords do not match",
        description: "Confirm password must match the new password",
        variant: "destructive",
      });
      return;
    }

    setLoading(true);
    try {
      const res = await apiFetch("/api/v1/settings/password/confirm", {
        method: "POST",
        body: JSON.stringify({
          otp,
          newPassword,
          confirmPassword,
        }),
      });

      if (!res.success) {
        throw new Error(
          formatApiError(res.error) || "Failed to update password",
        );
      }

      adminToast({
        title: "Password updated",
        description: "Your password was changed successfully.",
      });
      resetFlow();
    } catch (error) {
      adminToast({
        title: "Update failed",
        description:
          error instanceof Error ? error.message : "Please try again",
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  };

  const formatTime = (seconds: number) => {
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return `${m}:${s.toString().padStart(2, "0")}`;
  };

  return (
    <div className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
      <div className="flex items-center justify-between gap-3 px-6 py-4 border-b border-slate-100 bg-gradient-to-r from-slate-50 to-white">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-slate-900 text-white shadow-md">
            <Lock className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Password reset
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Verify with a one-time code, then set a new password
            </p>
          </div>
        </div>
        <Badge variant="secondary" className="shrink-0">
          <ShieldCheck className="h-3 w-3 mr-1" />
          Step {step === "request" ? "1" : "2"} of 2
        </Badge>
      </div>

      <div className="p-6 space-y-6 max-w-2xl">
        <div className="flex items-center gap-2">
          <div
            className={cn(
              "flex h-8 w-8 items-center justify-center rounded-full text-xs font-bold",
              step === "request"
                ? "bg-slate-900 text-white"
                : "bg-emerald-100 text-emerald-700",
            )}
          >
            {step === "confirm" ? <CheckCircle className="h-4 w-4" /> : "1"}
          </div>
          <div className="h-px flex-1 bg-slate-200" />
          <div
            className={cn(
              "flex h-8 w-8 items-center justify-center rounded-full text-xs font-bold",
              step === "confirm"
                ? "bg-slate-900 text-white"
                : "bg-slate-100 text-slate-500",
            )}
          >
            2
          </div>
        </div>

        {step === "request" && (
          <div className="space-y-4">
            <Alert>
              <KeyRound className="h-4 w-4" />
              <AlertDescription>
                We will send a 6-digit verification code to your{" "}
                {accountEmail ? (
                  <>
                    registered email (<strong>{accountEmail}</strong>) or
                    WhatsApp if connected
                  </>
                ) : (
                  "registered email or WhatsApp (if connected)"
                )}
                . Delivery uses your company integrations.
              </AlertDescription>
            </Alert>

            <Button
              onClick={() => void requestOtp()}
              disabled={loading}
              className="bg-slate-900 hover:bg-slate-800 gap-2"
            >
              {loading ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Mail className="h-4 w-4" />
              )}
              Send verification code
            </Button>
          </div>
        )}

        {step === "confirm" && (
          <div className="space-y-5">
            <div className="rounded-xl border border-slate-100 bg-slate-50/80 p-4 flex items-start gap-3">
              {channel === "whatsapp" ? (
                <MessageCircle className="h-5 w-5 text-emerald-600 mt-0.5" />
              ) : (
                <Mail className="h-5 w-5 text-sky-600 mt-0.5" />
              )}
              <div className="min-w-0">
                <p className="text-sm font-medium text-slate-900">
                  Code sent via {channel === "whatsapp" ? "WhatsApp" : "email"}
                </p>
                <p className="text-xs text-slate-500 mt-0.5">
                  Destination: {maskedDestination}
                  {timeLeft !== null && (
                    <>
                      {" "}
                      · Expires in{" "}
                      <span className="font-semibold text-slate-700">
                        {formatTime(timeLeft)}
                      </span>
                    </>
                  )}
                </p>
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="password-otp">Verification code</Label>
              <Input
                id="password-otp"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                value={otp}
                onChange={(e) =>
                  setOtp(e.target.value.replace(/\D/g, "").slice(0, 6))
                }
                placeholder="Enter 6-digit code"
                className="h-11 tracking-[0.35em] text-center text-lg font-semibold"
                disabled={loading}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="new-password-otp">New password</Label>
              <div className="relative">
                <Lock className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                <Input
                  id="new-password-otp"
                  type={showPassword ? "text" : "password"}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="pl-9 pr-10 h-10"
                  placeholder="Enter new password"
                  disabled={loading}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
              {newPassword && (
                <div className="mt-2 space-y-2 rounded-xl border border-slate-100 bg-slate-50/60 p-3">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-700">
                      Password strength
                    </span>
                    <Badge className={`${strength.color} text-white border-0`}>
                      {strength.label}
                    </Badge>
                  </div>
                  <Progress value={(strength.score / 5) * 100} className="h-1.5" />
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1 pt-1">
                    {(
                      [
                        ["length", `${PASSWORD_MIN}+ characters`],
                        ["uppercase", "Uppercase letter"],
                        ["lowercase", "Lowercase letter"],
                        ["number", "Number"],
                        ["special", "Special character"],
                      ] as const
                    ).map(([key, label]) => {
                      const ok = strength.checks[key];
                      return (
                        <div
                          key={key}
                          className="flex items-center gap-2 text-xs"
                        >
                          {ok ? (
                            <CheckCircle className="h-3.5 w-3.5 text-emerald-500" />
                          ) : (
                            <XCircle className="h-3.5 w-3.5 text-slate-300" />
                          )}
                          <span
                            className={ok ? "text-emerald-700" : "text-slate-500"}
                          >
                            {label}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            <div className="space-y-2">
              <Label htmlFor="confirm-password-otp">Confirm password</Label>
              <div className="relative">
                <Lock className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                <Input
                  id="confirm-password-otp"
                  type={showConfirm ? "text" : "password"}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="pl-9 pr-10 h-10"
                  placeholder="Confirm new password"
                  disabled={loading}
                />
                <button
                  type="button"
                  onClick={() => setShowConfirm((v) => !v)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                >
                  {showConfirm ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
              {confirmPassword &&
                newPassword &&
                confirmPassword !== newPassword && (
                  <p className="text-xs text-red-500 flex items-center gap-1">
                    <AlertCircle className="w-3 h-3" />
                    Passwords do not match
                  </p>
                )}
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-slate-100">
              <Button
                onClick={() => void confirmReset()}
                disabled={
                  loading ||
                  otp.length !== 6 ||
                  strength.score < 5 ||
                  newPassword !== confirmPassword
                }
                className="bg-slate-900 hover:bg-slate-800 gap-2"
              >
                {loading ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <KeyRound className="h-4 w-4" />
                )}
                Update password
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={loading}
                onClick={() => void requestOtp()}
              >
                Resend code
              </Button>
              <Button
                type="button"
                variant="ghost"
                disabled={loading}
                onClick={resetFlow}
              >
                Cancel
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
