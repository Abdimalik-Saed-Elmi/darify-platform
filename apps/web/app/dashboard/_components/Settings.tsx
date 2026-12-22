"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import {
  Shield,
  Mail,
  Lock,
  Eye,
  EyeOff,
  CheckCircle,
  XCircle,
  AlertCircle,
  Loader2,
  KeyRound,
    UserCircle,
    Plug,
    Settings as SettingsIcon,
    ShieldCheck,
    ArrowRight,
} from "lucide-react";
import toast from "react-hot-toast";
import { apiFetch } from "@/lib/api";
import { useSession } from "next-auth/react";
import { IntegrationSetupSection } from "./settings/IntegrationSetupCards";
import { PasswordResetOtpPanel } from "./settings/PasswordResetOtpPanel";
import { AuthenticatorAppPanel } from "./settings/AuthenticatorAppPanel";
import { cn } from "@/lib/utils";
import { PASSWORD_MIN, PASSWORD_TOO_SHORT } from "@/lib/password-rules";

interface PasswordStrength {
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
}

type TabKey = "security" | "integrations";

const TAB_DEFS: {
    key: TabKey;
    label: string;
    description: string;
    icon: React.ElementType;
    activeBg: string;
    activeText: string;
    iconBg: string;
    iconColor: string;
    activeIconBg: string;
    activeIconColor: string;
}[] = [
        {
            key: "security",
            label: "Security",
            description: "Password & account safety",
            icon: Shield,
            activeBg: "bg-slate-900",
            activeText: "text-white",
            iconBg: "bg-slate-100",
            iconColor: "text-slate-600",
            activeIconBg: "bg-white/15",
            activeIconColor: "text-white",
        },
        {
            key: "integrations",
            label: "Integrations",
            description: "SMS · WhatsApp · Email",
            icon: Plug,
            activeBg: "bg-gradient-to-br from-indigo-600 to-violet-600",
            activeText: "text-white",
            iconBg: "bg-indigo-50",
            iconColor: "text-indigo-600",
            activeIconBg: "bg-white/20",
            activeIconColor: "text-white",
        },
    ];

