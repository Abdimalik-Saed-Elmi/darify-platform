"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  MessageSquare,
  Mail,
  Save,
  Send,
  Phone,
  KeyRound,
  AtSign,
  CheckCircle2,
  Circle,
  Shield,
  Loader2,
  AlertCircle,
  Zap,
  Building2,
  Globe,
  CreditCard,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { formatApiError } from "@/lib/format-api-error";
import {
  IntegrationFeedbackBanner,
  type IntegrationFeedback,
} from "./IntegrationFeedbackBanner";
import {
  type IntegrationScope,
  fetchEmailSettings,
  fetchSmsSettings,
  fetchWhatsAppSettings,
  saveEmailSettings,
  saveSmsSettings,
  testEmailSettings,
  testSmsConnection,
  sendSmsTest,
  fetchWaafiPaySettings,
  saveWaafiPaySettings,
  testWaafiPayConnection,
} from "./integration-api";
import { WhatsAppWebPanel } from "./WhatsAppWebPanel";
import {
  UtilityIntegrationDefaultsBar,
  type UtilityIntegrationApiMeta,
} from "./UtilityIntegrationDefaultsBar";

type IntegrationKey = "sms" | "whatsapp" | "email" | "waafipay";

type Theme = {
  text: string;
  bg: string;
  softBg: string;
  border: string;
  ring: string;
  button: string;
  gradient: string;
};

const THEMES: Record<IntegrationKey, Theme> = {
  sms: {
    text: "text-violet-600",
    bg: "bg-violet-600",
    softBg: "bg-violet-50",
    border: "border-violet-200",
    ring: "ring-violet-500/30",
    button: "bg-violet-600 hover:bg-violet-700",
    gradient: "from-violet-500 to-purple-600",
  },
  whatsapp: {
    text: "text-emerald-600",
    bg: "bg-emerald-600",
    softBg: "bg-emerald-50",
    border: "border-emerald-200",
    ring: "ring-emerald-500/30",
    button: "bg-emerald-600 hover:bg-emerald-700",
    gradient: "from-emerald-500 to-teal-600",
  },
  email: {
    text: "text-blue-600",
    bg: "bg-blue-600",
    softBg: "bg-blue-50",
    border: "border-blue-200",
    ring: "ring-blue-500/30",
    button: "bg-blue-600 hover:bg-blue-700",
    gradient: "from-blue-500 to-indigo-600",
  },
  waafipay: {
    text: "text-teal-600",
    bg: "bg-teal-600",
    softBg: "bg-teal-50",
    border: "border-teal-200",
    ring: "ring-teal-500/30",
    button: "bg-teal-600 hover:bg-teal-700",
    gradient: "from-teal-500 to-emerald-600",
  },
};

function integrationError(title: string, err: unknown): IntegrationFeedback {
  const message =
    err instanceof Error ? err.message : "Something went wrong. Please try again.";
  return { variant: "error", title, message };
}

function scopeLabel(scope: IntegrationScope, companyName?: string) {
  if (scope === "platform") {
    return {
      title: "Platform integrations",
      subtitle:
        "Default SMS, WhatsApp, and email for the whole system. Not tied to any company.",
      badge: "Global · No company",
      icon: Globe,
    };
  }
  if (scope === "utility") {
    return {
      title: companyName
        ? `${companyName} messaging`
        : "Utility company messaging",
      subtitle:
        "SMS, WhatsApp, and email for bill reminders. Inherits property company credentials until you customize.",
      badge: companyName ?? "Utility portal",
      icon: Building2,
    };
  }
  return {
    title: companyName ? `${companyName} integrations` : "Company integrations",
    subtitle:
      "Messaging and payment credentials for this company only. Each company uses its own WaafiPay merchant account.",
    badge: companyName ?? "This company",
    icon: Building2,
  };
}

function IntegrationPickerCard({
  active,
  configured,
  icon: Icon,
  title,
  subtitle,
  theme,
  onClick,
}: {
  active: boolean;
  configured: boolean;
  icon: React.ElementType;
  title: string;
  subtitle: string;
  theme: Theme;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "group relative flex flex-col items-start gap-3 rounded-2xl border bg-white p-5 text-left transition-all duration-200",
        "hover:border-slate-300 hover:shadow-md",
        active
          ? `${theme.border} shadow-lg ring-2 ${theme.ring}`
          : "border-slate-200 shadow-sm",
      )}
    >
      {active && (
        <span
          className={cn(
            "absolute -top-2 -right-2 flex h-6 w-6 items-center justify-center rounded-full text-white shadow-md",
            theme.bg,
          )}
        >
          <CheckCircle2 className="h-4 w-4" />
        </span>
      )}

      <div
        className={cn(
          "flex h-12 w-12 items-center justify-center rounded-xl bg-gradient-to-br text-white shadow-md transition-transform group-hover:scale-105",
          theme.gradient,
        )}
      >
        <Icon className="h-6 w-6" />
      </div>

      <div className="min-w-0">
        <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
        <p className="text-xs text-slate-500 mt-1 line-clamp-2">{subtitle}</p>
      </div>

      <div className="flex items-center gap-1.5 mt-auto pt-1">
        {configured ? (
          <>
            <span className={cn("flex h-2 w-2 rounded-full", theme.bg)} />
            <span className={cn("text-xs font-medium", theme.text)}>Configured</span>
          </>
        ) : (
          <>
            <Circle className="h-2 w-2 text-slate-400 fill-slate-400" />
            <span className="text-xs font-medium text-slate-500">Not configured</span>
          </>
        )}
      </div>
    </button>
  );
}

