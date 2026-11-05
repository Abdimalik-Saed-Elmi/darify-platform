import { redirect } from "next/navigation";

/** Legacy path — sidebar previously linked here by mistake. */
export default function LeaseArchiveRedirectPage() {
  redirect("/dashboard/admin/leases/archived");
}
