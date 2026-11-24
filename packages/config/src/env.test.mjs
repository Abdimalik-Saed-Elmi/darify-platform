// node --test. The package is built before this runs (turbo `test` dependsOn ^build), so the test
// reads dist/ - the thing that actually ships - rather than the source.
import test from "node:test";
import assert from "node:assert/strict";

const { requireEnv, optionalEnv, requireIntEnv, requireBoolEnv, nodeEnv, MissingConfigError } =
  await import("../dist/index.js");

test("requireEnv throws on absent and on blank, and names the variable", () => {
  assert.throws(() => requireEnv("NOPE", {}), MissingConfigError);
  assert.throws(() => requireEnv("NOPE", { NOPE: "   " }), /NOPE is not set/);
  assert.equal(requireEnv("YES", { YES: "x" }), "x");
});

test("optionalEnv falls back only when absent or blank", () => {
  assert.equal(optionalEnv("A", "d", {}), "d");
  assert.equal(optionalEnv("A", "d", { A: "" }), "d");
  assert.equal(optionalEnv("A", "d", { A: "v" }), "v");
});

test("requireIntEnv refuses anything that is not an integer", () => {
  assert.equal(requireIntEnv("P", { P: "5432" }), 5432);
  assert.equal(requireIntEnv("P", { P: "-1" }), -1);
  assert.throws(() => requireIntEnv("P", { P: "5432.5" }), /must be an integer/);
  assert.throws(() => requireIntEnv("P", { P: "5432abc" }), /must be an integer/);
});

test("requireBoolEnv refuses 1/0 and yes/no, so a typo cannot read as false", () => {
  assert.equal(requireBoolEnv("B", { B: "true" }), true);
  assert.equal(requireBoolEnv("B", { B: "FALSE" }), false);
  for (const bad of ["1", "0", "yes", "no", "on"]) {
    assert.throws(() => requireBoolEnv("B", { B: bad }), /exactly "true" or "false"/);
  }
});

test("nodeEnv defaults to development and refuses an unknown value", () => {
  assert.equal(nodeEnv({}), "development");
  assert.equal(nodeEnv({ NODE_ENV: "test" }), "test");
  assert.throws(() => nodeEnv({ NODE_ENV: "staging" }), /NODE_ENV must be one of/);
});
