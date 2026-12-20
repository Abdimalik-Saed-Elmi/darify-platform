/*
 * THE FIRST DAY ON A FRESH SERVER, OVER HTTP. Run against an empty, just installed system (CI's "Fresh install" job):
 *
 *   node scripts/install/journey.mjs <API address>
 *
 * It signs in as the platform administrator (PLATFORM_ADMIN_EMAIL and PLATFORM_ADMIN_PASSWORD), makes a Company, signs
 * in as its administrator, makes a Building, a Unit, a tenant, a Lease, an Invoice and a payment, and then requires:
 * the ledger balanced and holding exactly that money, and the association and sales screens closed. It writes made-up
 * data, so it refuses a system that holds a Company already. The verdict is the exit code and the JSON on the last line.
 */
import { createRequire } from "node:module";
import assert from "node:assert/strict";

const { databaseUrl, connect } = createRequire(import.meta.url)("./postgres.js");
const base = `${(process.argv[2] ?? "").replace(/\/$/, "")}/api/v1`;
const RENT = 450.5;
const DEPOSIT = 300;
const PAID = 500.25;
const steps = [];

async function call(method, path, { token, body, expected = [200, 201] } = {}) {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body && JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  if (![expected].flat().includes(res.status)) throw new Error(`${method} ${path} answered ${res.status}: ${JSON.stringify(json).slice(0, 600)}`);
  steps.push(`${method} ${path.replace(/[0-9a-z]{24,}/g, ":id")} ${res.status}`);
  return json;
}
const signIn = async (email, password) => {
  const { data } = await call("POST", "/auth/login", { body: { email, password } });
  const token = data.token ?? data.accessToken;
  assert.ok(token, "signing in gave no token");
  return { token, user: data.user ?? data };
};

