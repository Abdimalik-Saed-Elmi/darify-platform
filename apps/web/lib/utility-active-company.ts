const STORAGE_KEY = "utility_active_company_id";

export function getActiveUtilityCompanyId(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

export function setActiveUtilityCompanyId(id: string | null) {
  if (typeof window === "undefined") return;
  try {
    if (id) localStorage.setItem(STORAGE_KEY, id);
    else localStorage.removeItem(STORAGE_KEY);
  } catch {
    // ignore
  }
}

export function utilityCompanySwitchEventName() {
  return "utility-company-switched";
}

export function notifyUtilityCompanySwitched(id: string) {
  setActiveUtilityCompanyId(id);
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent(utilityCompanySwitchEventName(), { detail: { id } }),
    );
  }
}
