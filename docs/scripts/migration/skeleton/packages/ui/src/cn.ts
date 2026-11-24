import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

/** The class merger apps/web already uses. It lives here so P6's extraction has somewhere to
 *  extract into without rewriting every call site. */
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}
