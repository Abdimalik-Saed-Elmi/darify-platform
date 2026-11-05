"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import QRCode from "qrcode";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import {
  Phone,
  Loader2,
  Send,
  LogOut,
  Smartphone,
  CheckCircle2,
  QrCode,
  RefreshCw,
  Shield,
} from "lucide-react";
import { formatApiError } from "@/lib/format-api-error";
import {
  IntegrationFeedbackBanner,
  type IntegrationFeedback,
} from "./IntegrationFeedbackBanner";
import {
  type IntegrationScope,
  connectWhatsAppWeb,
  disconnectWhatsAppWeb,
  fetchWhatsAppSettings,
  saveWhatsAppSettings,
  sendWhatsAppTest,
} from "./integration-api";
import {
  UtilityIntegrationDefaultsBar,
  type UtilityIntegrationApiMeta,
} from "./UtilityIntegrationDefaultsBar";

type WhatsAppApi = UtilityIntegrationApiMeta & {
  configured?: boolean;
  enabled?: boolean;
  webStatus?: string;
  qrCode?: string;
  linkedPhone?: string | null;
  linkedPushName?: string | null;
  lastConnectedAt?: string | null;
  error?: string;
};

const POLL_STATUSES = new Set(["initializing", "qr", "authenticating"]);

function formatPhone(phone?: string | null) {
  if (!phone) return "—";
  if (phone.startsWith("252")) return `+${phone}`;
  return phone;
}

function integrationError(title: string, err: unknown): IntegrationFeedback {
  return {
    variant: "error",
    title,
    message: err instanceof Error ? err.message : "Something went wrong. Please try again.",
  };
}

