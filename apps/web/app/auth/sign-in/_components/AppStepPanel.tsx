"use client";

import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { getSession, signIn } from "next-auth/react";
import { Loader2, KeyRound, Smartphone, Copy, Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { API_URL } from "@/lib/config";
import { cn } from "@/lib/utils";
import { AuthAlert, AuthField, authInputClassName, authPrimaryButtonClassName } from "./auth-ui";

const WRONG_CODE = "The code is not right, or it was used already. After 5 wrong tries a login is locked for 15 minutes.";

/** The six digits typed into a code field, and nothing else. */
const digitsOnly = (value: string) => value.replace(/\D/g, "").slice(0, 6);

/**
 * The second step of a sign-in whose login has an authenticator app: the code the app shows, or one of the recovery
 * codes given when it was set up (each works once). The password is sent again with it; the server checks both.
 */
export function AppCodeStep({
  email,
  password,
  onSignedIn,
  onBack,
}: {
  email: string;
  password: string;
  onSignedIn: () => void;
  onBack: () => void;
}) {
  const [useRecovery, setUseRecovery] = useState(false);
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [left, setLeft] = useState<number | null>(null);
  const ready = useRecovery ? value.replace(/[^A-Za-z0-9]/g, "").length === 12 : value.length === 6;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ready || loading) return;
    setLoading(true);
    setError(null);
    const result = await signIn("credentials", {
      email,
      password,
      ...(useRecovery ? { recoveryCode: value } : { appCode: value }),
      redirect: false,
    });
    if (result?.error) {
      setLoading(false);
      setValue("");
      setError(result.code === "app-code-wrong" || result.code === "app-code-required" ? WRONG_CODE : "Could not sign in. Check the code and try again.");
      return;
    }
    if (useRecovery) {
      // A recovery code works once: say how many are left before going on.
      const session = await getSession();
      const count = session?.user?.recoveryCodesLeft;
      if (typeof count === "number") {
        setLeft(count);
        setLoading(false);
        return;
      }
    }
    onSignedIn();
  };

  if (left !== null) {
    return (
      <div className="space-y-5">
        <AuthAlert variant={left > 2 ? "info" : "warning"} title="Signed in with a recovery code">
          That code will not work again. {left === 1 ? "1 recovery code is" : `${left} recovery codes are`} left.
          {left <= 2 && " Ask an administrator to reset your authenticator app, then set it up again for new codes."}
        </AuthAlert>
        <Button type="button" className={authPrimaryButtonClassName} onClick={onSignedIn}>
          Continue
        </Button>
      </div>
    );
  }

  return (
    <form className="space-y-5" onSubmit={submit}>
      {error && (
        <AuthAlert variant="error" title="Could not sign in">
          {error}
        </AuthAlert>
      )}
      <AuthField
        id="app-code"
        label={useRecovery ? "Recovery code" : "Code from your authenticator app"}
        icon={useRecovery ? KeyRound : Smartphone}
      >
        <Input
          id="app-code"
          name="app-code"
          autoComplete="one-time-code"
          inputMode={useRecovery ? "text" : "numeric"}
          className={cn(authInputClassName, "pl-10 font-mono tracking-[0.3em]")}
          placeholder={useRecovery ? "XXXX-XXXX-XXXX" : "000000"}
          value={value}
          onChange={(e) => setValue(useRecovery ? e.target.value.toUpperCase().slice(0, 16) : digitsOnly(e.target.value))}
          disabled={loading}
          autoFocus
        />
      </AuthField>
      <div className="flex items-center justify-between text-xs">
        <button
          type="button"
          className="rounded-sm font-semibold text-[color:var(--brand)] hover:underline outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
          onClick={() => {
            setUseRecovery(!useRecovery);
            setValue("");
            setError(null);
          }}
        >
          {useRecovery ? "Use the code from the app" : "Lost your phone? Use a recovery code"}
        </button>
        <button type="button" className="text-[color:var(--ink-3)] hover:underline" onClick={onBack}>
          Back
        </button>
      </div>
      <Button type="submit" disabled={!ready || loading} className={authPrimaryButtonClassName}>
        {loading && <Loader2 className="size-4 animate-spin" />}
        {loading ? "Verifying..." : "Sign in"}
      </Button>
      {useRecovery && (
        <p className="text-center text-xs text-[color:var(--ink-3)]">
          No recovery codes either? An administrator of your Company can reset your authenticator app.
        </p>
      )}
    </form>
  );
}

type Started = { secret: string; otpauthUrl: string; account: string };

/**
 * Setting up the authenticator app, which an administrator does before the first sign-in finishes. The page holds a
 * token that may only do this (for 15 minutes). The QR code is drawn here, in the browser, from the link the server
 * gives; the key is shown once and never again. One right code turns the app on, shows the recovery codes once, and
 * finishes the sign-in.
 */
