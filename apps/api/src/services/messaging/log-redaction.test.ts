import { describe, expect, it } from "vitest";
import { redactForLog, redactJsonForLog } from "./log-redaction";

const SECRET = "0123456789abcdef".repeat(4);
const ask = [{ value: SECRET, marker: "[kept out]" }];

describe("redactForLog", () => {
  it("with nothing asked, hands back the very same string", () => {
    const text = `see https://x.test/l/${SECRET}`;
    expect(redactForLog(text)).toBe(text);
    expect(redactForLog(text, null)).toBe(text);
    expect(redactForLog(text, [])).toBe(text);
  });

  it("replaces every occurrence of the exact value, and nothing else", () => {
    expect(redactForLog(`a ${SECRET} b ${SECRET} c`, ask)).toBe("a [kept out] b [kept out] c");
    expect(redactForLog(`a ${SECRET.slice(0, 63)} b`, ask)).toBe(`a ${SECRET.slice(0, 63)} b`);
  });

  it("treats the value as text, never as a pattern, and the marker as text too", () => {
    expect(redactForLog("a.b a+b $& x", [{ value: "a.b", marker: "$&" }])).toBe("$& a+b $& x");
  });

  it("ignores an empty value: it would otherwise put the marker between every character", () => {
    expect(redactForLog("abc", [{ value: "", marker: "X" }])).toBe("abc");
  });
});

describe("redactJsonForLog", () => {
  it("with nothing asked, hands back the very same object", () => {
    const answer = { a: SECRET };
    expect(redactJsonForLog(answer)).toBe(answer);
  });

  it("reaches every string at any depth, keys included, and leaves other values as they were", () => {
    expect(redactJsonForLog({ a: SECRET, n: 1, t: true, z: null, deep: [{ x: `echo ${SECRET}` }], [SECRET]: "k" }, ask)).toEqual({
      a: "[kept out]",
      n: 1,
      t: true,
      z: null,
      deep: [{ x: "echo [kept out]" }],
      "[kept out]": "k",
    });
  });
});
