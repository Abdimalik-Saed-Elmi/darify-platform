import { inspect } from "node:util";
import express from "express";
import { afterEach, describe, expect, it, vi } from "vitest";

import fileUploadErrorHandler from "./fileUploadErrorHandler";

/**
 * A REQUEST'S BODY IS NOT WRITTEN TO THE CONSOLE WHEN IT CANNOT BE READ. The JSON parser's error carries the body whole
 * and may quote it in its message; of such an error the console gets its kind and status. The answer is unchanged.
 */
const PASSWORD = "Invented-pass-1!"; // invented

async function post(path: string, body: string) {
  const app = express()
    .use(express.json())
    .post("/login", (_req, res) => void res.json({ ok: true }))
    .post("/upload", (_req, _res, next) => next(new Error("the disk is full")))
    .use(fileUploadErrorHandler);
  const server = app.listen(0, "127.0.0.1");
  try {
    await new Promise((done) => server.once("listening", done));
    const at = `http://127.0.0.1:${(server.address() as { port: number }).port}${path}`;
    const res = await fetch(at, { method: "POST", headers: { "content-type": "application/json" }, body });
    return { status: res.status, body: (await res.json()) as { success?: boolean; error?: string } };
  } finally {
    await new Promise((done) => server.close(done));
  }
}

describe("fileUploadErrorHandler and the console", () => {
  const printed: string[] = [];
  const listen = () => {
    printed.length = 0;
    vi.spyOn(console, "error").mockImplementation((...args) => void printed.push(args.map((a) => (typeof a === "string" ? a : inspect(a, { depth: 6 }))).join(" ")));
  };
  afterEach(() => vi.restoreAllMocks());

  it.each([
    ["cut short", `{"email":"deqa@example.test","password":"${PASSWORD}"`],
    ["with a stray letter", `{"email":"deqa@example.test","password":"${PASSWORD}"x}`],
  ])("a JSON body %s: the answer is as it was, and no part of the body is printed", async (_why, body) => {
    listen();
    const answer = await post("/login", body);
    expect(answer.status).toBe(500);
    expect(answer.body.success).toBe(false);
    expect(typeof answer.body.error).toBe("string");
    const text = printed.join("\n");
    for (const hidden of [PASSWORD, "Invented", "deqa@example.test"]) expect(text).not.toContain(hidden);
    expect(text).toContain("File Upload Error:");
    expect(text).toContain("entity.parse.failed");
  });

  it("any other error is printed as it was", async () => {
    listen();
    const answer = await post("/upload", "{}");
    expect(answer).toEqual({ status: 500, body: { success: false, error: "the disk is full" } });
    expect(printed.join("\n")).toContain("the disk is full");
  });
});
