import { redirect } from "next/navigation";

/**
 * Public self-registration is disabled. All accounts are created by a company admin.
 */
export default function SignUpDisabledPage() {
  redirect("/auth/sign-in");
}