function SectionHeader({
  icon: Icon,
  title,
  description,
  badge,
  theme,
}: {
  icon: React.ElementType;
  title: string;
  description: string;
  badge?: string;
  theme: Theme;
}) {
  return (
    <div
      className={cn(
        "flex flex-wrap items-start justify-between gap-4 rounded-2xl border bg-gradient-to-br p-5",
        theme.border,
        "from-white to-slate-50/50",
      )}
    >
      <div className="flex items-start gap-3 min-w-0">
        <div
          className={cn(
            "flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br text-white shadow-md",
            theme.gradient,
          )}
        >
          <Icon className="h-5 w-5" />
        </div>
        <div className="min-w-0">
          <h3 className="text-base font-semibold text-slate-900">{title}</h3>
          <p className="text-sm text-slate-500 mt-0.5 max-w-2xl">{description}</p>
        </div>
      </div>
      {badge && (
        <Badge variant="success" className="shrink-0">
          {badge}
        </Badge>
      )}
    </div>
  );
}

type SmsApi = UtilityIntegrationApiMeta & {
  configured?: boolean;
  cryptoConfigured?: boolean;
  username?: string | null;
  senderId?: string | null;
  hasPassword?: boolean;
  lastVerifiedAt?: string | null;
  dlrWebhookUrlHint?: string | null;
};

