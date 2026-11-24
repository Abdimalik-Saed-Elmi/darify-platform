import { redirect } from "next/navigation";

/** Round 10 H2 (b): a manager cannot send SMS (/manager/sms has no send route), so this path goes back to SMS. */
export default function ManagerSendSmsRedirectPage() {
  redirect("/dashboard/building_manager/notifications");
}
