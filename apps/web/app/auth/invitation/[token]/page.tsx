"use client";

/**
 * SET YOUR OWN PASSWORD (phase 6, the owner, 15 November 2026).
 *
 * The page the invitation link opens. Before this, platform staff typed a new company
 * administrator's password and it was e-mailed to them in plain text: two people and an e-mail
 * provider's log knew it before the owner of the account did. Now the e-mail carries a link, this
 * page is where it lands, and nobody here ever sees what the person chooses.
 *
 * The page asks the API whether the link is still good before showing the form, so somebody opening
 * a stale link is told so instead of typing a password into a form that cannot work.
 */

import { use, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CheckCircle2, KeyRound, Loader2, ShieldCheck } from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { AuthCard, AuthShell } from "../../sign-in/_components/AuthShell";
import { AuthAlert, AuthField, authInputClassName, authPrimaryButtonClassName } from "../../sign-in/_components/auth-ui";
import { PASSWORD_MIN } from "@/lib/password-rules";

type CheckedInvitation = { email: string; expiresAt: string };

/** The same five rules the API applies (src/lib/password-rules.ts), shown as the person types. */
const RULES: { test: (v: string) => boolean; label: string }[] = [
  { test: (v) => v.length >= PASSWORD_MIN, label: `At least ${PASSWORD_MIN} characters` },
  { test: (v) => /[A-Z]/.test(v), label: "One capital letter" },
  { test: (v) => /[a-z]/.test(v), label: "One small letter" },
  { test: (v) => /[0-9]/.test(v), label: "One number" },
  { test: (v) => /[^A-Za-z0-9]/.test(v), label: "One special character" },
];

export default function InvitationPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);
  const router = useRouter();

  const [checking, setChecking] = useState(true);
  const [invitation, setInvitation] = useState<CheckedInvitation | null>(null);
  const [linkError, setLinkError] = useState<string | null>(null);

  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  useEffect(() => {
    let alive = true;
    (async () => {
      const res = await apiFetch<CheckedInvitation>(`/api/v1/auth/invitation/${token}`);
      if (!alive) return;
      if (res.success && res.data) setInvitation(res.data);
      else setLinkError(res.error || "This invitation link is no longer valid.");
      setChecking(false);
    })();
    return () => {
      alive = false;
    };
  }, [token]);

  const unmet = useMemo(() => RULES.filter((r) => !r.test(password)), [password]);
  const canSubmit = unmet.length === 0 && password === confirm && !saving;

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setFormError(null);
    if (password !== confirm) {
      setFormError("The two passwords are not the same.");
      return;
    }
    setSaving(true);
    const res = await apiFetch<{ email: string }>(`/api/v1/auth/invitation/${token}/accept`, {
      method: "POST",
      body: JSON.stringify({ newPassword: password, confirmPassword: confirm }),
    });
    setSaving(false);
    if (!res.success) {
      setFormError(res.error || "The password could not be set.");
      return;
    }
    setDone(true);
    // Long enough to read the sentence, short enough not to be a wait.
    setTimeout(() => router.push("/auth/sign-in"), 2500);
  };

  return (
    <AuthShell>
      <AuthCard
        title={done ? "Your password is set" : linkError ? "This link cannot be used" : "Set your password"}
        subtitle={
          done
            ? "Nobody else knows it."
            : linkError
              ? "Ask whoever invited you for a new invitation."
              : invitation
                ? `For ${invitation.email}. You choose it, and nobody at Darify can see it.`
                : "Checking your invitation."
        }
      >
      {checking ? (
        <div className="flex items-center gap-3 text-[color:var(--ink-2)]">
          <Loader2 className="size-5 animate-spin" />
          <p className="text-sm">Checking your invitation…</p>
        </div>
      ) : linkError ? (
        <>
          <AuthAlert variant="warning">
            {linkError}
          </AuthAlert>
          <Link href="/auth/sign-in" className="mt-2 inline-flex rounded-sm text-sm font-semibold text-[color:var(--brand)] underline outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50">
            Go to sign in
          </Link>
        </>
      ) : done ? (
        <>
          <div className="flex items-center gap-2 text-[color:var(--ink-2)]">
            <CheckCircle2 className="size-5 text-[color:var(--good)]" />
            <p className="text-sm">Taking you to the sign-in page…</p>
          </div>
          <Link href="/auth/sign-in" className="mt-4 inline-flex rounded-sm text-sm font-semibold text-[color:var(--brand)] underline outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50">
            Sign in now
          </Link>
        </>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          {formError ? <AuthAlert variant="error">{formError}</AuthAlert> : null}

          <AuthField id="invitation-password" label="New password" icon={KeyRound}>
            <input
              id="invitation-password"
              type="password"
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className={`${authInputClassName} pl-10`}
              required
            />
          </AuthField>

          <AuthField id="invitation-confirm" label="The same password again" icon={ShieldCheck}>
            <input
              id="invitation-confirm"
              type="password"
              autoComplete="new-password"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              className={`${authInputClassName} pl-10`}
              required
            />
          </AuthField>

          <ul className="space-y-1 text-xs">
            {RULES.map((rule) => {
              const met = rule.test(password);
              return (
                <li key={rule.label} className={met ? "font-medium text-[color:var(--ink)]" : "text-[color:var(--ink-3)]"}>
                  {met ? "✓" : "•"} {rule.label}
                </li>
              );
            })}
            <li className={password && password === confirm ? "font-medium text-[color:var(--ink)]" : "text-[color:var(--ink-3)]"}>
              {password && password === confirm ? "✓" : "•"} Both boxes match
            </li>
          </ul>

          <button
            type="submit"
            disabled={!canSubmit}
            className={`${authPrimaryButtonClassName} inline-flex items-center justify-center gap-2`}
          >
            {saving ? <Loader2 className="size-4 animate-spin" /> : null}
            Set my password
          </button>
        </form>
      )}
      </AuthCard>
    </AuthShell>
  );
}
