import { redirect } from "next/navigation";

/** Legacy path, as the administrator's: a manager goes to his own archived leases. */
export default function ManagerLeaseArchiveRedirectPage() {
  redirect("/dashboard/building_manager/leases/archived");
}
