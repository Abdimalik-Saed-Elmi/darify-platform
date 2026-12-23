/**
 * Test-only (P2-03): the two arms every gateway fall-through proof compares.
 *
 *   BEFORE - `http.createServer(legacyApp)`: exactly how src/index.ts served the app before P2-03.
 *   AFTER  - `http.createServer(gateway)`, the NestJS gateway with ANOTHER instance of the same legacy
 *            app as its fallback: how src/index.ts serves it now.
 *
 * Two instances, built by the same factory, so per-app state (the rate limiter's memory store) is the
 * same on both sides when both receive the same request sequence. A request is sent to BEFORE and then
 * to AFTER, and the two raw answers are compared: status code, status message, every raw header in
 * order (only `Date` is masked), and the body as bytes.
 */
import http from "http";
import net, { type AddressInfo } from "net";
import type { INestApplication } from "@nestjs/common";

export interface RawAnswer {
  status: number;
  statusMessage: string;
  /** Raw header name/value pairs in wire order, `Date` masked. */
  headers: Array<[string, string]>;
  body: Buffer;
}

export interface Arms {
  before: string;
  after: string;
  gateway: INestApplication;
  close(): Promise<void>;
}

type Handler = (req: http.IncomingMessage, res: http.ServerResponse) => void;

/**
 * ISSUE #154: an arm that answers BEFORE it has read the request body (the legacy app alone answers its 404 to a moved
 * upload route with 2 MB of picture still unread) must not reset the connection. Node closes a `Connection: close`
 * socket with `destroySoon()`: FIN, then destroy as soon as the answer is flushed. Destroying a socket whose receive
 * buffer still holds unread body sends an RST instead of a clean close, and on Windows an RST discards any answer the
 * client has not read yet, so `send()` failed with `read ECONNRESET` under load.
 *
 * On these test servers the socket still sends its FIN at the same moment (the answer's bytes are unchanged), but is
 * destroyed only once the client has finished sending and closed its side: Node's own parser reads and discards the
 * rest of the body, nothing is left unread, and no RST goes out. A client that never closes is cut after 10 s, so
 * `close()` cannot hang.
 */
function drainBeforeDestroy(socket: net.Socket) {
  socket.destroySoon = function (this: net.Socket) {
    if (this.writable) this.end();
    if (this.readableEnded) {
      this.destroy();
      return;
    }
    const cut = setTimeout(() => this.destroy(), 10_000);
    cut.unref();
    this.once("close", () => clearTimeout(cut));
    this.once("end", () => this.destroy());
    this.resume();
  };
}

export async function listen(handler: Handler): Promise<{ server: http.Server; base: string }> {
  const server = http.createServer(handler);
  server.on("connection", drainBeforeDestroy);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return { server, base: `http://127.0.0.1:${(server.address() as AddressInfo).port}` };
}

export async function startArms(build: () => Handler, createGateway: (legacy: Handler) => Promise<INestApplication>): Promise<Arms> {
  // The recordings were made when every request was counted by address, and they hold its headers. What they prove is
  // that a moved route answers the same bytes; who a request is counted for has its own test (lib/request-limit.test.ts).
  process.env.API_REQUESTS_PER_USER = "0";
  const before = await listen(build());
  const gateway = await createGateway(build());
  const after = await listen(gateway.getHttpAdapter().getInstance());
  return {
    before: before.base,
    after: after.base,
    gateway,
    async close() {
      await new Promise<void>((r) => before.server.close(() => r()));
      await new Promise<void>((r) => after.server.close(() => r()));
      await gateway.close();
    },
  };
}

export interface RawRequest {
  method: string;
  path: string;
  headers?: Record<string, string | number>;
  body?: Buffer | string;
}

export function send(base: string, r: RawRequest): Promise<RawAnswer> {
  return new Promise((resolve, reject) => {
    const req = http.request(`${base}${r.path}`, { method: r.method, headers: r.headers, agent: false }, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (c: Buffer) => chunks.push(c));
      res.on("end", () => {
        const headers: Array<[string, string]> = [];
        for (let i = 0; i < res.rawHeaders.length; i += 2) {
          const name = res.rawHeaders[i];
          headers.push([name, name.toLowerCase() === "date" ? "<masked>" : res.rawHeaders[i + 1]]);
        }
        resolve({ status: res.statusCode ?? 0, statusMessage: res.statusMessage ?? "", headers, body: Buffer.concat(chunks) });
      });
      res.on("error", reject);
    });
    req.setTimeout(60_000, () => req.destroy(new Error(`timeout: ${r.method} ${r.path}`)));
    req.on("error", reject);
    if (r.body !== undefined) req.write(r.body);
    req.end();
  });
}

/** The comparable form: a body as base64 so a byte difference is a string difference. */
export function comparable(a: RawAnswer) {
  return { status: a.status, statusMessage: a.statusMessage, headers: a.headers, body: a.body.toString("base64") };
}
