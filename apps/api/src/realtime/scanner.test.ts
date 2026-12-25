import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import http from "http";
import net from "net";
import type { AddressInfo } from "net";

/**
 * THE SCANNER SOCKET, THROUGH THE SERVER THE PRODUCT STARTS.
 *
 * A point of sale and a phone meet over socket.io on the API's own http server. This file runs src/index.ts itself - the
 * NestJS gateway, the http server, socket.io with the CORS whitelist and the scanner's handlers - and pairs two clients on it.
 * It records what the socket does today; one of the things it does today is a fault, and the case says so.
 *
 * What is not real, and why:
 *   - the database: src/index.ts only opens it, and the scanner reads none;
 *   - Redis: the scanner keeps a pairing session there and refuses everybody without it. No Redis runs beside the tests, so
 *     a small server below speaks as much of its protocol as src/lib/redis.ts and the scanner ask for. No key expires on it;
 *   - the pairing session itself: nothing in the API creates one, so each case writes its own, in the form scanner.ts reads;
 *   - the socket.io client: the API does not have that package, so the few frames of its protocol are written out here.
 */
vi.mock("@/lib/prisma", () => ({ default: { $connect: async () => undefined, $disconnect: async () => undefined } }));
// Port 0: the system picks a free port as the server listens. Only the number is replaced; PORT itself may not be 0.
vi.mock("@/lib/config", async (original) => ({ ...(await original<typeof import("@/lib/config")>()), port: "0" }));
vi.mock("@/lib/process-fault", () => ({ installProcessFaultHandlers: () => true, flushProcessFaults: async () => undefined }));

const ORIGIN = "http://localhost:3000"; // on the app's whitelist unconditionally
const keys = new Map<string, string>();
const lifetimes = new Map<string, number>();

/** As much of a Redis server as is asked for: commands arrive as arrays of bulk strings, whole or in pieces. */
function redisServer(): net.Server {
  const bulk = (v: string | undefined) => (v === undefined ? "$-1\r\n" : `$${Buffer.byteLength(v)}\r\n${v}\r\n`);
  const answer = ([name, key, value, ...rest]: string[]): string => {
    switch (name.toLowerCase()) {
      case "info":
        return bulk("redis_version:7.0.0\r\nloading:0\r\n");
      case "get":
        return bulk(keys.get(key));
      case "set":
        keys.set(key, value);
        if (rest[0]?.toUpperCase() === "EX") lifetimes.set(key, Number(rest[1]));
        return "+OK\r\n";
      case "incr":
        keys.set(key, String(Number(keys.get(key) ?? 0) + 1));
        return `:${keys.get(key)}\r\n`;
      case "expire":
        lifetimes.set(key, Number(value));
        return ":1\r\n";
      case "client":
      case "quit":
        return "+OK\r\n"; // and after "quit" the connection is closed, below
      default:
        return `-ERR unknown command '${name}'\r\n`;
    }
  };
  return net.createServer((socket) => {
    let waiting = "";
    socket.on("error", () => undefined);
    socket.on("data", (data) => {
      waiting += data.toString("latin1");
      for (;;) {
        const head = /^\*(\d+)\r\n/.exec(waiting);
        if (!head) return;
        let at = head[0].length;
        const command: string[] = [];
        while (command.length < Number(head[1])) {
          const size = /^\$(\d+)\r\n/.exec(waiting.slice(at));
          if (!size) return;
          const from = at + size[0].length;
          const to = from + Number(size[1]);
          if (waiting.length < to + 2) return;
          command.push(waiting.slice(from, to));
          at = to + 2;
        }
        waiting = waiting.slice(at);
        socket.write(answer(command));
        if (command[0].toLowerCase() === "quit") socket.end();
      }
    });
  });
}

type Socket = { send(data: string): void; close(): void; onmessage: ((e: { data: unknown }) => void) | null; onerror: ((e: unknown) => void) | null; onclose: (() => void) | null };
const WebSocketClient = (globalThis as unknown as { WebSocket: new (url: string) => Socket }).WebSocket; // Node 22's own

/** A socket.io client: what it was sent, in order, one event at a time. */
class Client {
  private readonly events: [string, unknown][] = [];
  private wake: (() => void) | null = null;
  private constructor(private readonly socket: Socket) {}

