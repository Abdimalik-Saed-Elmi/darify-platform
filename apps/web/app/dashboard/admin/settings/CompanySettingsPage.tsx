"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api-client";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { adminToast } from "@/lib/admin-toast";
import { formatApiError } from "@/lib/format-api-error";
import {
  Save,
  AlertCircle,
  Bell,
  Plug,
  Settings as SettingsIcon,
  Building2,
  Loader2,
  Check,
  FileText,
  ArrowRight,
  Palette,
  ScrollText,
  Receipt,
  Mail,
  KeyRound,
  Code2,
  Info,
  Ruler,
} from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { IntegrationSetupSection } from "@/app/dashboard/_components/settings/IntegrationSetupCards";
import { PasswordResetOtpPanel } from "@/app/dashboard/_components/settings/PasswordResetOtpPanel";
import { AuthenticatorAppPanel } from "@/app/dashboard/_components/settings/AuthenticatorAppPanel";
import { CompanyProfilePanel } from "./_components/CompanyProfilePanel";
import { UnitsOfMeasurePanel } from "./_components/UnitsOfMeasurePanel";
import { DashboardColoursPanel } from "./_components/DashboardColoursPanel";
import { cn } from "@/lib/utils";
import { useSession } from "next-auth/react";
import { useCompanyBranding } from "@/hooks/useCompanyBranding";

type NotificationApi = {
  id?: string;
  maintenanceAlertsEnabled: boolean;
};

type TabKey =
  | "profile"
  | "colors"
  | "password"
  | "integrations"
  | "notifications"
  | "units"
  | "documents";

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
    key: "profile",
    label: "Company Profile",
    description: "Identity · contact · locale",
    icon: Building2,
    activeBg: "bg-slate-900",
    activeText: "text-white",
    iconBg: "bg-slate-100",
    iconColor: "text-slate-600",
    activeIconBg: "bg-white/15",
    activeIconColor: "text-white",
  },
  {
    key: "colors",
    label: "Dashboard Colors",
    description: "Sidebar · buttons · accent",
    icon: Palette,
    activeBg: "bg-slate-900",
    activeText: "text-white",
    iconBg: "bg-slate-100",
    iconColor: "text-slate-600",
    activeIconBg: "bg-white/15",
    activeIconColor: "text-white",
  },
  {
    key: "password",
    label: "Password Reset",
    description: "OTP-verified password change",
    icon: KeyRound,
    activeBg: "bg-gradient-to-br from-emerald-700 to-teal-600",
    activeText: "text-white",
    iconBg: "bg-emerald-50",
    iconColor: "text-emerald-700",
    activeIconBg: "bg-white/20",
    activeIconColor: "text-white",
  },
  {
    key: "integrations",
    label: "Integrations",
    description: "SMS · WhatsApp · Email · Payments",
    icon: Plug,
    activeBg: "bg-gradient-to-br from-indigo-600 to-violet-600",
    activeText: "text-white",
    iconBg: "bg-indigo-50",
    iconColor: "text-indigo-600",
    activeIconBg: "bg-white/20",
    activeIconColor: "text-white",
  },
  {
    key: "notifications",
    label: "Alerts",
    description: "Maintenance alert Messages",
    icon: Bell,
    activeBg: "bg-slate-900",
    activeText: "text-white",
    iconBg: "bg-slate-100",
    iconColor: "text-slate-600",
    activeIconBg: "bg-white/15",
    activeIconColor: "text-white",
  },
  {
    key: "units",
    label: "Units of Measure",
    description: "How stock is counted",
    icon: Ruler,
    activeBg: "bg-slate-900",
    activeText: "text-white",
    iconBg: "bg-slate-100",
    iconColor: "text-slate-600",
    activeIconBg: "bg-white/15",
    activeIconColor: "text-white",
  },
  {
    key: "documents",
    label: "Documents",
    description: "PDFs & email templates",
    icon: FileText,
    activeBg: "bg-linear-to-br from-sky-600 to-cyan-600",
    activeText: "text-white",
    iconBg: "bg-sky-50",
    iconColor: "text-sky-600",
    activeIconBg: "bg-white/20",
    activeIconColor: "text-white",
  },
];

