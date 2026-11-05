import { redirect } from "next/navigation";

/** Opening Balances now live on the System Start page. */
export default function OpeningBalancesPage() {
  redirect("/dashboard/admin/accounting/system-start#balances");
}
