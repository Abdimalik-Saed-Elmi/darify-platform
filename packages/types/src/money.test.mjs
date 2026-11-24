import test from "node:test";
import assert from "node:assert/strict";

const { amountMinor, basisPoints, applyBasisPoints, requireCompanyScope, GLOBAL_MODELS } =
  await import("../dist/index.js");

test("a non-integer amount is refused, because money is never a float", () => {
  assert.throws(() => amountMinor(10.5), /must be an integer/);
  assert.throws(() => basisPoints(0.5), /must be an integer/);
  assert.equal(amountMinor(1050), 1050);
});

test("applyBasisPoints rounds half-up and symmetrically about zero", () => {
  assert.equal(applyBasisPoints(amountMinor(10_000), basisPoints(10_000)), 10_000);
  assert.equal(applyBasisPoints(amountMinor(10_000), basisPoints(250)), 250);
  // 333 * 0.05% = 0.1665 minor units -> 0
  assert.equal(applyBasisPoints(amountMinor(333), basisPoints(5)), 0);
  // 1005 * 50% = 502.5 -> 503, and -1005 * 50% -> -503
  assert.equal(applyBasisPoints(amountMinor(1005), basisPoints(5000)), 503);
  assert.equal(applyBasisPoints(amountMinor(-1005), basisPoints(5000)), -503);
});

test("an absent Company scope refuses rather than widening", () => {
  assert.throws(() => requireCompanyScope(undefined), /Company scope is required/);
  assert.throws(() => requireCompanyScope({ companyId: "  " }), /Company scope is required/);
  assert.deepEqual(requireCompanyScope({ companyId: "c1" }), { companyId: "c1" });
});

test("the exempt list holds exactly the seven global models, each with a reason", () => {
  const names = Object.keys(GLOBAL_MODELS).sort();
  assert.equal(names.length, 7);
  assert.deepEqual(names, [
    "PlatformEmailTemplate",
    "PlatformIntegrationSettings",
    "PromoCode",
    "SubscriptionFeatureDefinition",
    "SubscriptionPlan",
    "SubscriptionPlanFeature",
    "SubscriptionPlanVersion",
  ]);
  for (const [name, reason] of Object.entries(GLOBAL_MODELS)) {
    assert.ok(reason.length > 10, `${name} is exempt without a written reason`);
  }
});
