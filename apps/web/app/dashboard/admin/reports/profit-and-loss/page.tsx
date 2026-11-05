import { redirect } from "next/navigation";

/** The Profit & Loss is now read from the books (Accounting › Profit & Loss). */
export default function ProfitAndLossRedirect() {
  redirect("/dashboard/admin/accounting/profit-and-loss");
}
