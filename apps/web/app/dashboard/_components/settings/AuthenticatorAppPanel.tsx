"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import QRCode from "qrcode";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { adminToast } from "@/lib/admin-toast";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { KeyRound, Loader2, ShieldCheck, Smartphone } from "lucide-react";

type Status = { enabled: boolean; required: boolean; settingUp: boolean; recoveryCodesLeft: number };
type Started = { secret: string; otpauthUrl: string; account: string };

const digitsOnly = (value: string) => value.replace(/\D/g, "").slice(0, 6);

/**
 * The login's own authenticator app. An administrator must have one (it was set up at the first sign-in) and cannot
 * switch it off; anybody else may turn it on, and off again with a code from it or a recovery code. The key is shown
 * once, while it is set up; the server never gives it again.
 */
export function AuthenticatorAppPanel() {
  const queryClient = useQueryClient();
  const { data: status } = useQuery({
    queryKey: ["auth", "app"],
    queryFn: async () => {
      const res = await apiFetch<Status>("/api/v1/auth/app");
      if (!res.success || !res.data) throw new Error(formatApiError(res.error) || "Cannot read the authenticator app");
      return res.data;
    },
  });
  const load = () => queryClient.invalidateQueries({ queryKey: ["auth", "app"] });
  const [started, setStarted] = useState<Started | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [offCode, setOffCode] = useState("");
  const [offWithRecovery, setOffWithRecovery] = useState(false);
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
  const [loading, setLoading] = useState(false);

  const fail = (title: string, error?: string) =>
    adminToast({ title, description: formatApiError(error) || "Please try again", variant: "destructive" });

  const start = async () => {
    setLoading(true);
    const res = await apiFetch<Started>("/api/v1/auth/app/start", { method: "POST", body: "{}" });
    setLoading(false);
    if (!res.success || !res.data) return fail("Cannot set up the app", res.error);
    setStarted(res.data);
    setQr(await QRCode.toDataURL(res.data.otpauthUrl, { margin: 1, width: 180 }));
  };

  const confirm = async () => {
    setLoading(true);
    const res = await apiFetch<{ enabled: boolean; recoveryCodes: string[] }>("/api/v1/auth/app/confirm", {
      method: "POST",
      body: JSON.stringify({ code }),
    });
    setLoading(false);
    setCode("");
    if (!res.success || !res.data) return fail("The code was not accepted", res.error);
    setStarted(null);
    setQr(null);
    setRecoveryCodes(res.data.recoveryCodes);
    adminToast({ title: "The authenticator app is on", description: "Sign-ins now ask for its code." });
    await load();
  };

  const switchOff = async () => {
    setLoading(true);
    const res = await apiFetch("/api/v1/auth/app/off", {
      method: "POST",
      body: JSON.stringify(offWithRecovery ? { recoveryCode: offCode } : { code: offCode }),
    });
    setLoading(false);
    setOffCode("");
    if (!res.success) return fail("The app is still on", res.error);
    adminToast({ title: "The authenticator app is off", description: "Sign-ins no longer ask for its code." });
    setRecoveryCodes(null);
    await load();
  };

  return (
    <div className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
      <div className="flex items-center justify-between gap-3 px-6 py-4 border-b border-slate-100 bg-gradient-to-r from-slate-50 to-white">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-slate-900 text-white shadow-md">
            <Smartphone className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-slate-900">Authenticator app</h2>
            <p className="text-xs text-slate-500 mt-0.5">A 6-digit code from an app on your phone at each sign-in</p>
          </div>
        </div>
        {status && (
          <Badge variant={status.enabled ? "default" : "secondary"} className="shrink-0">
            <ShieldCheck className="h-3 w-3 mr-1" />
            {status.enabled ? "On" : "Off"}
          </Badge>
        )}
      </div>

      <div className="p-6 space-y-5 max-w-2xl">
        {!status ? (
          <Loader2 className="h-5 w-5 animate-spin text-slate-400" />
        ) : (
          <>
            {status.required && (
              <Alert>
                <AlertDescription>
                  Administrators sign in with an authenticator app, so it stays on. If the phone is lost, sign in with a
                  recovery code; another administrator can reset the app, and it is set up again at the next sign-in.
                </AlertDescription>
              </Alert>
            )}
            {status.enabled && (
              <p className="text-sm text-slate-600">
                Recovery codes left: <strong>{status.recoveryCodesLeft}</strong>
              </p>
            )}

            {recoveryCodes && (
              <div className="space-y-2">
                <Alert>
                  <AlertDescription>
                    Keep these recovery codes somewhere safe, away from your phone. Each signs in once. They are not shown
                    again.
                  </AlertDescription>
                </Alert>
                <ul className="grid grid-cols-2 gap-2 rounded-lg border border-slate-200 bg-slate-50 p-4 font-mono text-sm">
                  {recoveryCodes.map((c) => (
                    <li key={c}>{c}</li>
                  ))}
                </ul>
              </div>
            )}

            {!status.enabled && !started && (
              <Button type="button" onClick={start} disabled={loading}>
                {loading && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
                Turn on the authenticator app
              </Button>
            )}

            {!status.enabled && started && (
              <div className="space-y-4">
                <p className="text-sm text-slate-600">
                  Scan the QR code with the app on your phone, or type the key into it. Then enter the code it shows.
                </p>
                <div className="flex flex-col items-center gap-2 rounded-lg border border-slate-200 p-4">
                  {qr && (
                    // A data: URL drawn in this browser; next/image has nothing to optimise in it.
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={qr} alt="QR code for the authenticator app" width={180} height={180} />
                  )}
                  <code className="select-all break-all text-center font-mono text-sm tracking-wider">
                    {started.secret.replace(/(.{4})/g, "$1 ").trim()}
                  </code>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="app-on-code">Code from the app</Label>
                  <Input
                    id="app-on-code"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    className="font-mono tracking-[0.3em]"
                    placeholder="000000"
                    value={code}
                    onChange={(e) => setCode(digitsOnly(e.target.value))}
                  />
                </div>
                <Button type="button" onClick={confirm} disabled={loading || code.length !== 6}>
                  {loading && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
                  Turn it on
                </Button>
              </div>
            )}

            {status.enabled && !status.required && (
              <div className="space-y-3 border-t border-slate-100 pt-4">
                <Label htmlFor="app-off-code">
                  {offWithRecovery ? "A recovery code, to switch the app off" : "The code from the app, to switch it off"}
                </Label>
                <Input
                  id="app-off-code"
                  inputMode={offWithRecovery ? "text" : "numeric"}
                  autoComplete="one-time-code"
                  className="font-mono tracking-[0.3em]"
                  placeholder={offWithRecovery ? "XXXX-XXXX-XXXX" : "000000"}
                  value={offCode}
                  onChange={(e) => setOffCode(offWithRecovery ? e.target.value.toUpperCase().slice(0, 16) : digitsOnly(e.target.value))}
                />
                <div className="flex items-center gap-3">
                  <Button
                    type="button"
                    variant="destructive"
                    onClick={switchOff}
                    disabled={loading || (offWithRecovery ? offCode.replace(/[^A-Z0-9]/g, "").length !== 12 : offCode.length !== 6)}
                  >
                    {loading && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
                    Switch the app off
                  </Button>
                  <button
                    type="button"
                    className="text-xs font-medium text-slate-600 hover:underline"
                    onClick={() => {
                      setOffWithRecovery(!offWithRecovery);
                      setOffCode("");
                    }}
                  >
                    <KeyRound className="inline h-3 w-3 mr-1" />
                    {offWithRecovery ? "Use the code from the app" : "Use a recovery code"}
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
