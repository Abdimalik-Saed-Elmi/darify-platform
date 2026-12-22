import Link from "next/link";
import { AuthCard, AuthShell } from "../sign-in/_components/AuthShell";
import { AuthAlert } from "../sign-in/_components/auth-ui";

/**
 * A forgotten password. There is no reset by an e-mailed link: a staff login's password is set by an administrator of
 * its Company (a platform login's by another platform administrator), an Owner's or a Tenant's is not an
 * administrator's to set (see the API's password-reset-roles.ts), and a signed-in login changes its own from its
 * settings with a code sent to it. This page says so; it posts nothing.
 */
export default function ForgotPasswordPage() {
  return (
    <AuthShell>
      <AuthCard title="Forgot your password?" subtitle="Passwords are reset by an administrator.">
        <AuthAlert variant="info" title="Ask your administrator">
          Staff of a Company ask an administrator of the Company, who can set a new password for the login. Platform
          staff ask another platform administrator. Owners and tenants ask the Company that manages their property.
          Once you are signed in, you can change your password yourself under Settings.
        </AuthAlert>
        <Link
          href="/auth/sign-in"
          className="block text-center text-sm font-medium text-[color:var(--brand)] hover:underline"
        >
          Back to sign in
        </Link>
      </AuthCard>
    </AuthShell>
  );
}
