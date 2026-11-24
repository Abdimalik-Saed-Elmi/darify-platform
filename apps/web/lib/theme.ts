/**
 * Light / dark switch. The top bar's two segments are the only caller.
 * Light is the default and the stored default: nothing stored means light, and
 * the system preference is never consulted.
 *
 * Dark is applied as class `dark` on <body> (the owner's tokens-dark.css keys off
 * body.dark) and data-theme="dark" on <html> (his second selector). Tailwind's
 * `dark:` variant is an ancestor `.dark`, which body.dark satisfies.
 *
 * app/layout.tsx carries an inline copy of the read-and-apply half (THEME_INIT_SCRIPT)
 * so a dark user never sees a white first paint. Keep the key in step.
 */

export type Theme = "light" | "dark";

export const THEME_STORAGE_KEY = "sukaan-theme";

export function getTheme(): Theme {
  if (typeof document === "undefined") return "light";
  return document.body.classList.contains("dark") ? "dark" : "light";
}

/** Applies the theme to the document and stores it. Safe to call from any client component. */
export function setTheme(theme: Theme): void {
  if (typeof document === "undefined") return;
  const dark = theme === "dark";
  document.body.classList.toggle("dark", dark);
  // Native widgets (scrollbars, date pickers) follow the switch too, never the OS.
  document.documentElement.style.colorScheme = dark ? "dark" : "light";
  if (dark) document.documentElement.setAttribute("data-theme", "dark");
  else document.documentElement.removeAttribute("data-theme");
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // storage blocked: the theme still applies for this page view
  }
}

/**
 * Runs as the first child of <body>, before anything is painted: body exists by
 * then, so both the class and the attribute are set synchronously.
 */
export const THEME_INIT_SCRIPT = `try{if(localStorage.getItem("${THEME_STORAGE_KEY}")==="dark"){document.documentElement.setAttribute("data-theme","dark");document.body.classList.add("dark");document.documentElement.style.colorScheme="dark";}}catch(e){}`;