async function main() {
  const db = connect(databaseUrl());
  try {
    const { PLATFORM_ADMIN_EMAIL: email, PLATFORM_ADMIN_PASSWORD: password } = process.env;
    assert.ok(email && password, "PLATFORM_ADMIN_EMAIL and PLATFORM_ADMIN_PASSWORD are needed");
    assert.equal(await db.company.count(), 0, "this system holds a Company already");

    await call("POST", "/auth/login", { body: { email, password: `${password}x` }, expected: 401 });
    const platform = await signIn(email, password);
    assert.equal(platform.user.role, "GLOBAL_ADMIN");

    const admin = { email: "company.admin@example.test", password: "Company-admin-1" };
    const made = await call("POST", "/global/company/setup", {
      token: platform.token,
      body: {
        name: "Example Homes", email: "office@example.test", phone: "0000000", country: "Somalia", city: "Mogadishu",
        currency: "USD", isActive: true, superAdminName: "Company Admin", superAdminEmail: admin.email, password: admin.password,
      },
    });
    const companyId = made.data.company.id;
    const company = await signIn(admin.email, admin.password);
    assert.equal(company.user.role, "ADMIN");
    const as = (method, path, body, expected) => call(method, path, { token: company.token, body, expected });

    // Associations and sales: closed for the new Company, and its administrator cannot reach the platform.
    for (const path of ["/admin/associations", "/admin/sales/inventory"]) {
      const closed = await as("GET", path, undefined, 403);
      assert.equal(closed.code, "MODULE_DISABLED", path);
    }
    await as("GET", "/global/company/get", undefined, 403);

    const building = (await as("POST", "/admin/buildings", { name: "Example House", address: "1 Example Road", city: "Mogadishu", floors: 2, buildingKind: "RESIDENTIAL" })).data;
    const unit = (await as("POST", `/admin/buildings/${building.id}/units`, { unitNumber: "101", floorNumber: 1, monthlyRent: RENT })).data;
    // Renting is sold to each Company: until platform staff switch it on, its screens answer but write nothing.
    const person = { displayName: "Example Tenant", contactPhone: "0000000" };
    await as("POST", "/admin/tenants", person, 403);
    await call("PUT", `/global/entitlements/companies/${companyId}/pm`, { token: platform.token, body: { status: "active", reason: "First day" } });
    const tenant = (await as("POST", "/admin/tenants", person)).data;

    const now = new Date();
    const day = (y, m, d) => new Date(Date.UTC(y, m, d)).toISOString().slice(0, 10);
    const [y, m] = [now.getUTCFullYear(), now.getUTCMonth()];
    // The ledger takes nothing until the Company's administrator says from which day it starts.
    await as("PUT", "/admin/accounting/settings", { booksStartDate: day(y, m, 1) });
    const lease = (
      await as("POST", `/admin/units/${unit.id}/leases`, {
        startDate: day(y, m, 1), endDate: day(y + 1, m, 0), rentAmount: RENT, securityDeposit: DEPOSIT, paymentFrequency: "MONTHLY",
        billingPeriodMonths: 1, status: "ACTIVE", leasePeriodMonths: 12, numberOfMonths: 12, tenants: [{ tenantId: tenant.id, role: "PRIMARY" }],
      })
    ).data;
    const invoice = (
      await as("POST", "/admin/financial/invoices", {
        tenantId: tenant.id, unitId: unit.id, leaseId: lease.id ?? lease.lease.id, includeRent: true, rentAmount: RENT,
        includeSecurityDeposit: true, rentPeriod: "MONTHLY", dueDate: day(y, m, 5), periodStartDate: day(y, m, 1), periodEndDate: day(y, m + 1, 0),
      })
    ).data;
    const account = (await as("POST", "/admin/financial/accounts", { name: "Office cash", type: "CASH", openingBalance: 0, openingDate: day(y, m, 1) })).data;
    const method = (await as("POST", "/admin/financial/payment-methods", { name: "Cash" })).data;
    await as("POST", "/admin/financial/payments", {
      invoiceId: invoice.id, tenantId: tenant.id, unitId: unit.id, leaseId: lease.id ?? lease.lease.id, amount: PAID,
      paymentMethodId: method.id, accountId: account.id, paymentMonth: day(y, m, 1).slice(0, 7), paidAt: now.toISOString(),
    });

    const stored = await db.invoice.findUniqueOrThrow({ where: { id: invoice.id } });
    assert.deepEqual([stored.totalAmount, stored.paidAmount, stored.status], [RENT + DEPOSIT, PAID, "PARTIALLY_PAID"]);
    assert.equal((await db.account.findUniqueOrThrow({ where: { id: account.id } })).balance, PAID);
    const entries = await db.journalEntry.findMany({ include: { lines: true } });
    const cents = (lines, side) => lines.reduce((n, l) => n + Math.round(l[side] * 100), 0);
    assert.equal(entries.length, 2, "one ledger entry for the Invoice and one for the payment");
    for (const e of entries) assert.equal(cents(e.lines, "debit"), cents(e.lines, "credit"), `${e.sourceType} is not balanced`);
    assert.equal(cents(entries.flatMap((e) => e.lines), "debit"), Math.round((RENT + DEPOSIT + PAID) * 100));
    // As of tomorrow by UTC: the Company's own day, which dates the entries, may already be tomorrow.
    const trial = (await as("GET", `/admin/accounting/reports/trial-balance?asOf=${day(y, m, now.getUTCDate() + 1)}`)).data;
    // What is still owed and what is in the cash box, against the rent earned and the deposit held.
    assert.deepEqual([trial.totals, trial.difference, trial.balanced], [{ debit: RENT + DEPOSIT, credit: RENT + DEPOSIT }, 0, true], "the trial balance");
    assert.equal(trial.rows.find((r) => r.cashAndBankAccountId === account.id)?.debit, PAID, "the cash box in the trial balance");
    console.log(JSON.stringify({ verdict: "PASS", steps, trialBalance: trial.totals }));
  } finally {
    await db.$disconnect();
  }
}

main().catch((e) => {
  console.error(e);
  console.log(JSON.stringify({ verdict: "FAIL", reason: e.message, steps }));
  process.exitCode = 1;
});