const SettingsPage = () => {
    const { data: session } = useSession();
    const [activeTab, setActiveTab] = useState<TabKey>("security");
  const [showPassword, setShowPassword] = useState(false);
  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
    const [currentPassword, setCurrentPassword] = useState("");
    const [newPassword, setNewPassword] = useState("");
    const [confirmPassword, setConfirmPassword] = useState("");
  const [loading, setLoading] = useState(false);
    const [profileEmail, setProfileEmail] = useState<string>("");
    const [profileName, setProfileName] = useState<string>("");
    const [profileRole, setProfileRole] = useState<string>("");
  const [passwordStrength, setPasswordStrength] = useState<PasswordStrength>({
    score: 0,
        label: "Very Weak",
        color: "bg-red-500",
    checks: {
      length: false,
      uppercase: false,
      lowercase: false,
      number: false,
      special: false,
    },
  });

  useEffect(() => {
        const fetchProfile = async () => {
      try {
        const profileResponse = await apiFetch<{
                    user: { role: string; email?: string; name?: string };
                }>("/api/v1/auth/profile");

                if (profileResponse.success && profileResponse.data?.user) {
                    const { email, name, role } = profileResponse.data.user;
                    if (email) setProfileEmail(email);
                    if (name) setProfileName(name);
                    if (role) setProfileRole(role);
                }
            } catch {
                // optional
            }
        };
        void fetchProfile();
  }, []);

  useEffect(() => {
    const checks = {
      length: newPassword.length >= PASSWORD_MIN,
      uppercase: /[A-Z]/.test(newPassword),
      lowercase: /[a-z]/.test(newPassword),
      number: /[0-9]/.test(newPassword),
      special: /[^A-Za-z0-9]/.test(newPassword),
    };

    const score = Object.values(checks).filter(Boolean).length;
        let label = "Very Weak";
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

        setPasswordStrength({ score, label, color, checks });
  }, [newPassword]);

  const handlePasswordChange = async () => {
        if (!currentPassword) return toast.error("Current password is required");
        if (!newPassword) return toast.error("New password is required");
        if (newPassword.length < PASSWORD_MIN) return toast.error(PASSWORD_TOO_SHORT);
        if (!/[A-Z]/.test(newPassword)) return toast.error("Password must contain at least one uppercase letter");
        if (!/[a-z]/.test(newPassword)) return toast.error("Password must contain at least one lowercase letter");
        if (!/[0-9]/.test(newPassword)) return toast.error("Password must contain at least one number");
        if (!/[^A-Za-z0-9]/.test(newPassword)) return toast.error("Password must contain at least one special character");
        if (newPassword.length > 100) return toast.error("Password is too long (maximum 100 characters)");
        if (!confirmPassword) return toast.error("Please confirm your new password");
        if (newPassword !== confirmPassword) return toast.error("New passwords do not match");
    if (passwordStrength.score < 5) {
            return toast.error(
                `Password must meet all requirements (${PASSWORD_MIN}+ chars, uppercase, lowercase, number, special character)`
            );
    }

    setLoading(true);
        const loadingToast = toast.loading("Updating password...");

        try {
            const response = await apiFetch("/api/v1/settings/reset-password", {
                method: "POST",
        body: JSON.stringify({
          currentPassword,
          newPassword,
          confirmPassword,
        }),
      });

      if (!response.success) {
                let errorMessage = response.error || "Failed to update password";
        if (response.errors && Array.isArray(response.errors) && response.errors.length > 0) {
          errorMessage = response.errors[0].message || errorMessage;
        } else if (response.details) {
          const details = response.details;
                    if (details.newPassword?._errors?.length) {
            errorMessage = `New password: ${details.newPassword._errors[0]}`;
                    } else if (details.confirmPassword?._errors?.length) {
            errorMessage = `Confirm password: ${details.confirmPassword._errors[0]}`;
                    } else if (details.currentPassword?._errors?.length) {
            errorMessage = `Current password: ${details.currentPassword._errors[0]}`;
          }
        }
        throw new Error(errorMessage);
      }

      toast.dismiss(loadingToast);
            toast.success("Password updated successfully");
            setCurrentPassword("");
            setNewPassword("");
            setConfirmPassword("");
        } catch (error: unknown) {
      toast.dismiss(loadingToast);
            const message = error instanceof Error ? error.message : "Failed to update password";
            toast.error(`Password update failed: ${message}`);
    } finally {
      setLoading(false);
    }
  };

    const CheckIcon = ({ checked }: { checked: boolean }) =>
        checked ? (
            <CheckCircle className="h-4 w-4 text-emerald-500" />
        ) : (
            <XCircle className="h-4 w-4 text-slate-300" />
        );

    const accountEmail = profileEmail || session?.user?.email || "—";
    const accountName = profileName || session?.user?.name || "Account";
    const formatRole = (r: string) => {
        if (!r) return "Member";
        if (r === "globalAdmin") return "Global Admin";
        return r.charAt(0).toUpperCase() + r.slice(1);
    };
    const initials = accountName
        .split(/\s+/)
        .filter(Boolean)
        .map((w) => w[0])
        .join("")
        .toUpperCase()
        .slice(0, 2);

    return (
        <div className="space-y-6 pb-10">
            {/* HERO HEADER */}
            <div className="relative overflow-hidden rounded-2xl border border-slate-200 bg-gradient-to-br from-slate-900 via-slate-800 to-indigo-900 p-6 shadow-lg">
                <div className="absolute -right-10 -top-10 h-48 w-48 rounded-full bg-indigo-500/20 blur-3xl" />
                <div className="absolute -left-10 -bottom-10 h-48 w-48 rounded-full bg-violet-500/20 blur-3xl" />

                <div className="relative flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
                    <div className="flex items-start gap-4">
                        <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-white/10 backdrop-blur-sm ring-1 ring-white/20">
                            <SettingsIcon className="h-7 w-7 text-white" />
                        </div>
                        <div>
                            <div className="flex items-center gap-2">
                                <h1 className="text-2xl font-bold text-white tracking-tight">
                                    Settings
                                </h1>
                                <Badge className="bg-white/15 text-white border-white/20 hover:bg-white/15">
                                    Workspace
                                </Badge>
                            </div>
                            <p className="text-sm text-slate-300 mt-1 max-w-xl">
                                Manage your account security and configure how your platform delivers
                                SMS, WhatsApp and email to tenants.
                            </p>
                        </div>
                    </div>

                    <div className="flex items-center gap-3 rounded-xl bg-white/10 backdrop-blur-sm border border-white/15 px-4 py-3">
                        <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-gradient-to-br from-indigo-500 to-violet-600 text-white text-sm font-bold shadow-md">
                            {initials || "U"}
                        </div>
                        <div className="min-w-0">
                            <p className="text-sm font-semibold text-white truncate max-w-[180px]">
                                {accountName}
                            </p>
                            <p className="text-xs text-slate-300 truncate max-w-[180px]">
                                {accountEmail}
                            </p>
                        </div>
                        <Badge variant="success" className="ml-2 shrink-0">
                            {formatRole(profileRole)}
                        </Badge>
                    </div>
                </div>
            </div>

            {/* QUICK STATS */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="rounded-xl border border-slate-200 bg-white px-4 py-3.5 shadow-sm">
                    <div className="flex items-center gap-3">
                        <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-blue-50">
                            <Mail className="h-5 w-5 text-blue-600" />
                        </div>
                        <div className="min-w-0">
                            <p className="text-xs font-medium text-slate-500 uppercase tracking-wide">
                                Email
                            </p>
                            <p className="text-sm font-semibold text-slate-900 truncate">
                                {accountEmail}
                            </p>
                        </div>
                    </div>
                </div>
                <div className="rounded-xl border border-slate-200 bg-white px-4 py-3.5 shadow-sm">
                    <div className="flex items-center gap-3">
                        <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-violet-50">
                            <UserCircle className="h-5 w-5 text-violet-600" />
                        </div>
                        <div className="min-w-0">
                            <p className="text-xs font-medium text-slate-500 uppercase tracking-wide">
                                Display name
                            </p>
                            <p className="text-sm font-semibold text-slate-900 truncate">
                                {accountName}
                            </p>
                        </div>
                    </div>
                </div>
                <div className="rounded-xl border border-slate-200 bg-white px-4 py-3.5 shadow-sm">
                    <div className="flex items-center gap-3">
                        <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-emerald-50">
                            <ShieldCheck className="h-5 w-5 text-emerald-600" />
                        </div>
                        <div className="min-w-0">
                            <p className="text-xs font-medium text-slate-500 uppercase tracking-wide">
                                Status
                            </p>
                            <div className="flex items-center gap-2 mt-0.5">
                                <span className="inline-flex h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
                                <span className="text-sm font-semibold text-slate-900">Active</span>
                            </div>
                        </div>
                    </div>
                </div>
            </div>

            {/* BUTTON-STYLE TABS */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-1.5 rounded-2xl bg-slate-100/80 border border-slate-200">
                {TAB_DEFS.map((tab) => {
                    const isActive = activeTab === tab.key;
                    const Icon = tab.icon;
  return (
                        <button
                            key={tab.key}
                            type="button"
                            onClick={() => setActiveTab(tab.key)}
                            className={cn(
                                "group flex items-center gap-3 rounded-xl px-4 py-3 text-left transition-all duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500",
                                isActive
                                    ? cn(tab.activeBg, "shadow-md")
                                    : "bg-white hover:bg-slate-50 border border-transparent hover:border-slate-200"
                            )}
                        >
                            <div
                                className={cn(
                                    "flex h-10 w-10 shrink-0 items-center justify-center rounded-lg transition-colors",
                                    isActive
                                        ? cn(tab.activeIconBg, tab.activeIconColor)
                                        : cn(tab.iconBg, tab.iconColor)
                                )}
                            >
                                <Icon className="h-5 w-5" />
            </div>
                            <div className="min-w-0">
                                <p
                                    className={cn(
                                        "text-sm font-semibold",
                                        isActive ? tab.activeText : "text-slate-900"
                                    )}
                                >
                                    {tab.label}
                                </p>
                                <p
                                    className={cn(
                                        "text-xs mt-0.5 truncate",
                                        isActive ? "text-white/80" : "text-slate-500"
                                    )}
                                >
                                    {tab.description}
                                </p>
        </div>
                        </button>
                    );
                })}
            </div>

            {/* TAB CONTENT */}
            {activeTab === "security" && (
                <div className="space-y-6">
                    <PasswordResetOtpPanel
                        accountEmail={accountEmail !== "—" ? accountEmail : undefined}
                    />
                    <AuthenticatorAppPanel />
                </div>
            )}

            {activeTab === "integrations" && (
              <div className="space-y-6">
                <IntegrationSetupSection scope="platform" />

                <div className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
                  <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-4 border-b border-slate-100 bg-gradient-to-r from-teal-50/70 to-white">
                    <div className="flex items-center gap-3">
                      <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-gradient-to-br from-teal-700 to-teal-500 text-white shadow-md">
                        <Mail className="h-5 w-5" />
                      </div>
                      <div>
                        <h2 className="text-base font-semibold text-slate-900">
                          Email templates
                        </h2>
                        <p className="text-xs text-slate-500 mt-0.5">
                          Welcome and credentials emails sent when you set up a new company.
                        </p>
                      </div>
                    </div>
                    <Button asChild size="sm" className="bg-slate-900 hover:bg-slate-800 gap-2">
                      <Link href="/dashboard/global/settings/email-templates">
                        Manage templates
                        <ArrowRight className="h-4 w-4" />
                      </Link>
                    </Button>
                  </div>
                  <div className="grid gap-4 p-6 sm:grid-cols-2">
                    <div className="rounded-xl border border-slate-100 bg-slate-50/80 p-4">
                      <p className="text-sm font-semibold text-slate-900">Welcome</p>
                      <p className="mt-1 text-xs text-slate-500 leading-relaxed">
                        Congratulates the new company admin and confirms their workspace is ready.
                      </p>
                    </div>
                    <div className="rounded-xl border border-slate-100 bg-slate-50/80 p-4">
                      <p className="text-sm font-semibold text-slate-900">Credentials</p>
                      <p className="mt-1 text-xs text-slate-500 leading-relaxed">
                        Delivers the admin email and temporary password for first sign-in.
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            )}
    </div>
  );
};

export default SettingsPage;
