import { redirect } from "next/navigation";

export default function UtilityCustomersRedirect() {
  redirect("/dashboard/utility/bills/new");
}
