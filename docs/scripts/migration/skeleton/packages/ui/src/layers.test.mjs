import test from "node:test";
import assert from "node:assert/strict";

const { cn, layerOf, MEANING_COLOURS, COLOUR_LAYERS } = await import("../dist/index.js");

test("cn merges and lets the later Tailwind class win", () => {
  assert.equal(cn("px-2", "px-4"), "px-4");
  assert.equal(cn("a", null, undefined, "c"), "a c");
});

test("each layer's own tokens are classified to that layer", () => {
  assert.equal(layerOf("--brand-primary"), "brand");
  assert.equal(layerOf("var(--company-secondary)"), "company");
  assert.equal(layerOf("--overdue"), "meaning");
  assert.equal(layerOf("--vacant-bg"), "meaning");
});

test("a token that reads as two layers at once is refused, not guessed", () => {
  // The crossing the gate exists to catch: a brand token carrying a data meaning.
  assert.equal(layerOf("--brand-paid"), null);
  assert.equal(layerOf("--company-overdue"), null);
  assert.equal(layerOf("not-a-variable"), null);
});

test("the three layers and the six meaning colours are the declared set", () => {
  assert.deepEqual([...COLOUR_LAYERS], ["brand", "company", "meaning"]);
  assert.deepEqual([...MEANING_COLOURS], ["paid", "due", "overdue", "vacant", "occupied", "alarm"]);
});