async function fetchNotifications(): Promise<NotificationApi> {
  const res = await apiFetch<NotificationApi>("/api/v1/admin/settings/notifications");
  if (!res.success || !res.data) {
    throw new Error(formatApiError(res.error) || "Failed to load alert settings");
  }
  return res.data;
}

export function CompanySettingsPage() {
  const queryClient = useQueryClient();
  const { data: session } = useSession();
  const { companyName: brandedName, logoUrl } = useCompanyBranding();
  const [activeTab, setActiveTab] = useState<TabKey>("profile");
  const [formData, setFormData] = useState<NotificationApi | null>(null);
  const [hasChanges, setHasChanges] = useState(false);
  const [companyName, setCompanyName] = useState<string>("");

  const { data: notifications, isLoading } = useQuery({
    queryKey: ["company-settings-notifications"],
    queryFn: fetchNotifications,
    enabled: activeTab === "notifications",
  });

  useEffect(() => {
    const loadProfile = async () => {
      try {
        const res = await apiFetch<{
          user: { company?: { companyName?: string; name?: string } | null };
        }>("/api/v1/auth/profile");
        if (res.success && res.data?.user?.company) {
          setCompanyName(
            res.data.user.company.companyName ??
              res.data.user.company.name ??
              "Your company",
          );
        }
      } catch {
        // optional
      }
    };
    void loadProfile();
  }, []);

  useEffect(() => {
    if (notifications) {
      setFormData(notifications);
      setHasChanges(false);
    }
  }, [notifications]);

  const updateMutation = useMutation({
    mutationFn: async (data: NotificationApi) => {
      const res = await apiFetch("/api/v1/admin/settings/notifications", {
        method: "PUT",
        body: JSON.stringify({
          maintenanceAlertsEnabled: data.maintenanceAlertsEnabled,
        }),
      });
      if (!res.success) {
        throw new Error(formatApiError(res.error) || "Failed to save");
      }
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["company-settings-notifications"] });
      adminToast({ title: "Saved", description: "Alert settings updated." });
      setHasChanges(false);
    },
    onError: (error: unknown) => {
      adminToast({
        title: "Error",
        description: error instanceof Error ? error.message : "Failed to update",
        variant: "destructive",
      });
    },
  });

  const handleChange = <K extends keyof NotificationApi>(key: K, value: NotificationApi[K]) => {
    setFormData((prev) => (prev ? { ...prev, [key]: value } : prev));
    setHasChanges(true);
  };

  const initials = (companyName || brandedName)
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w[0])
    .join("")
    .toUpperCase()
    .slice(0, 2);

  return (
    <div className="space-y-6 pb-10">
      <div className="relative overflow-hidden rounded-2xl border border-slate-200 bg-gradient-to-br from-slate-900 via-slate-800 to-indigo-900 p-6 shadow-lg">
        <div className="absolute -right-10 -top-10 h-48 w-48 rounded-full bg-indigo-500/20 blur-3xl" />
        <div className="absolute -left-10 -bottom-10 h-48 w-48 rounded-full bg-violet-500/20 blur-3xl" />

        <div className="relative flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-start gap-4">
            <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-white/10 backdrop-blur-sm ring-1 ring-white/20">
              <SettingsIcon className="h-7 w-7 text-white" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-2xl font-bold text-white tracking-tight">Company settings</h1>
                <Badge className="bg-white/15 text-white border-white/20 hover:bg-white/15">
                  <Building2 className="h-3 w-3 mr-1" />
                  Per company
                </Badge>
              </div>
              <p className="text-sm text-slate-300 mt-1 max-w-xl">
                Manage company profile, password security, integrations, and
                document branding for this company.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 rounded-xl bg-white/10 backdrop-blur-sm border border-white/15 px-4 py-3">
            <div className="flex h-10 w-10 items-center justify-center overflow-hidden rounded-lg bg-gradient-to-br from-indigo-500 to-violet-600 text-white text-sm font-bold shadow-md">
              {logoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={logoUrl}
                  alt={companyName || brandedName || "Company"}
                  className="h-full w-full object-contain bg-white"
                />
              ) : (
                initials || "CO"
              )}
            </div>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-white truncate max-w-[200px]">
                {companyName || brandedName || "Your company"}
              </p>
              <p className="text-xs text-slate-300">Company-scoped configuration</p>
            </div>
            <Badge variant="success" className="ml-2 shrink-0">
              <Check className="h-3 w-3 mr-1" />
              Active
            </Badge>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3 p-1.5 rounded-2xl bg-slate-100/80 border border-slate-200">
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
                  : "bg-white hover:bg-slate-50 border border-transparent hover:border-slate-200",
              )}
            >
              <div
                className={cn(
                  "flex h-10 w-10 shrink-0 items-center justify-center rounded-lg transition-colors",
                  isActive ? cn(tab.activeIconBg, tab.activeIconColor) : cn(tab.iconBg, tab.iconColor),
                )}
              >
                <Icon className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <p
                  className={cn(
                    "text-sm font-semibold",
                    isActive ? tab.activeText : "text-slate-900",
                  )}
                >
                  {tab.label}
                </p>
                <p
                  className={cn(
                    "text-xs mt-0.5 truncate",
                    isActive ? "text-white/80" : "text-slate-500",
                  )}
                >
                  {tab.description}
                </p>
              </div>
            </button>
          );
        })}
      </div>

      {activeTab === "profile" && (
        <CompanyProfilePanel onCompanyNameChange={setCompanyName} />
      )}

      {activeTab === "colors" && <DashboardColoursPanel />}

      {activeTab === "password" && (
        <div className="space-y-6">
          <PasswordResetOtpPanel accountEmail={session?.user?.email ?? undefined} />
          <AuthenticatorAppPanel />
        </div>
      )}

      {activeTab === "integrations" && (
        <IntegrationSetupSection scope="company" companyName={companyName} />
      )}

      {activeTab === "notifications" && (
        <div className="space-y-5">
          {isLoading || !formData ? (
            <div className="flex min-h-[24vh] items-center justify-center gap-2 text-slate-600">
              <Loader2 className="h-5 w-5 animate-spin" />
              Loading alert settings…
            </div>
          ) : (
            <>
              <div className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
                <div className="flex items-center justify-between gap-3 px-6 py-4 border-b border-slate-100 bg-gradient-to-r from-slate-50 to-white">
                  <div className="flex items-center gap-3">
                    <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-slate-900 text-white shadow-md">
                      <Bell className="h-5 w-5" />
                    </div>
                    <div>
                      <h2 className="text-base font-semibold text-slate-900">Alerts</h2>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Choose which alert Messages staff receive for {companyName || "this company"}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="p-6 space-y-4 max-w-2xl">
                  <div className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50/80 p-4">
                    <div>
                      <Label className="text-sm font-medium text-slate-900">Maintenance alert Messages</Label>
                      <p className="mt-1 text-xs text-slate-500">
                        Send staff an SMS/email Message for maintenance requests and
                        status changes, when those channels are enabled in Automation
                        settings.
                      </p>
                    </div>
                    <Switch
                      checked={formData.maintenanceAlertsEnabled}
                      onCheckedChange={(v) => handleChange("maintenanceAlertsEnabled", v)}
                    />
                  </div>

                  <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-slate-100">
                    <Button
                      onClick={() => updateMutation.mutate(formData)}
                      disabled={!hasChanges || updateMutation.isPending}
                      className="bg-slate-900 hover:bg-slate-800 gap-2"
                    >
                      {updateMutation.isPending ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Save className="h-4 w-4" />
                      )}
                      Save alerts
                    </Button>
                    {hasChanges && (
                      <div className="flex items-center gap-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800 border border-amber-200">
                        <AlertCircle className="h-4 w-4 shrink-0" />
                        Unsaved changes
                      </div>
                    )}
                  </div>
                </div>
              </div>

              <Alert>
                <Check className="h-4 w-4" />
                <AlertDescription>
                  Currency and timezone are edited under Company Profile. Automation toggles for
                  SMS/email channels are under Admin → Automation.
                </AlertDescription>
              </Alert>
            </>
          )}
        </div>
      )}

      {activeTab === "units" && <UnitsOfMeasurePanel />}

      {activeTab === "documents" && (
        <div className="space-y-5">
          <div className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
            <div className="flex items-center justify-between gap-3 px-6 py-4 border-b border-slate-100 bg-linear-to-r from-sky-50/60 to-white">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-linear-to-br from-sky-600 to-cyan-600 text-white shadow-md">
                  <FileText className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-base font-semibold text-slate-900">
                    Branded PDFs
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Customize invoices, payment receipts, and footer details.
                  </p>
                </div>
              </div>
              <Button asChild size="sm" className="bg-slate-900 hover:bg-slate-800 gap-2">
                <Link href="/dashboard/admin/settings/pdf">
                  Open PDF settings
                  <ArrowRight className="h-4 w-4" />
                </Link>
              </Button>
            </div>

            <div className="grid gap-4 p-6 md:grid-cols-3">
              <DocumentFeatureCard
                icon={Palette}
                iconBg="bg-linear-to-br from-indigo-500 to-violet-600"
                title="Brand colors & logo"
                description="Override company colors per PDF. Headers and footer stroke pull from the palette you pick here."
              />
              <DocumentFeatureCard
                icon={Receipt}
                iconBg="bg-linear-to-br from-emerald-500 to-teal-600"
                title="Contact strip"
                description="Footer phones, email, address and website that appear on every branded document."
              />
              <DocumentFeatureCard
                icon={ScrollText}
                iconBg="bg-linear-to-br from-amber-500 to-orange-600"
                title="Legal & payment"
                description="Tax ID, bank details and free-form footer notes — toggle them per document type."
              />
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
            <div className="flex items-center justify-between gap-3 px-6 py-4 border-b border-slate-100 bg-linear-to-r from-teal-50/70 to-white">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-linear-to-br from-teal-700 to-teal-500 text-white shadow-md">
                  <Mail className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-base font-semibold text-slate-900">
                    Email templates
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    HTML designs for invoice reminders, payment receipts, and notices.
                  </p>
                </div>
              </div>
              <Button asChild size="sm" className="bg-slate-900 hover:bg-slate-800 gap-2">
                <Link href="/dashboard/admin/settings/email-templates">
                  Manage templates
                  <ArrowRight className="h-4 w-4" />
                </Link>
              </Button>
            </div>

            <div className="grid gap-4 p-6 md:grid-cols-3">
              <DocumentFeatureCard
                icon={FileText}
                iconBg="bg-linear-to-br from-teal-600 to-cyan-600"
                title="Invoice emails"
                description="Active template is used when sending rent-due reminders for unpaid invoices, with optional PDF attachment."
              />
              <DocumentFeatureCard
                icon={Receipt}
                iconBg="bg-linear-to-br from-emerald-500 to-teal-600"
                title="Receipt emails"
                description="Payment confirmation HTML with placeholders for amount, balance, and receipt number."
              />
              <DocumentFeatureCard
                icon={Code2}
                iconBg="bg-linear-to-br from-slate-700 to-slate-500"
                title="Custom HTML"
                description="Paste your own designs, preview live, and activate one template per type."
              />
            </div>
          </div>

          <Alert>
            <Info className="h-4 w-4" />
            <AlertDescription>
              PDFs and email templates update immediately. New downloads and sends
              use the latest active branding.
            </AlertDescription>
          </Alert>
        </div>
      )}
    </div>
  );
}

function DocumentFeatureCard({
  icon: Icon,
  iconBg,
  title,
  description,
}: {
  icon: React.ElementType;
  iconBg: string;
  title: string;
  description: string;
}) {
  return (
    <div className="rounded-xl border border-slate-200 bg-linear-to-br from-white to-slate-50 p-4 shadow-sm">
      <div className={cn("flex h-10 w-10 items-center justify-center rounded-lg text-white shadow-md", iconBg)}>
        <Icon className="h-5 w-5" />
      </div>
      <h3 className="mt-3 text-sm font-semibold text-slate-900">{title}</h3>
      <p className="mt-1 text-xs leading-relaxed text-slate-500">{description}</p>
    </div>
  );
}