  static open(): Promise<Client> {
    const socket = new WebSocketClient(`ws://127.0.0.1:${port}/socket.io/?EIO=4&transport=websocket`);
    const client = new Client(socket);
    return new Promise((resolve, reject) => {
      socket.onerror = () => reject(new Error("the socket did not open"));
      socket.onmessage = ({ data }) => {
        const frame = String(data);
        if (frame.startsWith("0")) socket.send("40"); // opened: join the default namespace
        else if (frame === "2") socket.send("3"); // ping, pong
        else if (frame.startsWith("40")) resolve(client);
        else if (frame.startsWith("42")) {
          client.events.push(JSON.parse(frame.slice(2)) as [string, unknown]);
          client.wake?.();
        }
      };
    });
  }
  emit(event: string, payload?: unknown): void {
    this.socket.send(`42${JSON.stringify(payload === undefined ? [event] : [event, payload])}`);
  }
  async next(): Promise<[string, unknown]> {
    while (!this.events.length) await new Promise<void>((r) => (this.wake = r));
    return this.events.shift()!;
  }
  close(): Promise<void> {
    return new Promise((r) => {
      this.socket.onclose = () => r();
      this.socket.close();
    });
  }
}

let port = 0;
let server: http.Server | undefined;
let redis: net.Server;
const clients: Client[] = [];
const open = async () => {
  const c = await Client.open();
  clients.push(c);
  return c;
};
const listeningOn = (s: net.Server) => new Promise<number>((r) => s.listen(0, "127.0.0.1", () => r((s.address() as AddressInfo).port)));

/** A pairing session as scanner.ts reads it. */
function session(sessionId: string): { sessionId: string; secret: string } {
  keys.set(`scanner:pair:${sessionId}`, JSON.stringify({ sessionId, secret: "s-1", companyId: "c-1", createdAt: 1, locked: false }));
  return { sessionId, secret: "s-1" };
}
const stored = (sessionId: string) => JSON.parse(keys.get(`scanner:pair:${sessionId}`)!) as { locked: boolean; lockedBySocketId?: string };

/** The point of sale and the phone, joined to one session. */
async function pair(sessionId: string) {
  const ticket = session(sessionId);
  const [pos, phone] = [await open(), await open()];
  pos.emit("scanner:pos:join", ticket);
  expect(await pos.next()).toEqual(["scanner:joined", { role: "pos", sessionId }]);
  phone.emit("scanner:phone:join", ticket);
  expect(await phone.next()).toEqual(["scanner:joined", { role: "phone", sessionId }]);
  for (const c of [pos, phone]) expect(await c.next()).toEqual(["scanner:status", { sessionId, paired: true }]);
  return { ticket, pos, phone };
}

const signals = ["SIGTERM", "SIGINT"] as const;
const before = signals.map((s) => process.listeners(s));

beforeAll(async () => {
  redis = redisServer();
  const redisPort = await listeningOn(redis);
  vi.stubEnv("REDIS_URL", `redis://127.0.0.1:${redisPort}`);
  vi.stubEnv("SUKAAN_DB", "mongo");
  vi.stubEnv("DATABASE_URL", "mongodb://127.0.0.1:1/never-opened");
  vi.stubEnv("JWT_SECRET_KEY", "scanner-socket-test-key-of-at-least-32-characters");

  const createServer = vi.spyOn(http, "createServer");
  await import("@/index");
  // NestJS makes a server of its own first and never listens on it; the product's is the one that does.
  await vi.waitFor(() => expect((server = createServer.mock.results.map((r) => r.value as http.Server).find((s) => s.listening))).toBeDefined(), { timeout: 60_000 });
  port = (server!.address() as AddressInfo).port;
  createServer.mockRestore();
  const { isRedisConnected } = await import("@/lib/redis");
  await vi.waitFor(() => expect(isRedisConnected()).toBe(true), { timeout: 10_000 });
}, 180_000);

afterAll(async () => {
  for (const c of clients) void c.close();
  await (await import("@/lib/redis")).closeRedis();
  server?.closeAllConnections();
  await new Promise<void>((r) => (server ? server.close(() => r()) : r()));
  await new Promise<void>((r) => redis.close(() => r()));
  signals.forEach((s, i) => process.listeners(s).filter((l) => !before[i].includes(l)).forEach((l) => process.off(s, l as never)));
  vi.unstubAllEnvs();
});

