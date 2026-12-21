/** What a server says about LOGIN_ENV when it cannot send the codes it asks for. Nothing is sent here. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ platform: null as unknown, companies: [] as { id: string; email: boolean }[] }));
vi.mock("@/lib/prisma", () => ({
  default: {
    company: { findMany: async () => state.companies.map(({ id }) => ({ id })) },
    companyWhatsAppSettings: { findUnique: async () => null },
    // Read only: asking which channels a Company has makes no settings row.
    companySettings: { findUnique: async ({ where }: { where: { companyId: string } }) => state.companies.find((c) => c.id === where.companyId) ?? null },
  },
}));
vi.mock("@/utils/company-settings", () => ({
  getOrCreateCompanySettings: async () => {
    throw new Error("the channel check makes no settings row");
  },
}));
vi.mock("@/services/integration/company-email", () => ({
  isCompanyEmailConfigured: (s: { email: boolean }) => s.email,
  resolveCompanyResendConfig: async () => null,
  resolvePlatformResendConfig: async () => {
    if (state.platform instanceof Error) throw state.platform;
    return state.platform;
  },
}));
vi.mock("@/services/integration/whatsapp-web.service", () => ({ sendWhatsAppWebMessage: vi.fn(), sessionKeyFromScope: vi.fn() }));
vi.mock("@/services/integration/whatsapp-settings.helper", () => ({ buildWhatsAppHooks: vi.fn() }));
vi.mock("@/services/integration/resend.service", () => ({ sendResendMessage: vi.fn() }));

import { signInCodeProblems } from "./otp-delivery.service";

describe("sign-in codes a server asks for and cannot send", () => {
  beforeEach(() => {
    state.platform = null;
    state.companies = [];
    for (const name of ["LOGIN_ENV", "EMAIL_SEND", "EMAIL_USER", "NOTIFICATION_API_KEY", "API_KEY"]) vi.stubEnv(name, "");
  });
  afterEach(() => vi.unstubAllEnvs());

  it("says nothing when no code is asked for", async () => {
    expect(await signInCodeProblems()).toEqual([]);
  });

  it.each(["production", "test"])("%s without an e-mail account is said; half of one is not enough", async (mode) => {
    vi.stubEnv("LOGIN_ENV", mode);
    expect(await signInCodeProblems()).toEqual([expect.stringMatching(/platform administrators.*no e-mail account/)]);
    vi.stubEnv("EMAIL_SEND", "http://127.0.0.1:3000");
    vi.stubEnv("EMAIL_USER", "office@example.test");
    expect(await signInCodeProblems()).toHaveLength(1);
    vi.stubEnv("NOTIFICATION_API_KEY", "a-key");
    expect(await signInCodeProblems()).toEqual([]);
    vi.stubEnv("EMAIL_SEND", "");
    state.platform = { apiKey: "k" };
    expect(await signInCodeProblems()).toEqual([]);
  });

  it("counts the Companies that cannot send one, only when everybody is asked", async () => {
    state.platform = { apiKey: "k" };
    state.companies = [{ id: "a", email: true }, { id: "b", email: false }];
    vi.stubEnv("LOGIN_ENV", "test");
    expect(await signInCodeProblems()).toEqual([]);
    vi.stubEnv("LOGIN_ENV", "production");
    expect(await signInCodeProblems()).toEqual([expect.stringMatching(/1 of 2 Companies/)]);
  });

  it("says the way back in when the saved key cannot be read, and when LOGIN_ENV is misspelt", async () => {
    vi.stubEnv("LOGIN_ENV", "test");
    state.platform = new Error("bad decrypt");
    expect(await signInCodeProblems()).toEqual([expect.stringMatching(/SMS_CREDENTIALS_KEY.*empty LOGIN_ENV/)]);
    vi.stubEnv("LOGIN_ENV", "Production");
    expect(await signInCodeProblems()).toEqual([expect.stringMatching(/not production, test or empty/)]);
  });
});
