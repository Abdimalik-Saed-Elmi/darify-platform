import { redirect } from "next/navigation";

/** Books settings became the System Start page. */
export default function BooksSettingsPage() {
  redirect("/dashboard/admin/accounting/system-start");
}
