import { createServer } from "node:net";
import { DomainError } from "@vetoflux/errors";
import { afterEach, describe, expect, it } from "vitest";
import { EmailAddress } from "../../../../src/shared/domain/value-objects/email-address.value-object.ts";
import {
  SmtpEmailSender,
  SMTP_SEND_TIMEOUT_MS,
  type ISmtpSettings,
} from "../../../../src/modules/email-delivery/infrastructure/services/smtp/smtp-email-sender.ts";
import { FakeSmtpServer, type IFakeSmtpOptions } from "./fake-smtp-server.ts";

const RECIPIENT = "bob.secret@recipient-example.com";
const ROW_ID = "0b6f2c1e-1111-4222-8333-444455556666";

const servers: FakeSmtpServer[] = [];
const senders: SmtpEmailSender[] = [];

async function startServer(options: IFakeSmtpOptions = {}): Promise<FakeSmtpServer> {
  const server = await FakeSmtpServer.start(options);
  servers.push(server);
  return server;
}

function makeSender(port: number, overrides: Partial<ISmtpSettings> = {}): SmtpEmailSender {
  const sender = new SmtpEmailSender({
    host: "127.0.0.1",
    port,
    requireTls: false,
    auth: null,
    from: { name: "Vetoflux", address: "no-reply@vetoflux.test" },
    ...overrides,
  });
  senders.push(sender);
  return sender;
}

function emailToSend() {
  return {
    messageId: ROW_ID,
    to: EmailAddress.create(RECIPIENT),
    subject: "You are invited",
    text: "Join the workspace: https://example.test/invite/abc",
  };
}

async function captureError(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error("expected the send to fail");
}

function expectUnavailableWithoutLeaks(error: unknown, serverText: string): void {
  expect(error).toBeInstanceOf(DomainError);
  const domainError = error as DomainError;
  expect(domainError.code).toBe("VF_DEPENDENCY_UNAVAILABLE");
  expect(domainError.cause).toBeUndefined();
  const visible = JSON.stringify([domainError.message, domainError.details]);
  expect(visible).not.toContain(RECIPIENT);
  expect(visible).not.toContain(serverText);
}

afterEach(async () => {
  for (const sender of senders.splice(0)) sender.close();
  for (const server of servers.splice(0)) await server.close();
});

describe("SmtpEmailSender", () => {
  it("sends to the right recipient from the configured sender, as plain text", async () => {
    const server = await startServer();
    const sender = makeSender(server.port);

    await sender.send(emailToSend());

    expect(server.commands.some((c) => /^MAIL FROM:\s*<no-reply@vetoflux\.test>/i.test(c))).toBe(
      true,
    );
    expect(
      server.commands.some((c) =>
        c.toUpperCase().startsWith(`RCPT TO:<${RECIPIENT.toUpperCase()}>`),
      ),
    ).toBe(true);
    expect(server.data).toContain("Subject: You are invited");
    expect(server.data).toContain("Join the workspace: https://example.test/invite/abc");
    expect(server.data).toContain("no-reply@vetoflux.test");
    expect(server.data).not.toContain("text/html");
  });

  it("uses <rowId@from-domain> as the Message-ID and returns it as the provider message id", async () => {
    const server = await startServer();
    const sender = makeSender(server.port);

    const result = await sender.send(emailToSend());

    const expected = `<${ROW_ID}@vetoflux.test>`;
    expect(server.data).toContain(`Message-ID: ${expected}`);
    expect(result).toEqual({ outcome: "sent", providerMessageId: expected });
  });

  it("returns rejected when the server answers 550 to RCPT TO", async () => {
    const server = await startServer({ rcptReply: `550 5.1.1 no such user <${RECIPIENT}>` });
    const sender = makeSender(server.port);

    await expect(sender.send(emailToSend())).resolves.toEqual({ outcome: "rejected" });
  });

  it("throws VF_DEPENDENCY_UNAVAILABLE without the server text or address on a 451", async () => {
    const serverText = `try again later for ${RECIPIENT}`;
    const server = await startServer({ rcptReply: `451 4.3.0 ${serverText}` });
    const sender = makeSender(server.port);

    const error = await captureError(sender.send(emailToSend()));

    expectUnavailableWithoutLeaks(error, serverText);
    expectUnavailableWithoutLeaks(error, "4.3.0");
  });

  it("throws VF_DEPENDENCY_UNAVAILABLE, not a timeout, when the connection is refused", async () => {
    const probe = createServer();
    await new Promise<void>((resolve) => probe.listen(0, "127.0.0.1", resolve));
    const closedPort = (probe.address() as { port: number }).port;
    await new Promise<void>((resolve) =>
      probe.close(() => {
        resolve();
      }),
    );
    const sender = makeSender(closedPort);

    const error = await captureError(sender.send(emailToSend()));

    expectUnavailableWithoutLeaks(error, "ECONNREFUSED");
    expect((error as DomainError).details ?? []).not.toContainEqual(
      expect.objectContaining({ rule: "timeout" }),
    );
  });

  it("throws VF_DEPENDENCY_UNAVAILABLE when the server drops the connection after the greeting", async () => {
    const server = await startServer({ dropAfterGreeting: true });
    const sender = makeSender(server.port);

    const error = await captureError(sender.send(emailToSend()));

    expectUnavailableWithoutLeaks(error, "fake.smtp");
  });

  it("gives up after about 10 seconds with a timeout detail when the server never answers", async () => {
    const server = await startServer({ silent: true });
    const sender = makeSender(server.port);
    expect(SMTP_SEND_TIMEOUT_MS).toBe(10_000);

    const startedAt = Date.now();
    const error = await captureError(sender.send(emailToSend()));
    const elapsed = Date.now() - startedAt;

    expect(elapsed).toBeGreaterThanOrEqual(9_000);
    expect(elapsed).toBeLessThanOrEqual(15_000);
    expectUnavailableWithoutLeaks(error, "fake.smtp");
    expect((error as DomainError).details).toContainEqual(
      expect.objectContaining({ rule: "timeout" }),
    );
  }, 30_000);

  it("never sends in clear when TLS is required and the server offers no STARTTLS", async () => {
    const server = await startServer({ advertiseStartTls: false });
    const sender = makeSender(server.port, { requireTls: true });

    const error = await captureError(sender.send(emailToSend()));

    expectUnavailableWithoutLeaks(error, "fake.smtp");
    expect(server.verbs).not.toContain("MAIL");
    expect(server.verbs).not.toContain("DATA");
    expect(server.data).toBe("");
  });

  it("authenticates when credentials are configured", async () => {
    const server = await startServer({ advertiseAuth: true });
    const sender = makeSender(server.port, { auth: { user: "smtp-user", pass: "smtp-pass" } });

    const result = await sender.send(emailToSend());

    expect(result.outcome).toBe("sent");
    expect(server.verbs).toContain("AUTH");
  });
});
