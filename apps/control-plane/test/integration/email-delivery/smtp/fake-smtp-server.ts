import { createServer, type Server, type Socket } from "node:net";
import type { AddressInfo } from "node:net";

export interface FakeSmtpOptions {
  /** Reply to RCPT TO, for example `550 no such user <bob@example.com>`. Default `250 OK`. */
  rcptReply?: string;
  /** Adds STARTTLS to the EHLO answer. The server never actually does TLS. */
  advertiseStartTls?: boolean;
  /** Adds AUTH PLAIN LOGIN to the EHLO answer and accepts any credentials. */
  advertiseAuth?: boolean;
  /** Accepts the connection but never sends the greeting. */
  silent?: boolean;
  /** Sends the greeting, then closes the connection. */
  dropAfterGreeting?: boolean;
}

/** A minimal SMTP server on 127.0.0.1 that stands in for the email provider. */
export class FakeSmtpServer {
  readonly #server: Server;
  readonly #sockets = new Set<Socket>();
  readonly #options: FakeSmtpOptions;
  readonly commands: string[] = [];
  /** The DATA body of the last message, without the closing dot line. */
  data = "";

  private constructor(server: Server, options: FakeSmtpOptions) {
    this.#server = server;
    this.#options = options;
  }

  static async start(options: FakeSmtpOptions = {}): Promise<FakeSmtpServer> {
    const server = new FakeSmtpServer(createServer(), options);
    server.#server.on("connection", (socket) => {
      server.#handle(socket);
    });
    await new Promise<void>((resolve) => server.#server.listen(0, "127.0.0.1", resolve));
    return server;
  }

  get port(): number {
    return (this.#server.address() as AddressInfo).port;
  }

  /** The command verbs received so far, in order (`MAIL`, `RCPT`, `DATA`, `AUTH`...). */
  get verbs(): string[] {
    return this.commands.map((command) => command.split(" ")[0]?.toUpperCase() ?? "");
  }

  async close(): Promise<void> {
    for (const socket of this.#sockets) socket.destroy();
    await new Promise<void>((resolve) =>
      this.#server.close(() => {
        resolve();
      }),
    );
  }

  #handle(socket: Socket): void {
    this.#sockets.add(socket);
    socket.on("close", () => this.#sockets.delete(socket));
    socket.on("error", () => undefined);
    if (this.#options.silent) return;
    socket.write("220 fake.smtp ESMTP ready\r\n");
    if (this.#options.dropAfterGreeting) {
      socket.end();
      return;
    }

    let buffer = "";
    let inData = false;
    socket.on("data", (chunk) => {
      buffer += chunk.toString("utf8");
      for (;;) {
        if (inData) {
          const end = buffer.indexOf("\r\n.\r\n");
          if (end === -1) return;
          this.data = buffer.slice(0, end);
          buffer = buffer.slice(end + 5);
          inData = false;
          socket.write("250 OK queued\r\n");
          continue;
        }
        const lineEnd = buffer.indexOf("\r\n");
        if (lineEnd === -1) return;
        const line = buffer.slice(0, lineEnd);
        buffer = buffer.slice(lineEnd + 2);
        this.commands.push(line);
        inData = this.#reply(socket, line);
      }
    });
  }

  /** Answers one command line; returns true when the next bytes are the DATA body. */
  #reply(socket: Socket, line: string): boolean {
    const verb = line.split(" ")[0]?.toUpperCase();
    switch (verb) {
      case "EHLO": {
        const lines = ["fake.smtp"];
        if (this.#options.advertiseStartTls) lines.push("STARTTLS");
        if (this.#options.advertiseAuth) lines.push("AUTH PLAIN LOGIN");
        socket.write(
          lines.map((text, i) => `250${i === lines.length - 1 ? " " : "-"}${text}`).join("\r\n") +
            "\r\n",
        );
        return false;
      }
      case "AUTH":
        socket.write("235 2.7.0 Authentication successful\r\n");
        return false;
      case "RCPT":
        socket.write(`${this.#options.rcptReply ?? "250 OK"}\r\n`);
        return false;
      case "DATA":
        socket.write("354 go ahead\r\n");
        return true;
      case "QUIT":
        socket.write("221 bye\r\n");
        socket.end();
        return false;
      case "STARTTLS":
        socket.write("454 TLS not available\r\n");
        return false;
      default:
        socket.write("250 OK\r\n");
        return false;
    }
  }
}
