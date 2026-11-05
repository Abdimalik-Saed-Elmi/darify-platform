import toast from "react-hot-toast";

/** Admin dashboard toasts — uses global `react-hot-toast` from root layout. */
export type AdminToastInput = {
  title: string;
  description?: string;
  variant?: "default" | "destructive";
};

export function adminToast(input: AdminToastInput): void {
  const msg = input.description
    ? `${input.title}\n${input.description}`
    : input.title;
  if (input.variant === "destructive") {
    toast.error(msg);
  } else {
    toast.success(msg);
  }
}
