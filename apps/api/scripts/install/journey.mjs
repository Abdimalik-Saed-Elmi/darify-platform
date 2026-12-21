/*
 * THE FIRST DAY ON A FRESH SERVER, OVER HTTP. Run against an empty, just installed system (CI's "Fresh install" job):
 *
 *   node scripts/install/journey.mjs <API address>
 *
 * It signs in as the platform administrator (PLATFORM_ADMIN_EMAIL and PLATFORM_ADMIN_PASSWORD), makes a Company, signs
 * in as its administrator (each an administrator, so each first sets up an authenticator app: the right password gives
 * only a token that may do nothing else, and this script computes the app's code from the key the server shows), makes a Building, a Unit, a tenant, a Lease, an Invoice and a payment, and then requires:
 * the ledger balanced and holding exactly that money, and the association and sales screens closed. It writes made-up
 * data, so it refuses a system that holds a Company already. The verdict is the exit code and the JSON on the last line.
 * With APP_SECRET_FILE set, the key of the platform administrator's app is written there (mode 600), so the script that
 * runs this can sign in as that administrator again.
 */
import { createRequire } from "node:module";
import { createHmac } from "node:crypto";
import { writeFileSync } from "node:fs";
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
/** The code an authenticator app shows for a base32 key at a time (RFC 6238: HMAC-SHA1, 30-second steps, 6 digits). */
function appCode(base32, ms = Date.now()) {
  let bits = 0, value = 0;
  const key = [];
  for (const ch of base32) {
    value = (value << 5) | "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(ch);
    bits += 5;
    if (bits >= 8) key.push((value >>> (bits -= 8)) & 0xff);
  }
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(ms / 30_000)));
  const mac = createHmac("sha1", Buffer.from(key)).update(counter).digest();
  return String((mac.readUInt32BE(mac[19] & 0x0f) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

/**
 * The first sign-in of an administrator: the right password gives only a token that sets up an authenticator app, and
 * every other route refuses it; the app is set up with a code computed from the key the server shows once, and that
 * finishes the sign-in, with ten recovery codes.
 */
const signIn = async (email, password) => {
  const { data: first } = await call("POST", "/auth/login", { body: { email, password } });
  assert.equal(first.token, undefined, "an administrator was signed in by the password alone");
  assert.equal(first.appEnrolmentRequired, true, "an administrator with no app was not asked to set one up");
  const limited = first.enrolmentToken;
  const refused = await call("GET", "/global/company/get", { token: limited, expected: 401 });
  assert.equal(refused.code, "APP_ENROLMENT_ONLY", "the token that sets the app up was accepted elsewhere");
  await call("GET", "/auth/profile", { token: limited, expected: 401 });
  const { data: started } = await call("POST", "/auth/app/start", { token: limited, body: {} });
  assert.match(started.secret, /^[A-Z2-7]{32}$/);
  assert.ok(started.otpauthUrl.startsWith("otpauth://totp/"), "the QR code's link is not an authenticator app's");
  const { data } = await call("POST", "/auth/app/confirm", { token: limited, body: { code: appCode(started.secret) } });
  const token = data.token ?? data.accessToken;
  assert.ok(token, "setting the app up gave no token");
  assert.equal(data.recoveryCodes?.length, 10, "setting the app up gave no recovery codes");
  return { token, user: data.user ?? data, secret: started.secret };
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
    if (process.env.APP_SECRET_FILE) writeFileSync(process.env.APP_SECRET_FILE, `${platform.secret}\n`, { mode: 0o600 });
    // From now on the password alone is not enough: the code of the app is asked for, and a wrong one is refused.
    assert.deepEqual((await call("POST", "/auth/login", { body: { email, password } })).data, { appCodeRequired: true, email });
    const wrong = appCode(platform.secret) === "000000" ? "111111" : "000000";
    assert.equal((await call("POST", "/auth/login", { body: { email, password, appCode: wrong }, expected: 401 })).code, "INVALID_APP_CODE");
    await call("GET", "/global/company/get", { token: platform.token });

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
