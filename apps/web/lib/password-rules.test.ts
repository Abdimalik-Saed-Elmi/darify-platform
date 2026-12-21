import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { PASSWORD_MIN, PASSWORD_TOO_SHORT } from "./password-rules";

describe("the forms ask for the password length the API asks for", () => {
  it("one number, 10, in both", () => {
    const api = readFileSync(resolve(__dirname, "../../api/src/lib/password-rules.ts"), "utf8");
    expect(api.match(/export const PASSWORD_MIN = (\d+);/)?.[1]).toBe(String(PASSWORD_MIN));
    expect(PASSWORD_MIN).toBe(10);
    expect(PASSWORD_TOO_SHORT).toBe("Password must be at least 10 characters");
  });
});
