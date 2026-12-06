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
import type { AddressInfo } from "net";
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

async function listen(handler: Handler): Promise<{ server: http.Server; base: string }> {
  const server = http.createServer(handler);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return { server, base: `http://127.0.0.1:${(server.address() as AddressInfo).port}` };
}

export async function startArms(build: () => Handler, createGateway: (legacy: Handler) => Promise<INestApplication>): Promise<Arms> {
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