function SmsForm({
  scope,
  initial,
  onRefresh,
  isOwnCompanyUtility = false,
}: {
  scope: IntegrationScope;
  initial?: SmsApi;
  onRefresh: () => void;
  isOwnCompanyUtility?: boolean;
}) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [senderId, setSenderId] = useState("");
  const [testPhone, setTestPhone] = useState("");
  const [testMessage, setTestMessage] = useState("SkyProperty SMS test message");
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [sending, setSending] = useState(false);
  const [testFeedback, setTestFeedback] = useState<IntegrationFeedback | null>(null);
  const [customizing, setCustomizing] = useState(!isOwnCompanyUtility);

  const configured = Boolean(initial?.configured);
  const cryptoOk = initial?.cryptoConfigured !== false;
  const theme = THEMES.sms;
  const readOnly =
    scope === "utility" &&
    isOwnCompanyUtility &&
    Boolean(initial?.useCompanyDefaults && !customizing);

  useEffect(() => {
    if (!initial) return;
    setUsername(initial.username ?? "");
    setSenderId(initial.senderId ?? "");
    setPassword("");
    setCustomizing(!isOwnCompanyUtility);
  }, [initial, isOwnCompanyUtility]);

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (readOnly) return;
    setSaving(true);
    try {
      const body: Record<string, unknown> = {
        username: username.trim(),
        senderId: senderId.trim(),
      };
      if (password.trim()) body.apiPassword = password;
      const res = await saveSmsSettings(scope, body);
      if (!res.success) throw new Error(formatApiError(res.error));
      toast.success("SMS settings saved and verified with Hormuud");
      setPassword("");
      onRefresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save SMS");
    } finally {
      setSaving(false);
    }
  };

  const handleTestConnection = async () => {
    setTesting(true);
    setTestFeedback(null);
    try {
      const body: Record<string, unknown> = {};
      if (username.trim() && password.trim()) {
        body.username = username.trim();
        body.apiPassword = password;
      }
      const res = await testSmsConnection(scope, body);
      if (!res.success) throw new Error(formatApiError(res.error));
      setTestFeedback({
        variant: "success",
        title: "Connection verified",
        message: "Hormuud accepted your credentials and issued an access token.",
      });
    } catch (err) {
      setTestFeedback(integrationError("Connection failed", err));
    } finally {
      setTesting(false);
    }
  };

  const handleSendTest = async () => {
    if (!testPhone.trim() || !testMessage.trim()) {
      setTestFeedback({
        variant: "error",
        title: "Missing details",
        message: "Enter a recipient phone number and message before sending.",
      });
      return;
    }
    setSending(true);
    setTestFeedback(null);
    try {
      const body: Record<string, unknown> = {
        toPhone: testPhone.trim(),
        message: testMessage.trim(),
      };
      if (username.trim() && password.trim()) {
        body.username = username.trim();
        body.apiPassword = password;
      }
      const res = await sendSmsTest(scope, body);
      if (!res.success) throw new Error(formatApiError(res.error));
      setTestFeedback({
        variant: "success",
        title: "Test SMS sent",
        message: res.message || "Your test message was submitted to Hormuud successfully.",
      });
    } catch (err) {
      setTestFeedback(integrationError("Unable to send test SMS", err));
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="space-y-5">
      <UtilityIntegrationDefaultsBar
        scope={scope}
        channel="sms"
        meta={initial}
        customizing={customizing}
        onCustomizingChange={setCustomizing}
        onRefresh={onRefresh}
      />
      <SectionHeader
        icon={MessageSquare}
        title="Hormuud SMS API"
        description="Connect Hormuud portal credentials. Saving verifies a token with Hormuud before storing encrypted credentials."
        badge={configured ? "Configured with Hormuud" : undefined}
        theme={theme}
      />

      {!cryptoOk && (
        <Alert className="border-amber-200 bg-amber-50">
          <AlertCircle className="h-4 w-4 text-amber-700" />
          <AlertDescription className="text-amber-900">
            Set <code className="rounded bg-amber-100 px-1">SMS_CREDENTIALS_KEY</code> on the
            API server before credentials can be saved.
          </AlertDescription>
        </Alert>
      )}

      <form
        onSubmit={handleSave}
        className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-5"
      >
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5 max-w-3xl">
          <div className="space-y-2">
            <Label htmlFor="sms-username">API username</Label>
            <Input
              id="sms-username"
              autoComplete="off"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="Hormuud portal username"
              className="h-10"
              disabled={readOnly}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="sms-password">
              API password{" "}
              {initial?.hasPassword && (
                <span className="text-muted-foreground font-normal">(saved)</span>
              )}
            </Label>
            <Input
              id="sms-password"
              type="password"
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={
                initial?.hasPassword ? "Leave blank to keep existing" : "Required on first save"
              }
              className="h-10"
              disabled={readOnly}
            />
          </div>
          <div className="space-y-2 md:col-span-2">
            <Label htmlFor="sms-sender">Sender ID</Label>
            <Input
              id="sms-sender"
              value={senderId}
              onChange={(e) => setSenderId(e.target.value)}
              placeholder="Registered Hormuud sender name"
              className="h-10"
              disabled={readOnly}
            />
          </div>
        </div>

        {initial?.lastVerifiedAt && (
          <p className="text-xs text-slate-500">
            Last verified: {new Date(initial.lastVerifiedAt).toLocaleString()}
          </p>
        )}

        {initial?.dlrWebhookUrlHint && (
          <div className="rounded-lg bg-slate-50 p-3 text-xs text-slate-700">
            <span className="font-medium">DLR callback URL:</span>
            <p className="mt-1 break-all font-mono text-[11px]">{initial.dlrWebhookUrlHint}</p>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
          <p className="text-xs text-slate-500 flex items-center gap-1.5">
            Credentials encrypted at rest
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={handleTestConnection}
              disabled={testing || (!initial?.hasPassword && (!username.trim() || !password.trim()))}
            >
              {testing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Zap className="h-4 w-4 mr-1" />}
              Test connection
            </Button>
            <Button
              type="submit"
              disabled={
                readOnly ||
                saving ||
                !cryptoOk ||
                !username.trim() ||
                !senderId.trim() ||
                (!initial?.hasPassword && !password.trim())
              }
              className={theme.button}
            >
              {saving ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <Save className="h-4 w-4 mr-2" />}
              Save SMS settings
            </Button>
          </div>
        </div>
      </form>

      <IntegrationFeedbackBanner
        feedback={testFeedback}
        onDismiss={() => setTestFeedback(null)}
      />

      <div className="rounded-2xl border border-violet-200/60 bg-violet-50/30 p-6 space-y-4">
        <div>
          <h4 className="text-sm font-semibold text-slate-900">Send test SMS</h4>
          <p className="text-xs text-slate-500 mt-0.5">
            Sends a real message through Hormuud to confirm delivery is working.
          </p>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-2">
            <Label htmlFor="sms-test-phone">Recipient phone</Label>
            <Input
              id="sms-test-phone"
              value={testPhone}
              onChange={(e) => setTestPhone(e.target.value)}
              placeholder="+25261XXXXXXX"
              className="h-10 bg-white"
            />
          </div>
          <div className="space-y-2 md:col-span-2">
            <Label htmlFor="sms-test-msg">Message</Label>
            <Textarea
              id="sms-test-msg"
              rows={2}
              value={testMessage}
              onChange={(e) => setTestMessage(e.target.value)}
              className="resize-none bg-white"
            />
          </div>
        </div>
        <Button
          type="button"
          onClick={handleSendTest}
          disabled={sending || !configured}
          className={theme.button}
        >
          {sending ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <Send className="h-4 w-4 mr-2" />}
          Send test SMS
        </Button>
      </div>
    </div>
  );
}

type EmailApi = UtilityIntegrationApiMeta & {
  configured?: boolean;
  provider?: string;
  fromEmail?: string | null;
  fromName?: string | null;
  hasApiKey?: boolean;
  emailLastVerifiedAt?: string | null;
  domainHint?: string | null;
};

function EmailForm({
  scope,
  initial,
  onRefresh,
  isOwnCompanyUtility = false,
}: {
  scope: IntegrationScope;
  initial?: EmailApi;
  onRefresh: () => void;
  isOwnCompanyUtility?: boolean;
}) {
  const [apiKey, setApiKey] = useState("");
  const [fromEmail, setFromEmail] = useState("");
  const [fromName, setFromName] = useState("");
  const [testTo, setTestTo] = useState("");
  const [testSubject, setTestSubject] = useState("SkyProperty test email");
  const [testMessage, setTestMessage] = useState(
    "This is a test message from your SkyProperty Resend integration settings.",
  );
  const [saving, setSaving] = useState(false);
  const [sending, setSending] = useState(false);
  const [testFeedback, setTestFeedback] = useState<IntegrationFeedback | null>(null);
  const [customizing, setCustomizing] = useState(!isOwnCompanyUtility);

  const configured = Boolean(initial?.configured);
  const theme = THEMES.email;
  const readOnly =
    scope === "utility" &&
    isOwnCompanyUtility &&
    Boolean(initial?.useCompanyDefaults && !customizing);

  useEffect(() => {
    if (!initial) return;
    setFromEmail(initial.fromEmail ?? "");
    setFromName(initial.fromName ?? "");
    setApiKey("");
    setCustomizing(!isOwnCompanyUtility);
  }, [initial, isOwnCompanyUtility]);

  const emailPayload = () => ({
    fromEmail: fromEmail.trim(),
    fromName: fromName.trim() || null,
    ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
  });

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (readOnly) return;
    setSaving(true);
    try {
      const res = await saveEmailSettings(scope, emailPayload());
      if (!res.success) throw new Error(formatApiError(res.error));
      toast.success("Email settings saved and Resend API key verified");
      setApiKey("");
      onRefresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save email");
    } finally {
      setSaving(false);
    }
  };

  const handleSendTest = async () => {
    if (!testTo.trim() || !testMessage.trim()) {
      setTestFeedback({
        variant: "error",
        title: "Missing details",
        message: "Enter a recipient email and message before sending.",
      });
      return;
    }
    setSending(true);
    setTestFeedback(null);
    try {
      const res = await testEmailSettings(scope, {
        to: testTo.trim(),
        subject: testSubject.trim() || "SkyProperty test email",
        message: testMessage.trim(),
        ...emailPayload(),
      });
      if (!res.success) throw new Error(formatApiError(res.error));
      setTestFeedback({
        variant: "success",
        title: "Test email sent",
        message: res.message || "Your test email was delivered successfully.",
      });
      onRefresh();
    } catch (err) {
      setTestFeedback(integrationError("Unable to send test email", err));
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="space-y-5">
      <UtilityIntegrationDefaultsBar
        scope={scope}
        channel="email"
        meta={initial}
        customizing={customizing}
        onCustomizingChange={setCustomizing}
        onRefresh={onRefresh}
      />
      <SectionHeader
        icon={Mail}
        title="Email (Resend)"
        description="Outgoing mail for invoices, lease notices, reminders, and system alerts via Resend."
        badge={configured ? "Resend configured" : undefined}
        theme={theme}
      />

      <form
        onSubmit={handleSave}
        className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-5"
      >
        <div className="space-y-2">
          <Label htmlFor="email-api-key">
            Resend API key{" "}
            {initial?.hasApiKey && (
              <span className="text-muted-foreground font-normal">(saved)</span>
            )}
          </Label>
          <div className="relative">
            <KeyRound className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <Input
              id="email-api-key"
              type="password"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder={
                initial?.hasApiKey ? "Leave blank to keep existing" : "re_xxxxxxxx"
              }
              className="h-10 pl-9 font-mono text-sm"
              autoComplete="off"
              disabled={readOnly}
            />
          </div>
          <p className="text-xs text-slate-500">
            Create an API key in the{" "}
            <a
              href="https://resend.com/api-keys"
              target="_blank"
              rel="noreferrer"
              className="text-blue-600 underline-offset-2 hover:underline"
            >
              Resend dashboard
            </a>
            .
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <div className="space-y-2">
            <Label htmlFor="email-from">From email</Label>
            <div className="relative">
              <AtSign className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
              <Input
                id="email-from"
                type="email"
                value={fromEmail}
                onChange={(e) => setFromEmail(e.target.value)}
                placeholder="noreply@yourcompany.com"
                className="h-10 pl-9"
                disabled={readOnly}
              />
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="email-from-name">From name</Label>
            <Input
              id="email-from-name"
              value={fromName}
              onChange={(e) => setFromName(e.target.value)}
              placeholder="Property Management"
              className="h-10"
              disabled={readOnly}
            />
          </div>
        </div>

        <p className="text-xs text-slate-500 rounded-xl border border-slate-100 bg-slate-50 px-4 py-3">
          {initial?.domainHint ||
            "Verify your sending domain in the Resend dashboard before using a custom From address."}
        </p>

        {initial?.emailLastVerifiedAt && (
          <p className="text-xs text-slate-500">
            Last verified: {new Date(initial.emailLastVerifiedAt).toLocaleString()}
          </p>
        )}

        <div className="flex items-center justify-between gap-3 pt-2 border-t border-slate-100">
          <p className="text-xs text-slate-500 flex items-center gap-1.5">
            <Shield className="h-3.5 w-3.5 text-blue-500" />
            API keys encrypted at rest
          </p>
          <Button
            type="submit"
            disabled={
              readOnly ||
              saving ||
              !fromEmail.trim() ||
              (!initial?.hasApiKey && !apiKey.trim())
            }
            className={theme.button}
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <KeyRound className="h-4 w-4 mr-2" />}
            Save email settings
          </Button>
        </div>
      </form>

      <div className="rounded-2xl border border-blue-200/60 bg-blue-50/30 p-6 space-y-4">
        <div>
          <h4 className="text-sm font-semibold text-slate-900">Send test email</h4>
          <p className="text-xs text-slate-500 mt-0.5">
            Enter a recipient and message — uses saved credentials or the values above.
          </p>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-2 md:col-span-2">
            <Label htmlFor="email-test-to">Recipient email</Label>
            <Input
              id="email-test-to"
              type="email"
              value={testTo}
              onChange={(e) => setTestTo(e.target.value)}
              placeholder="you@example.com"
              className="h-10 bg-white"
            />
          </div>
          <div className="space-y-2 md:col-span-2">
            <Label htmlFor="email-test-subject">Subject</Label>
            <Input
              id="email-test-subject"
              value={testSubject}
              onChange={(e) => setTestSubject(e.target.value)}
              className="h-10 bg-white"
            />
          </div>
          <div className="space-y-2 md:col-span-2">
            <Label htmlFor="email-test-body">Message</Label>
            <Textarea
              id="email-test-body"
              rows={3}
              value={testMessage}
              onChange={(e) => setTestMessage(e.target.value)}
              className="resize-none bg-white"
            />
          </div>
        </div>
        <Button
          type="button"
          onClick={handleSendTest}
          disabled={sending || (!configured && !apiKey.trim())}
          className={theme.button}
        >
          {sending ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <Send className="h-4 w-4 mr-2" />}
          Send test email
        </Button>
        <IntegrationFeedbackBanner
          feedback={testFeedback}
          onDismiss={() => setTestFeedback(null)}
        />
      </div>
    </div>
  );
}

type WaafiPayApi = {
  configured?: boolean;
  cryptoConfigured?: boolean;
  merchantUid?: string;
  apiUserId?: string;
  environment?: "SANDBOX" | "PRODUCTION";
  apiUrl?: string;
  defaultCurrency?: string;
  apiKeyConfigured?: boolean;
  lastVerifiedAt?: string | null;
  webhookUrlHint?: string;
  webhookSecretConfigured?: boolean;
  webhookSigningSecretConfigured?: boolean;
};

function WaafiPayForm({
  initial,
  onRefresh,
}: {
  initial?: WaafiPayApi;
  onRefresh: () => void;
}) {
  const [merchantUid, setMerchantUid] = useState("");
  const [apiUserId, setApiUserId] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [webhookSigningSecret, setWebhookSigningSecret] = useState("");
  const [environment, setEnvironment] = useState<"SANDBOX" | "PRODUCTION">("SANDBOX");
  const [apiUrl, setApiUrl] = useState("");
  const [defaultCurrency, setDefaultCurrency] = useState("USD");
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testFeedback, setTestFeedback] = useState<IntegrationFeedback | null>(null);

  const configured = Boolean(initial?.configured);
  const cryptoOk = initial?.cryptoConfigured !== false;
  const theme = THEMES.waafipay;

  useEffect(() => {
    if (!initial) return;
    setMerchantUid(initial.merchantUid ?? "");
    setApiUserId(initial.apiUserId ?? "");
    setEnvironment(initial.environment ?? "SANDBOX");
    setApiUrl(initial.apiUrl ?? "");
    setDefaultCurrency(initial.defaultCurrency ?? "USD");
    setApiKey("");
    setWebhookSigningSecret("");
  }, [initial]);

  const buildBody = (): Record<string, unknown> => {
    const body: Record<string, unknown> = {
      merchantUid: merchantUid.trim(),
      apiUserId: apiUserId.trim(),
      environment,
      defaultCurrency: defaultCurrency.trim().toUpperCase(),
    };
    if (apiKey.trim()) body.apiKey = apiKey.trim();
    if (apiUrl !== undefined) body.apiUrl = apiUrl.trim();
    if (webhookSigningSecret.trim()) {
      body.webhookSigningSecret = webhookSigningSecret.trim();
    }
    return body;
  };

  const copyWebhookUrl = async () => {
    if (!initial?.webhookUrlHint) return;
    try {
      await navigator.clipboard.writeText(initial.webhookUrlHint);
      toast.success("Webhook URL copied");
    } catch {
      toast.error("Could not copy URL");
    }
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setTestFeedback(null);
    try {
      const res = await saveWaafiPaySettings(buildBody());
      if (!res.success) throw new Error(formatApiError(res.error));
      toast.success("WaafiPay credentials saved and verified");
      setApiKey("");
      onRefresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save WaafiPay settings");
    } finally {
      setSaving(false);
    }
  };

  const handleTestConnection = async () => {
    setTesting(true);
    setTestFeedback(null);
    try {
      const res = await testWaafiPayConnection(buildBody());
      if (!res.success) throw new Error(formatApiError(res.error));
      setTestFeedback({
        variant: "success",
        title: "Connection verified",
        message:
          (typeof res.message === "string" && res.message) ||
          "WaafiPay accepted your merchant credentials.",
      });
    } catch (err) {
      setTestFeedback(integrationError("Connection failed", err));
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="space-y-5">
      <SectionHeader
        icon={CreditCard}
        title="WaafiPay — Online payments"
        description="Connect your company's WaafiPay merchant credentials for rent, invoices, and mobile wallet collections."
        badge={configured ? "Configured with WaafiPay" : undefined}
        theme={theme}
      />

      {!cryptoOk && (
        <Alert className="border-amber-200 bg-amber-50">
          <AlertCircle className="h-4 w-4 text-amber-700" />
          <AlertDescription className="text-amber-900">
            Set <code className="rounded bg-amber-100 px-1">SMS_CREDENTIALS_KEY</code> on the
            API server before payment credentials can be saved.
          </AlertDescription>
        </Alert>
      )}

      <form
        onSubmit={handleSave}
        className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-5"
      >
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5 max-w-3xl">
          <div className="space-y-2 md:col-span-2">
            <Label htmlFor="waafi-merchant">Merchant UID</Label>
            <Input
              id="waafi-merchant"
              autoComplete="off"
              value={merchantUid}
              onChange={(e) => setMerchantUid(e.target.value)}
              placeholder="From your WaafiPay merchant portal"
              className="h-10"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="waafi-api-user">API user ID</Label>
            <Input
              id="waafi-api-user"
              autoComplete="off"
              value={apiUserId}
              onChange={(e) => setApiUserId(e.target.value)}
              placeholder="Merchant API user"
              className="h-10"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="waafi-api-key">
              API key{" "}
              {initial?.apiKeyConfigured && (
                <span className="text-muted-foreground font-normal">(saved)</span>
              )}
            </Label>
            <Input
              id="waafi-api-key"
              type="password"
              autoComplete="new-password"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder={
                initial?.apiKeyConfigured ? "Leave blank to keep existing" : "Required on first save"
              }
              className="h-10"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="waafi-environment">Environment</Label>
            <Select
              value={environment}
              onValueChange={(v) => setEnvironment(v as "SANDBOX" | "PRODUCTION")}
            >
              <SelectTrigger id="waafi-environment" className="h-10">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="SANDBOX">Sandbox (testing)</SelectItem>
                <SelectItem value="PRODUCTION">Production (live payments)</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="waafi-currency">Default currency</Label>
            <Input
              id="waafi-currency"
              value={defaultCurrency}
              onChange={(e) => setDefaultCurrency(e.target.value.toUpperCase())}
              maxLength={3}
              className="h-10 uppercase"
            />
          </div>
          <div className="space-y-2 md:col-span-2">
            <Label htmlFor="waafi-api-url">API URL override (optional)</Label>
            <Input
              id="waafi-api-url"
              value={apiUrl}
              onChange={(e) => setApiUrl(e.target.value)}
              placeholder="Leave empty for default sandbox/production URL"
              className="h-10"
            />
          </div>
        </div>

        {initial?.lastVerifiedAt && (
          <p className="text-xs text-slate-500">
            Last verified: {new Date(initial.lastVerifiedAt).toLocaleString()}
          </p>
        )}

        {initial?.webhookUrlHint && (
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600 space-y-2">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <p className="font-medium text-slate-800">Webhook URL (register in WaafiPay)</p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 text-xs"
                onClick={copyWebhookUrl}
              >
                Copy URL
              </Button>
            </div>
            <p className="break-all font-mono">{initial.webhookUrlHint}</p>
            <ol className="list-decimal list-inside space-y-1 text-slate-600">
              <li>
                Set <code className="rounded bg-slate-200 px-1">API_PUBLIC_URL</code> on the API
                server to your public HTTPS domain before saving.
              </li>
              <li>
                Register this URL in WaafiPay via{" "}
                <code className="rounded bg-slate-200 px-1">WEBHOOK_REGISTER</code> (Hosted
                Payment Page credentials).
              </li>
              <li>
                Copy the signing secret WaafiPay returns once and paste it below, then save again.
              </li>
              <li>
                WaafiPay sends a <code className="rounded bg-slate-200 px-1">webhook.test</code>{" "}
                ping on registration — your endpoint must return 200 OK.
              </li>
            </ol>
            {initial.webhookSigningSecretConfigured ? (
              <p className="text-emerald-700">Webhook signing secret is configured.</p>
            ) : (
              <p className="text-amber-700">
                Webhook signing secret not set — HPP payment notifications will be rejected until
                you paste the secret from WaafiPay.
              </p>
            )}
          </div>
        )}

        <div className="space-y-2 md:col-span-2">
          <Label htmlFor="waafi-webhook-secret">
            Webhook signing secret{" "}
            {initial?.webhookSigningSecretConfigured && (
              <span className="text-muted-foreground font-normal">(saved)</span>
            )}
          </Label>
          <Input
            id="waafi-webhook-secret"
            type="password"
            autoComplete="new-password"
            value={webhookSigningSecret}
            onChange={(e) => setWebhookSigningSecret(e.target.value)}
            placeholder={
              initial?.webhookSigningSecretConfigured
                ? "Leave blank to keep existing"
                : "Paste secret from WaafiPay WEBHOOK_REGISTER response"
            }
            className="h-10"
          />
          <p className="text-xs text-slate-500">
            Used to verify <code className="rounded bg-slate-100 px-1">X-Webhook-Signature</code>{" "}
            on incoming events. WaafiPay only shows this once when you register the webhook URL.
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
          <p className="text-xs text-slate-500 flex items-center gap-1.5">
            <Shield className="h-3.5 w-3.5 text-teal-500" />
            Credentials encrypted at rest · per company
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={handleTestConnection}
              disabled={
                testing ||
                !merchantUid.trim() ||
                !apiUserId.trim() ||
                (!initial?.apiKeyConfigured && !apiKey.trim())
              }
            >
              {testing ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Zap className="h-4 w-4 mr-1" />
              )}
              Test connection
            </Button>
            <Button
              type="submit"
              disabled={
                saving ||
                !cryptoOk ||
                !merchantUid.trim() ||
                !apiUserId.trim() ||
                (!initial?.apiKeyConfigured && !apiKey.trim())
              }
              className={theme.button}
            >
              {saving ? (
                <Loader2 className="h-4 w-4 animate-spin mr-2" />
              ) : (
                <Save className="h-4 w-4 mr-2" />
              )}
              Save payment settings
            </Button>
          </div>
        </div>
      </form>

      <IntegrationFeedbackBanner
        feedback={testFeedback}
        onDismiss={() => setTestFeedback(null)}
      />
    </div>
  );
}