export function AppEnrolmentStep({
  enrolmentToken,
  onSignedIn,
  onBack,
}: {
  enrolmentToken: string;
  onSignedIn: () => void;
  onBack: () => void;
}) {
  const [started, setStarted] = useState<Started | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [finished, setFinished] = useState<{ token: string; recoveryCodes: string[] } | null>(null);
  const [copied, setCopied] = useState(false);
  const [saved, setSaved] = useState(false);

  const call = async (path: string, body?: unknown) => {
    const response = await fetch(`${API_URL}/api/v1/auth/app/${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${enrolmentToken}` },
      body: JSON.stringify(body ?? {}),
    });
    const data = await response.json().catch(() => null);
    return { ok: response.ok && !!data?.success, data: data?.data, error: data?.error as string | undefined, code: data?.code as string | undefined };
  };

  useEffect(() => {
    let gone = false;
    (async () => {
      const answer = await call("start");
      if (gone) return;
      if (!answer.ok) {
        setError(answer.error ?? "Could not start setting up the app. Sign in again.");
        return;
      }
      setStarted(answer.data);
      setQr(await QRCode.toDataURL(answer.data.otpauthUrl, { margin: 1, width: 200 }));
    })();
    return () => {
      gone = true;
    };
    // The set-up starts once, when the step is shown.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enrolmentToken]);

  const confirm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (code.length !== 6 || loading) return;
    setLoading(true);
    setError(null);
    const answer = await call("confirm", { code });
    setLoading(false);
    if (!answer.ok) {
      setCode("");
      setError(answer.code === "INVALID_APP_CODE" ? WRONG_CODE : (answer.error ?? "Could not set the app up. Sign in again."));
      return;
    }
    setFinished({ token: answer.data.token, recoveryCodes: answer.data.recoveryCodes });
  };

  const finish = async () => {
    if (!finished) return;
    setLoading(true);
    const result = await signIn("credentials", { sessionToken: finished.token, redirect: false });
    if (result?.error) {
      setLoading(false);
      setError("The app is set up. Sign in again with your password and the code from the app.");
      return;
    }
    onSignedIn();
  };

  if (finished) {
    return (
      <div className="space-y-5">
        <AuthAlert variant="success" title="The authenticator app is on">
          Keep these recovery codes somewhere safe, away from your phone. Each signs in once if the phone is lost. They
          are not shown again.
        </AuthAlert>
        <ul className="grid grid-cols-2 gap-2 rounded-lg border border-[color:var(--line)] bg-[var(--bg)] p-4 font-mono text-sm text-[color:var(--ink)]">
          {finished.recoveryCodes.map((c) => (
            <li key={c}>{c}</li>
          ))}
        </ul>
        <Button
          type="button"
          variant="outline"
          className="w-full"
          onClick={async () => {
            await navigator.clipboard?.writeText(finished.recoveryCodes.join("\n"));
            setCopied(true);
          }}
        >
          {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
          {copied ? "Copied" : "Copy the codes"}
        </Button>
        <label className="flex items-center gap-2 text-sm text-[color:var(--ink-2)]">
          <input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} />
          I have kept the recovery codes
        </label>
        {error && <AuthAlert variant="error">{error}</AuthAlert>}
        <Button type="button" disabled={!saved || loading} className={authPrimaryButtonClassName} onClick={finish}>
          {loading && <Loader2 className="size-4 animate-spin" />}
          Continue
        </Button>
      </div>
    );
  }

  return (
    <form className="space-y-5" onSubmit={confirm}>
      {error && (
        <AuthAlert variant="error" title="Could not set the app up">
          {error}
        </AuthAlert>
      )}
      <p className="text-sm text-[color:var(--ink-2)]">
        Administrators sign in with a code from an authenticator app. Scan the QR code with the app on your phone (any
        authenticator app works), then type the 6-digit code it shows.
      </p>
      {started ? (
        <div className="flex flex-col items-center gap-3 rounded-lg border border-[color:var(--line)] bg-white p-4">
          {qr ? (
            // A data: URL drawn in this browser; next/image has nothing to optimise in it.
            // eslint-disable-next-line @next/next/no-img-element
            <img src={qr} alt="QR code for the authenticator app" width={200} height={200} />
          ) : (
            <Loader2 className="size-6 animate-spin" />
          )}
          <p className="text-xs text-[color:var(--ink-3)]">Or type this key into the app ({started.account}):</p>
          <code className="select-all break-all text-center font-mono text-sm tracking-wider text-[color:var(--ink)]">
            {started.secret.replace(/(.{4})/g, "$1 ").trim()}
          </code>
        </div>
      ) : (
        !error && (
          <div className="flex justify-center py-8">
            <Loader2 className="size-6 animate-spin" />
          </div>
        )
      )}
      <AuthField id="app-setup-code" label="Code from the app" icon={Smartphone}>
        <Input
          id="app-setup-code"
          autoComplete="one-time-code"
          inputMode="numeric"
          className={cn(authInputClassName, "pl-10 font-mono tracking-[0.3em]")}
          placeholder="000000"
          value={code}
          onChange={(e) => setCode(digitsOnly(e.target.value))}
          disabled={!started || loading}
        />
      </AuthField>
      <div className="flex justify-end text-xs">
        <button type="button" className="text-[color:var(--ink-3)] hover:underline" onClick={onBack}>
          Back
        </button>
      </div>
      <Button type="submit" disabled={!started || code.length !== 6 || loading} className={authPrimaryButtonClassName}>
        {loading && <Loader2 className="size-4 animate-spin" />}
        Turn the app on
      </Button>
    </form>
  );
}
