import { describe, expect, it } from "vitest";
import http from "http";
import { listen, send } from "@/test-support/gateway-arms";

/**
 * ISSUE #154: the arms' servers must not reset a connection whose body they did not read, and `send()` must still
 * fail loudly when a connection really fails.
 */
const BIG = Buffer.alloc(2 * 1024 * 1024 + 1, 7);
const post = { method: "POST", path: "/api/v1/admin/units/upload/u1/image", headers: { "content-type": "multipart/form-data; boundary=x", "content-length": BIG.length }, body: BIG };

async function withServer<T>(handler: (req: http.IncomingMessage, res: http.ServerResponse) => void, f: (base: string) => Promise<T>): Promise<T> {
  const { server, base } = await listen(handler);
  try {
    return await f(base);
  } finally {
    await new Promise<void>((r) => server.close(() => r()));
  }
}

describe("#154: gateway-arms send() and listen()", () => {
  it("an arm that answers 404 before reading a 2 MB body still delivers its 404, every time, under a busy event loop", async () => {
    const statuses = await withServer(
      (_req, res) => {
        res.writeHead(404, { "content-type": "application/json" });
        res.end('{"error":"Route not found"}');
      },
      async (base) => {
        // The load: block the event loop 3 ms out of every 1, as a full suite does to this worker.
        const busy = setInterval(() => {
          const until = Date.now() + 3;
          while (Date.now() < until);
        }, 1);
        const got: Array<number | string> = [];
        try {
          for (let i = 0; i < 150; i++) got.push(await send(base, post).then((a) => a.status, (e: Error) => e.message));
        } finally {
          clearInterval(busy);
        }
        return got;
      },
    );
    expect(statuses.filter((s) => s !== 404)).toEqual([]);
  }, 120_000);

  it("a connection the server resets without answering still rejects (a real failure is not hidden)", async () => {
    await withServer(
      (req) => req.socket.destroy(),
      async (base) => {
        await expect(send(base, { method: "GET", path: "/" })).rejects.toThrow(/ECONNRESET|socket hang up/);
      },
    );
  });

  it("an HTTP error status is an answer: a 500 resolves as a 500, it is not retried or turned into a pass", async () => {
    let hits = 0;
    const answer = await withServer(
      (_req, res) => {
        hits++;
        res.writeHead(500);
        res.end("boom");
      },
      (base) => send(base, { method: "POST", path: "/x", body: "{}" }),
    );
    expect({ status: answer.status, body: answer.body.toString(), hits }).toEqual({ status: 500, body: "boom", hits: 1 });
  });
});
