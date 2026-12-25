import { redirect } from "next/navigation";

/** The automation settings are the property company's administrator's; a service provider's settings are here. */
export default function AutomationSettingsPage() {
  redirect("/dashboard/utility/settings");
}
