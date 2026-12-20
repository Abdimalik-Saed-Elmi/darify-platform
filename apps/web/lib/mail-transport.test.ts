/**
 * The web app's mailbox (web.env) checks the mail server's certificate. A stand-in mail server on this machine, with a certificate of its own
 * authority: it is refused until SMTP_CA_FILE names that authority, and one with a certificate nobody signed is
 * refused always. The certificates are made here, by openssl, and live only for the test.
 */
import fs from "fs";
import os from "os";
import path from "path";
import tls from "tls";
import { execFileSync } from "child_process";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createMailTransport } from "./mail-transport";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "smtp-cert-"));
const file = (name: string) => path.join(dir, name);
const openssl = (...args: string[]) => execFileSync("openssl", args, { stdio: "pipe" });
const KEY = ["-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1", "-nodes"];

/** A mail server that says yes to everything and keeps the subjects it was sent. */
function standIn(cert: string, key: string) {
  const subjects: string[] = [];
  const server = tls.createServer({ cert: fs.readFileSync(cert), key: fs.readFileSync(key) }, (socket) => {
    const say = (text: string) => socket.write(`${text}\r\n`);
    let buffer = "";
    let data: string | null = null;
    say("220 mail");
    socket.on("data", (chunk) => {
      buffer += chunk.toString("utf8");
      let end: number;
      while ((end = buffer.indexOf("\r\n")) >= 0) {
        const line = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        if (data !== null) {
          if (line === ".") {
            subjects.push(/^Subject: (.*)$/m.exec(data)?.[1] ?? "");
            data = null;
            say("250 ok");
          } else data += `${line}\n`;
          continue;
        }
        const word = line.slice(0, 4).toUpperCase();
        if (word === "EHLO") say("250-mail\r\n250 AUTH PLAIN");
        else if (word === "AUTH") say("235 ok");
        else if (word === "DATA") {
          data = "";
          say("354 go on");
        } else if (word === "QUIT") {
          say("221 bye");
          socket.end();
        } else say("250 ok");
      }
    });
    socket.on("error", () => undefined);
  });
  server.on("tlsClientError", () => undefined);
  return { server, subjects };
}

let signed: ReturnType<typeof standIn>;
let unsigned: ReturnType<typeof standIn>;
const portOf = (s: tls.Server) => (s.address() as { port: number }).port;

beforeAll(async () => {
  openssl("req", "-x509", ...KEY, "-days", "2", "-subj", "/CN=Own mail authority", "-keyout", file("ca.key"), "-out", file("ca.crt"));
  openssl("req", "-new", ...KEY, "-subj", "/CN=127.0.0.1", "-keyout", file("mail.key"), "-out", file("mail.csr"));
  fs.writeFileSync(file("ext.cnf"), "subjectAltName=IP:127.0.0.1\n");
  openssl("x509", "-req", "-in", file("mail.csr"), "-CA", file("ca.crt"), "-CAkey", file("ca.key"), "-CAcreateserial",
    "-days", "2", "-extfile", file("ext.cnf"), "-out", file("mail.crt"));
  openssl("req", "-x509", ...KEY, "-days", "2", "-subj", "/CN=127.0.0.1", "-addext", "subjectAltName=IP:127.0.0.1",
    "-keyout", file("self.key"), "-out", file("self.crt"));
  signed = standIn(file("mail.crt"), file("mail.key"));
  unsigned = standIn(file("self.crt"), file("self.key"));
  await Promise.all([signed.server, unsigned.server].map((s) => new Promise<void>((r) => s.listen(0, "127.0.0.1", r))));
});

afterAll(() => {
  signed.server.close();
  unsigned.server.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

afterEach(() => {
  delete process.env.SMTP_CA_FILE;
});

function send(server: tls.Server, subject: string) {
  const env = { SMTP_HOST: "127.0.0.1", SMTP_PORT: String(portOf(server)), SMTP_SECURE: "true", EMAIL_USER: "u", EMAIL_PASS: "p", SMTP_CA_FILE: process.env.SMTP_CA_FILE } as unknown as NodeJS.ProcessEnv;
  const transport = createMailTransport(10_000, env);
  return transport.sendMail({ from: "office@example.test", to: "someone@example.test", subject, text: "hello" });
}

describe("mail checks the mail server's certificate", () => {
  it("refuses a server whose certificate no authority it knows has signed", async () => {
    await expect(send(signed.server, "own authority, not named")).rejects.toThrow(/certificate/i);
    await expect(send(unsigned.server, "signed by nobody")).rejects.toThrow(/certificate/i);
    expect(signed.subjects).toEqual([]);
    expect(unsigned.subjects).toEqual([]);
  });

  it("sends once SMTP_CA_FILE names the server's own authority, and still refuses a certificate it did not sign", async () => {
    process.env.SMTP_CA_FILE = file("ca.crt");
    await send(signed.server, "own authority, named");
    expect(signed.subjects).toEqual(["own authority, named"]);
    await expect(send(unsigned.server, "signed by nobody, with a file named")).rejects.toThrow(/certificate/i);
    expect(unsigned.subjects).toEqual([]);
  });

  it("does not send when SMTP_CA_FILE names a file that is not there", () => {
    process.env.SMTP_CA_FILE = file("missing.crt");
    expect(() => send(signed.server, "x")).toThrow(/SMTP_CA_FILE/);
  });
});
