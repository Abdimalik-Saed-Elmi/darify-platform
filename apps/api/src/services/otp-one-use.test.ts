import { afterEach, describe, expect, it, vi } from "vitest";
import { createOTP, generateOTP, validateOTP } from "./otpService";

/**
 * A one-time code is used once: the moment it is accepted it is spent, so two requests carrying it at the same
 * moment sign in once. Codes are drawn from the operating system's secure random source, never Math.random.
 * The codes live in the process's memory (see otpService.ts), so this needs no database.
 */
describe("one-time codes", () => {
  afterEach(() => vi.restoreAllMocks());

  it("is six digits, drawn without Math.random", () => {
    const random = vi.spyOn(Math, "random");
    const codes = Array.from({ length: 200 }, () => generateOTP());
    expect(codes.every((c) => /^\d{6}$/.test(c) && Number(c) >= 100_000)).toBe(true);
    expect(random).not.toHaveBeenCalled();
  });

  it("the same code entered twice at once: one is accepted, the other is refused as used", async () => {
    for (let run = 0; run < 10; run++) {
      const email = `one-use-${run}@example.test`;
      const { otp } = await createOTP(email, `user-${run}`, "login");
      const answers = await Promise.all([validateOTP(email, otp, "login"), validateOTP(email, otp, "login")]);
      expect(answers.filter((a) => a.valid)).toHaveLength(1);
      expect(answers.find((a) => !a.valid)).toMatchObject({ valid: false, error: "OTP not found or already used" });
      // And afterwards, once more: refused.
      expect(await validateOTP(email, otp, "login")).toMatchObject({ valid: false });
    }
  }, 60_000); // ten runs of bcrypt-hashed codes

  it("a wrong code spends one of the tries before it is compared", async () => {
    const email = "tries@example.test";
    const { otp } = await createOTP(email, "user-tries", "login");
    const wrong = otp === "111111" ? "222222" : "111111";
    const answers = await Promise.all([validateOTP(email, wrong, "login"), validateOTP(email, wrong, "login")]);
    // Both tries were spent before either comparison ended: two of the five are gone.
    expect(answers.map((a) => a.error)).toEqual(["Invalid OTP. 3 attempts remaining.", "Invalid OTP. 3 attempts remaining."]);
  });
});