export function WhatsAppWebPanel({
  scope,
  onRefresh,
  isOwnCompanyUtility = false,
}: {
  scope: IntegrationScope;
  onRefresh?: () => void;
  isOwnCompanyUtility?: boolean;
}) {
  const queryClient = useQueryClient();
  const syncedReadyRef = useRef(false);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [testPhone, setTestPhone] = useState("");
  const [testMessage, setTestMessage] = useState("SkyProperty WhatsApp test message");
  const [testFeedback, setTestFeedback] = useState<IntegrationFeedback | null>(null);
  const [actionFeedback, setActionFeedback] = useState<IntegrationFeedback | null>(null);
  const [customizing, setCustomizing] = useState(!isOwnCompanyUtility);

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ["whatsapp-web", scope],
    queryFn: async () => {
      const res = await fetchWhatsAppSettings(scope);
      if (!res.success || !res.data) {
        if (res.status === 429) {
          const err = new Error("Too many requests. Please wait a moment.");
          (err as Error & { isRateLimit?: boolean }).isRateLimit = true;
          throw err;
        }
        throw new Error(formatApiError(res.error));
      }
      return res.data as WhatsAppApi;
    },
    initialData: () => {
      const cached = queryClient.getQueryData<{
        whatsapp?: WhatsAppApi;
      }>(["integration-settings", scope]);
      return cached?.whatsapp;
    },
    staleTime: 10_000,
    retry: (failureCount, error) => {
      if ((error as Error & { isRateLimit?: boolean }).isRateLimit) return false;
      return failureCount < 1;
    },
    refetchInterval: (query) => {
      if (query.state.error) return false;
      const status = (query.state.data as WhatsAppApi | undefined)?.webStatus;
      return status && POLL_STATUSES.has(status) ? 6000 : false;
    },
  });

  useEffect(() => {
    const qr = data?.qrCode;
    if (!qr) {
      setQrDataUrl(null);
      return;
    }
    let cancelled = false;
    void QRCode.toDataURL(qr, {
      width: 280,
      margin: 2,
      color: { dark: "#111827", light: "#ffffff" },
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl(null);
      });
    return () => {
      cancelled = true;
    };
  }, [data?.qrCode]);

  useEffect(() => {
    if (!isOwnCompanyUtility) {
      setCustomizing(true);
    }
  }, [isOwnCompanyUtility, data?.useCompanyDefaults]);

  useEffect(() => {
    if (data?.webStatus !== "ready") {
      syncedReadyRef.current = false;
      return;
    }
    if (syncedReadyRef.current) return;
    syncedReadyRef.current = true;

    queryClient.setQueryData(
      ["integration-settings", scope],
      (old: { whatsapp?: { configured?: boolean; webStatus?: string } } | undefined) =>
        old
          ? {
              ...old,
              whatsapp: {
                ...old.whatsapp,
                configured: true,
                webStatus: "ready",
              },
            }
          : old,
    );
  }, [data?.webStatus, queryClient, scope]);

  const invalidate = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: ["whatsapp-web", scope] });
  }, [queryClient, scope]);

  const connectMutation = useMutation({
    mutationFn: () => connectWhatsAppWeb(scope),
    onSuccess: (res) => {
      if (!res.success) throw new Error(formatApiError(res.error));
      setActionFeedback({
        variant: "success",
        title: "Linking started",
        message: res.message || "Open WhatsApp on your phone and scan the QR code.",
      });
      invalidate();
      onRefresh?.();
    },
    onError: (err) => setActionFeedback(integrationError("Unable to start linking", err)),
  });

  const disconnectMutation = useMutation({
    mutationFn: () => disconnectWhatsAppWeb(scope),
    onSuccess: (res) => {
      if (!res.success) throw new Error(formatApiError(res.error));
      setActionFeedback({
        variant: "success",
        title: "Disconnected",
        message: "WhatsApp Web session has been removed from this workspace.",
      });
      invalidate();
    },
    onError: (err) => setActionFeedback(integrationError("Unable to disconnect", err)),
  });

  const toggleMutation = useMutation({
    mutationFn: (enabled: boolean) => saveWhatsAppSettings(scope, { enabled }),
    onSuccess: () => {
      invalidate();
      onRefresh?.();
    },
    onError: (err) => setActionFeedback(integrationError("Unable to update setting", err)),
  });

  const sendTestMutation = useMutation({
    mutationFn: () =>
      sendWhatsAppTest(scope, {
        toPhone: testPhone.trim(),
        message: testMessage.trim(),
      }),
    onSuccess: (res) => {
      if (!res.success) throw new Error(formatApiError(res.error));
      setTestFeedback({
        variant: "success",
        title: "Message sent",
        message: res.message || "Your test WhatsApp was delivered.",
      });
    },
    onError: (err) => setTestFeedback(integrationError("Unable to send message", err)),
  });

  const status = data?.webStatus ?? "disconnected";
  const isReady = status === "ready";
  const isLinking = POLL_STATUSES.has(status);
  const isFailed = status === "failed";
  const readOnly =
    scope === "utility" &&
    isOwnCompanyUtility &&
    Boolean(data?.useCompanyDefaults && !customizing);

  const refreshAll = useCallback(() => {
    invalidate();
    onRefresh?.();
  }, [invalidate, onRefresh]);

  if (isLoading && !data) {
    return (
      <div className="flex items-center justify-center py-16 text-slate-500 gap-2">
        <Loader2 className="h-5 w-5 animate-spin" />
        Loading WhatsApp…
      </div>
    );
  }

  if (isError && !data) {
    return (
      <div className="rounded-2xl border border-amber-200 bg-amber-50 p-8 text-center space-y-4">
        <p className="text-sm font-medium text-amber-900">
          {error instanceof Error ? error.message : "Unable to load WhatsApp settings."}
        </p>
        <Button variant="outline" onClick={() => void refetch()}>
          <RefreshCw className="h-4 w-4 mr-2" />
          Try again
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <UtilityIntegrationDefaultsBar
        scope={scope}
        channel="whatsapp"
        meta={data}
        customizing={customizing}
        onCustomizingChange={setCustomizing}
        onRefresh={refreshAll}
      />
      <div className="relative overflow-hidden rounded-2xl border border-emerald-200/70 bg-gradient-to-br from-[#075E54] via-[#128C7E] to-[#25D366] p-6 text-white shadow-lg">
        <div className="absolute -right-8 -top-8 h-40 w-40 rounded-full bg-white/10 blur-2xl" />
        <div className="relative flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-start gap-4">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-white/15 ring-1 ring-white/25 backdrop-blur-sm">
              <Phone className="h-7 w-7" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-xl font-semibold tracking-tight">WhatsApp Web</h3>
                <Badge className="bg-white/15 text-white border-white/20 hover:bg-white/15">
                  QR link
                </Badge>
              </div>
              <p className="mt-1 max-w-xl text-sm text-emerald-50/90">
                Connect the same way as WhatsApp Web — scan a QR code from your phone. No Meta
                developer tokens required.
              </p>
            </div>
          </div>
          <div className="rounded-xl border border-white/15 bg-black/15 px-4 py-3 backdrop-blur-sm">
            <p className="text-xs uppercase tracking-wide text-emerald-100/80">Status</p>
            <p className="mt-0.5 text-sm font-semibold capitalize">
              {isReady ? "Connected" : isLinking ? "Waiting for scan…" : isFailed ? "Failed" : "Not linked"}
            </p>
          </div>
        </div>
      </div>

      <IntegrationFeedbackBanner
        feedback={actionFeedback}
        onDismiss={() => setActionFeedback(null)}
      />

      {data?.error && isFailed && (
        <IntegrationFeedbackBanner
          feedback={{
            variant: "error",
            title: "Connection failed",
            message: data.error,
          }}
          onDismiss={() => void refetch()}
        />
      )}

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-5">
        <div className="xl:col-span-2">
          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm h-full">
            {!isReady && !isLinking && (
              <div className="flex h-full min-h-[320px] flex-col items-center justify-center text-center">
                <div className="mb-5 flex h-16 w-16 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600">
                  <QrCode className="h-8 w-8" />
                </div>
                <h4 className="text-lg font-semibold text-slate-900">Link WhatsApp device</h4>
                <p className="mt-2 max-w-sm text-sm text-slate-500">
                  Generate a secure QR code, then scan it from WhatsApp → Linked devices on your
                  phone.
                </p>
                <Button
                  className="mt-6 bg-[#128C7E] hover:bg-[#075E54]"
                  onClick={() => connectMutation.mutate()}
                  disabled={connectMutation.isPending || readOnly}
                >
                  {connectMutation.isPending ? (
                    <Loader2 className="h-4 w-4 animate-spin mr-2" />
                  ) : (
                    <Smartphone className="h-4 w-4 mr-2" />
                  )}
                  Link with QR code
                </Button>
              </div>
            )}

            {isLinking && (
              <div className="flex min-h-[320px] flex-col items-center justify-center text-center">
                {qrDataUrl ? (
                  <>
                    <div className="rounded-2xl border-4 border-emerald-100 bg-white p-3 shadow-inner">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={qrDataUrl}
                        alt="WhatsApp Web QR code"
                        className="h-[280px] w-[280px] rounded-xl"
                      />
                    </div>
                    <p className="mt-5 text-sm font-medium text-slate-900">
                      Scan with your phone
                    </p>
                    <ol className="mt-3 space-y-1.5 text-left text-xs text-slate-500">
                      <li>1. Open WhatsApp on your phone</li>
                      <li>2. Tap Menu ⋮ → Linked devices → Link a device</li>
                      <li>3. Point your camera at this QR code</li>
                    </ol>
                    <div className="mt-4 flex items-center gap-2 text-xs text-emerald-700">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      Waiting for connection…
                    </div>
                  </>
                ) : (
                  <div className="flex flex-col items-center gap-3">
                    <Loader2 className="h-8 w-8 animate-spin text-emerald-600" />
                    <p className="text-sm text-slate-600">Preparing QR code…</p>
                  </div>
                )}
              </div>
            )}

            {isReady && (
              <div className="flex min-h-[320px] flex-col justify-between">
                <div>
                  <div className="flex items-center gap-3">
                    <div className="flex h-12 w-12 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">
                      <CheckCircle2 className="h-6 w-6" />
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-slate-900">Device linked</p>
                      <p className="text-xs text-slate-500">
                        {data?.linkedPushName || "WhatsApp account"}
                      </p>
                    </div>
                  </div>
                  <div className="mt-6 space-y-3 rounded-xl bg-slate-50 p-4 text-sm">
                    <div className="flex justify-between gap-3">
                      <span className="text-slate-500">Phone</span>
                      <span className="font-medium text-slate-900">
                        {formatPhone(data?.linkedPhone)}
                      </span>
                    </div>
                    {data?.lastConnectedAt && (
                      <div className="flex justify-between gap-3">
                        <span className="text-slate-500">Linked</span>
                        <span className="font-medium text-slate-900">
                          {new Date(data.lastConnectedAt).toLocaleString()}
                        </span>
                      </div>
                    )}
                  </div>
                </div>
                <Button
                  variant="outline"
                  className="mt-6 w-full border-red-200 text-red-700 hover:bg-red-50 hover:text-red-800"
                  onClick={() => disconnectMutation.mutate()}
                  disabled={disconnectMutation.isPending || readOnly}
                >
                  {disconnectMutation.isPending ? (
                    <Loader2 className="h-4 w-4 animate-spin mr-2" />
                  ) : (
                    <LogOut className="h-4 w-4 mr-2" />
                  )}
                  Disconnect WhatsApp
                </Button>
              </div>
            )}
          </div>
        </div>

        <div className="xl:col-span-3 space-y-5">
          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <div className="flex items-center justify-between gap-4 rounded-xl border border-emerald-100 bg-emerald-50/60 px-4 py-4">
              <div>
                <p className="text-sm font-semibold text-slate-900">Enable outbound messaging</p>
                <p className="text-xs text-slate-500 mt-0.5">
                  Allow this workspace to send WhatsApp Messages when linked.
                </p>
              </div>
              <Switch
                checked={Boolean(data?.enabled)}
                disabled={!isReady || toggleMutation.isPending || readOnly}
                onCheckedChange={(v) => toggleMutation.mutate(v)}
              />
            </div>

            <div className="mt-5 flex items-start gap-3 rounded-xl border border-slate-100 bg-slate-50/80 p-4">
              <Shield className="h-5 w-5 shrink-0 text-emerald-600 mt-0.5" />
              <div className="text-xs leading-relaxed text-slate-600">
                Sessions are stored securely on the server. Only link a number you control. You can
                disconnect at any time — this removes the linked session from SkyProperty.
              </div>
            </div>

            {(isLinking || isFailed) && (
              <Button
                variant="outline"
                className="mt-4"
                onClick={() => connectMutation.mutate()}
                disabled={connectMutation.isPending}
              >
                {connectMutation.isPending ? (
                  <Loader2 className="h-4 w-4 animate-spin mr-2" />
                ) : (
                  <RefreshCw className="h-4 w-4 mr-2" />
                )}
                Refresh QR code
              </Button>
            )}
          </div>

          <div className="rounded-2xl border border-emerald-200/60 bg-emerald-50/30 p-6 space-y-4">
            <div>
              <h4 className="text-sm font-semibold text-slate-900">Send test message</h4>
              <p className="text-xs text-slate-500 mt-0.5">
                Verify delivery to a tenant or staff number after linking.
              </p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-2 md:col-span-2">
                <Label htmlFor="wa-test-phone">Recipient phone</Label>
                <Input
                  id="wa-test-phone"
                  value={testPhone}
                  onChange={(e) => setTestPhone(e.target.value)}
                  placeholder="+25261XXXXXXX"
                  className="h-10 bg-white"
                  disabled={!isReady}
                />
              </div>
              <div className="space-y-2 md:col-span-2">
                <Label htmlFor="wa-test-msg">Message</Label>
                <Textarea
                  id="wa-test-msg"
                  rows={3}
                  value={testMessage}
                  onChange={(e) => setTestMessage(e.target.value)}
                  className="resize-none bg-white"
                  disabled={!isReady}
                />
              </div>
            </div>
            <Button
              type="button"
              className="bg-[#128C7E] hover:bg-[#075E54]"
              disabled={!isReady || sendTestMutation.isPending}
              onClick={() => {
                if (!testPhone.trim() || !testMessage.trim()) {
                  setTestFeedback({
                    variant: "error",
                    title: "Missing details",
                    message: "Enter a phone number and message before sending.",
                  });
                  return;
                }
                setTestFeedback(null);
                sendTestMutation.mutate();
              }}
            >
              {sendTestMutation.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin mr-2" />
              ) : (
                <Send className="h-4 w-4 mr-2" />
              )}
              Send test WhatsApp
            </Button>
            <IntegrationFeedbackBanner
              feedback={testFeedback}
              onDismiss={() => setTestFeedback(null)}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
