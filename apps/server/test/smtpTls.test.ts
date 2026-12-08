/**
 * The relay's encryption settings against a stand-in relay that speaks SMTP and TLS (stage 32's
 * follow-ups: implicit TLS and a real STARTTLS upgrade had not been tried). The stand-in's
 * certificate is made for the run and signed by nobody, so the settings that check certificates
 * must refuse it, and opportunistic STARTTLS must encrypt anyway.
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer, type Server, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { TLSSocket } from "node:tls";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { SmtpSecurity } from "../src/config.js";
import { smtpTransport } from "../src/mail/mailer.js";

let dir = "";
let key: Buffer | null = null;
let cert: Buffer | null = null;

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "frontier-smtp-"));
  try {
    execFileSync(
      "openssl",
      [
        "req",
        "-x509",
        "-newkey",
        "rsa:2048",
        "-nodes",
        "-keyout",
        join(dir, "key.pem"),
        "-out",
        join(dir, "cert.pem"),
        "-days",
        "1",
        "-subj",
        "/CN=localhost",
      ],
      { stdio: "ignore" },
    );
    key = readFileSync(join(dir, "key.pem"));
    cert = readFileSync(join(dir, "cert.pem"));
  } catch {
    key = cert = null;
  }
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

interface Relay {
  port: number;
  /** One line per message received: whether it came over TLS. */
  received: { tls: boolean; data: string }[];
  close: () => Promise<void>;
}

/**
 * A relay that answers enough SMTP for nodemailer: EHLO (offering STARTTLS when `starttls`),
 * STARTTLS, MAIL, RCPT, DATA, QUIT. With `implicit` the connection is TLS from its first byte.
 */
function relay(o: { starttls: boolean; implicit?: boolean }): Promise<Relay> {
  const received: Relay["received"] = [];
  const serve = (raw: Socket | TLSSocket) => {
    let socket: Socket | TLSSocket = raw;
    let buffer = "";
    let inData = false;
    let data = "";
    const say = (line: string) => socket.write(line + "\r\n");
    const onData = (chunk: Buffer) => {
      buffer += chunk.toString("utf8");
      let at: number;
      while ((at = buffer.indexOf("\r\n")) >= 0) {
        const line = buffer.slice(0, at);
        buffer = buffer.slice(at + 2);
        if (inData) {
          if (line === ".") {
            inData = false;
            received.push({ tls: socket instanceof TLSSocket, data });
            data = "";
            say("250 OK queued");
          } else data += line + "\n";
          continue;
        }
        const verb = line.slice(0, 4).toUpperCase();
        if (verb === "EHLO") {
          const tls = socket instanceof TLSSocket;
          if (o.starttls && !tls) {
            say("250-localhost");
            say("250 STARTTLS");
          } else say("250 localhost");
        } else if (verb === "HELO") say("250 localhost");
        else if (verb === "STAR") {
          say("220 Go ahead");
          socket.removeListener("data", onData);
          const secure = new TLSSocket(socket, { isServer: true, key: key!, cert: cert! });
          socket = secure;
          secure.on("data", onData);
          secure.on("error", () => undefined);
        } else if (verb === "MAIL" || verb === "RCPT") say("250 OK");
        else if (verb === "DATA") {
          inData = true;
          say("354 End with .");
        } else if (verb === "QUIT") {
          say("221 Bye");
          socket.end();
        } else say("502 Not here");
      }
    };
    socket.on("data", onData);
    socket.on("error", () => undefined);
    say("220 localhost stand-in");
  };
  const open = new Set<Socket>();
  const server: Server = createServer((raw) => {
    open.add(raw);
    raw.on("close", () => open.delete(raw));
    if (o.implicit) {
      const secure = new TLSSocket(raw, { isServer: true, key: key!, cert: cert! });
      secure.on("error", () => undefined);
      serve(secure);
    } else serve(raw);
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      resolve({
        port: typeof address === "object" && address ? address.port : 0,
        received,
        close: () =>
          new Promise((done) => {
            for (const socket of open) socket.destroy();
            server.close(() => done());
          }),
      });
    });
  });
}

const FROM = { name: "Frontier", address: "noreply@example.com" };
const MESSAGE = { to: "wren@example.com", subject: "Hello", text: "Hi.", html: "<p>Hi.</p>" };

function send(port: number, security: SmtpSecurity) {
  return smtpTransport(
    {
      kind: "smtp",
      host: "127.0.0.1",
      port,
      security,
      user: null,
      password: null,
      from: FROM,
    },
    2000,
  ).deliver(FROM, MESSAGE);
}

describe("the relay's encryption", () => {
  it("opportunistic STARTTLS upgrades when the relay offers it, whoever signed its certificate", async (ctx) => {
    if (!key) ctx.skip();
    const r = await relay({ starttls: true });
    try {
      await send(r.port, "starttls");
      expect(r.received).toHaveLength(1);
      expect(r.received[0]!.tls).toBe(true);
      expect(r.received[0]!.data).toContain("Subject: Hello");
    } finally {
      await r.close();
    }
  });

  it("opportunistic STARTTLS sends in the clear to a relay that offers no STARTTLS", async (ctx) => {
    if (!key) ctx.skip();
    const r = await relay({ starttls: false });
    try {
      await send(r.port, "starttls");
      expect(r.received.map((m) => m.tls)).toEqual([false]);
    } finally {
      await r.close();
    }
  });

  it("required STARTTLS refuses a relay without it, and a certificate nobody vouches for", async (ctx) => {
    if (!key) ctx.skip();
    const plain = await relay({ starttls: false });
    const upgraded = await relay({ starttls: true });
    try {
      await expect(send(plain.port, "required")).rejects.toThrow();
      await expect(send(upgraded.port, "required")).rejects.toThrow(/certificate/i);
      expect([...plain.received, ...upgraded.received]).toEqual([]);
    } finally {
      await plain.close();
      await upgraded.close();
    }
  });

  it("implicit TLS speaks TLS from the start, and checks the certificate", async (ctx) => {
    if (!key) ctx.skip();
    const r = await relay({ starttls: false, implicit: true });
    try {
      await expect(send(r.port, "tls")).rejects.toThrow(/certificate/i);
      expect(r.received).toEqual([]);
    } finally {
      await r.close();
    }
  });

  it("none never upgrades, even when the relay offers it", async (ctx) => {
    if (!key) ctx.skip();
    const r = await relay({ starttls: true });
    try {
      await send(r.port, "none");
      expect(r.received.map((m) => m.tls)).toEqual([false]);
    } finally {
      await r.close();
    }
  });
});