describe("the scanner socket on the server src/index.ts starts", () => {
  it("shares the server with the API, and lets in the origins the API lets in", async () => {
    expect((await fetch(`http://127.0.0.1:${port}/health`)).status).toBe(200);
    const handshake = (origin: string) => fetch(`http://127.0.0.1:${port}/socket.io/?EIO=4&transport=polling`, { headers: { origin } });
    const known = await handshake(ORIGIN);
    expect([known.status, known.headers.get("access-control-allow-origin"), known.headers.get("access-control-allow-credentials")]).toEqual([200, ORIGIN, "true"]);
    expect((await handshake("https://elsewhere.example")).headers.get("access-control-allow-origin")).toBeNull();
  });

  it("pairs a point of sale and a phone, and hands the phone's scans to both", async () => {
    const { pos, phone } = await pair("one");
    expect(stored("one").locked).toBe(true);
    expect(lifetimes.get("scanner:pair:one")).toBe(300);

    pos.emit("scanner:barcode", { sessionId: "one", barcode: "from-the-till" }); // only the paired phone may publish: dropped
    phone.emit("scanner:barcode", { sessionId: "one", barcode: "   " }); // nothing in it: dropped
    phone.emit("scanner:barcode", { sessionId: "one", barcode: "x".repeat(129) }); // too long: dropped
    phone.emit("scanner:barcode", { sessionId: "one", barcode: " 6291041500213 " });
    for (const c of [pos, phone]) expect(await c.next()).toEqual(["scanner:barcode", { sessionId: "one", barcode: "6291041500213", ts: expect.any(Number) }]);
  });

  it("keeps one session's scans out of another", async () => {
    const [a, b] = [await pair("two-a"), await pair("two-b")];
    a.phone.emit("scanner:barcode", { sessionId: "two-b", barcode: "not-yours" }); // the phone of another session: dropped
    a.phone.emit("scanner:barcode", { sessionId: "two-a", barcode: "111" });
    expect(await a.pos.next()).toEqual(["scanner:barcode", expect.objectContaining({ barcode: "111" })]);
    b.phone.emit("scanner:barcode", { sessionId: "two-b", barcode: "222" });
    expect(await b.pos.next()).toEqual(["scanner:barcode", expect.objectContaining({ barcode: "222" })]);
  });

  it("refuses a join with no ticket, a wrong secret, no such session, or a second phone", async () => {
    const { ticket } = await pair("three");
    const other = await open();
    const refused = async (event: string, payload: unknown, code: string) => {
      other.emit(event, payload);
      expect(await other.next(), `${event} ${code}`).toEqual(["scanner:error", { code, message: expect.any(String) }]);
    };
    for (const event of ["scanner:pos:join", "scanner:phone:join"]) {
      await refused(event, undefined, "BAD_REQUEST");
      await refused(event, { ...ticket, secret: "s-2" }, "UNAUTHORIZED");
      await refused(event, { ...ticket, sessionId: "never-made" }, "NOT_FOUND");
    }
    await refused("scanner:phone:join", ticket, "LOCKED");
  });

  it("passes ten scans on, and drops the eleventh of the same second", async () => {
    const { ticket, pos, phone } = await pair("four");
    for (let i = 1; i <= 11; i++) phone.emit("scanner:barcode", { sessionId: ticket.sessionId, barcode: `n-${i}` });
    // All eleven are counted before the point of sale asks to join again, so its answer comes after every scan it was sent.
    // The count's lifetime of a second is set after the first answer, which can be later than the eleventh count.
    await vi.waitFor(() => expect([keys.get("scanner:rate:four"), lifetimes.get("scanner:rate:four")]).toEqual(["11", 1]));
    pos.emit("scanner:pos:join", ticket);
    const got: string[] = [];
    for (;;) {
      const [event, payload] = await pos.next();
      if (event === "scanner:joined") break;
      got.push((payload as { barcode: string }).barcode);
    }
    expect(got.sort()).toEqual(Array.from({ length: 10 }, (_, i) => `n-${i + 1}`).sort());
  });

  /**
   * TODAY'S FAULT, recorded and not approved. scanner.ts means to free the session when the paired phone goes, but it looks for the
   * session in the socket's rooms, and socket.io has emptied them by the time it says "disconnect". So the session stays locked
   * to a phone that is gone, the point of sale is not told, and the same person's phone is refused until the session ends.
   */
  it("leaves the session locked when the paired phone goes", async () => {
    const { ticket, pos, phone } = await pair("five");
    const locked = stored("five");
    await phone.close();
    await new Promise((r) => setTimeout(r, 300)); // time enough to free it, had the handler found it
    const again = await open();
    again.emit("scanner:phone:join", ticket);
    expect(await again.next()).toEqual(["scanner:error", { code: "LOCKED", message: "Session already paired" }]);
    expect(stored("five")).toEqual(locked);
    pos.emit("scanner:pos:join", ticket);
    expect((await pos.next())[0]).toBe("scanner:joined"); // and no "paired: false" before it
  });
});
