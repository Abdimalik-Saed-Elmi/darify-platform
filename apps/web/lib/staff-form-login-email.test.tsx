import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => undefined }) }));

import { StaffForm } from "@/app/dashboard/admin/hrm/staff/_components/StaffForm";

/** The e-mail field of the staff form, and the line under it, as first rendered. */
function emailField(mode: "create" | "edit", employee?: Record<string, unknown>) {
  const client = new QueryClient();
  if (employee) client.setQueryData(["hrm-staff", "e1"], employee);
  const html = renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <StaffForm mode={mode} employeeId={mode === "edit" ? "e1" : undefined} />
    </QueryClientProvider>,
  );
  const input = html.match(/<input[^>]*id="email"[^>]*>/)?.[0];
  if (!input) throw new Error("no e-mail field");
  return { input, hint: html.slice(html.indexOf(input) + input.length).match(/<p[^>]*>([^<]*)<\/p>/)?.[1] };
}
const STAFF = { id: "e1", fullName: "Guled Staff", email: "guled@x.test", loginEnabled: true, isActive: true, twoFactorEnabled: false };
const LOGIN = { id: "u1", email: "guled@x.test", isActive: true };

describe("StaffForm: the e-mail of a staff member with a login", () => {
  it("is read-only, and one line says why - also with login access switched off", () => {
    for (const loginEnabled of [true, false]) {
      const { input, hint } = emailField("edit", { ...STAFF, loginEnabled, userId: "u1", user: LOGIN });
      expect(input).toMatch(/readonly/i);
      expect(hint).toBe("Staff sign in with guled@x.test, so the email cannot be changed here");
    }
  });
  it("can be typed for a staff member with no login, and for a new one", () => {
    expect(emailField("edit", { ...STAFF, loginEnabled: false, userId: null, user: null }).input).not.toMatch(/readonly/i);
    const create = emailField("create");
    expect(create.input).not.toMatch(/readonly/i);
    expect(create.hint).toContain("Optional");
  });
});