export type IntegrationSetupSectionProps = {
  scope?: IntegrationScope;
  companyName?: string;
  isOwnCompanyUtility?: boolean;
};

export function IntegrationSetupSection({
  scope = "platform",
  companyName,
  isOwnCompanyUtility = false,
}: IntegrationSetupSectionProps) {
  const [active, setActive] = useState<IntegrationKey>("sms");
  const [mountedTabs, setMountedTabs] = useState<Set<IntegrationKey>>(
    () => new Set(["sms"]),
  );
  const queryClient = useQueryClient();
  const meta = scopeLabel(scope, companyName);

  const { data, isLoading, isError, error } = useQuery({
    queryKey: ["integration-settings", scope],
    queryFn: async () => {
      const [emailRes, smsRes, waRes, waafiRes] = await Promise.all([
        fetchEmailSettings(scope),
        fetchSmsSettings(scope),
        fetchWhatsAppSettings(scope),
        scope === "company"
          ? fetchWaafiPaySettings()
          : Promise.resolve({ success: true as const, data: { configured: false } }),
      ]);

      const rateLimited = [emailRes, smsRes, waRes, waafiRes].some(
        (res) => "status" in res && res.status === 429,
      );
      if (rateLimited) {
        const err = new Error("Too many requests. Please wait a moment.");
        (err as Error & { isRateLimit?: boolean }).isRateLimit = true;
        throw err;
      }

      if (!emailRes.success) throw new Error(formatApiError(emailRes.error));
      if (!smsRes.success) throw new Error(formatApiError(smsRes.error));
      if (!waRes.success) throw new Error(formatApiError(waRes.error));
      if (scope === "company" && !waafiRes.success) {
        throw new Error(formatApiError(waafiRes.error));
      }
      return {
        email: emailRes.data as EmailApi,
        sms: smsRes.data as SmsApi,
        whatsapp: waRes.data as { configured?: boolean; webStatus?: string },
        waafipay: (waafiRes.data ?? {}) as WaafiPayApi,
      };
    },
    staleTime: 30_000,
    placeholderData: (previousData) => previousData,
    retry: (failureCount, err) => {
      if ((err as Error & { isRateLimit?: boolean }).isRateLimit) return false;
      return failureCount < 1;
    },
  });

  const refresh = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: ["integration-settings", scope] });
  }, [queryClient, scope]);

  const selectTab = useCallback((key: IntegrationKey) => {
    setActive(key);
    setMountedTabs((prev) => {
      if (prev.has(key)) return prev;
      const next = new Set(prev);
      next.add(key);
      return next;
    });
  }, []);

  const integrations: {
    key: IntegrationKey;
    title: string;
    subtitle: string;
    icon: React.ElementType;
    theme: Theme;
    configured: boolean;
  }[] = [
    {
      key: "sms",
      title: "SMS — Hormuud",
      subtitle: "Transactional text messages to tenants and staff",
      icon: MessageSquare,
      theme: THEMES.sms,
      configured: Boolean(data?.sms?.configured),
    },
    {
      key: "whatsapp",
      title: "WhatsApp Web",
      subtitle: "Link your phone with a QR code — like WhatsApp Web",
      icon: Phone,
      theme: THEMES.whatsapp,
      configured:
        Boolean(data?.whatsapp?.configured) || data?.whatsapp?.webStatus === "ready",
    },
    {
      key: "email",
      title: "Email — Resend",
      subtitle: "Outgoing mail for invoices, notices, and alerts",
      icon: Mail,
      theme: THEMES.email,
      configured: Boolean(data?.email?.configured),
    },
    ...(scope === "company"
      ? [
          {
            key: "waafipay" as const,
            title: "WaafiPay",
            subtitle: "Mobile wallet payments for rent and online collections",
            icon: CreditCard,
            theme: THEMES.waafipay,
            configured: Boolean(data?.waafipay?.configured),
          },
        ]
      : []),
  ];

  const ScopeIcon = meta.icon;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4 rounded-2xl border border-slate-200 bg-gradient-to-r from-slate-50 to-white p-5">
        <div className="flex items-start gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-slate-900 text-white shadow-md">
            <ScopeIcon className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-slate-900">{meta.title}</h2>
            <p className="text-sm text-slate-500 mt-0.5 max-w-2xl">{meta.subtitle}</p>
          </div>
        </div>
        <Badge variant="outline" className="shrink-0">
          {meta.badge}
        </Badge>
      </div>

      {isLoading && !data ? (
        <div className="flex items-center justify-center py-16 text-slate-500 gap-2">
          <Loader2 className="h-5 w-5 animate-spin" />
          Loading integration settings…
        </div>
      ) : (
        <>
          {isError && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
              {error instanceof Error ? error.message : "Unable to refresh integration status."}
            </div>
          )}
          <div
            className={cn(
              "grid grid-cols-1 sm:grid-cols-2 gap-4",
              scope === "company" ? "lg:grid-cols-4" : "lg:grid-cols-3",
            )}
          >
            {integrations.map((item) => (
              <IntegrationPickerCard
                key={item.key}
                active={active === item.key}
                configured={item.configured}
                icon={item.icon}
                title={item.title}
                subtitle={item.subtitle}
                theme={item.theme}
                onClick={() => selectTab(item.key)}
              />
            ))}
          </div>

          <div className="pt-2">
            {mountedTabs.has("sms") && (
              <div className={active === "sms" ? undefined : "hidden"}>
                <SmsForm
                  scope={scope}
                  initial={data?.sms}
                  onRefresh={refresh}
                  isOwnCompanyUtility={isOwnCompanyUtility}
                />
              </div>
            )}
            {mountedTabs.has("whatsapp") && (
              <div className={active === "whatsapp" ? undefined : "hidden"}>
                <WhatsAppWebPanel
                  scope={scope}
                  onRefresh={refresh}
                  isOwnCompanyUtility={isOwnCompanyUtility}
                />
              </div>
            )}
            {mountedTabs.has("email") && (
              <div className={active === "email" ? undefined : "hidden"}>
                <EmailForm
                  scope={scope}
                  initial={data?.email}
                  onRefresh={refresh}
                  isOwnCompanyUtility={isOwnCompanyUtility}
                />
              </div>
            )}
            {scope === "company" && mountedTabs.has("waafipay") && (
              <div className={active === "waafipay" ? undefined : "hidden"}>
                <WaafiPayForm initial={data?.waafipay} onRefresh={refresh} />
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
