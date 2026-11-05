import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { dashboardHomeForRole } from "@/lib/dashboard-home";

export default async function Home() {
  const session = await auth();
  if (!session?.user?.role) {
    redirect("/auth/sign-in");
  }
  redirect(dashboardHomeForRole(session.user.role));
}
