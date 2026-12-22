import { screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeApiServer } from "../fakes/fake-api-server.ts";
import { renderApp } from "../support/render-app.tsx";

const FORGOT_PATH = "/api/v1/auth/password/forgot";

function forgotBodies(server: FakeApiServer): unknown[] {
  return server.requests.filter((req) => req.path === FORGOT_PATH).map((req) => req.body);
}

describe("P31 Forgot password", () => {
  let server: FakeApiServer;

  beforeEach(() => {
    server = new FakeApiServer({ delayMs: 10 });
    vi.stubGlobal("fetch", server.fetch);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  async function submitEmail(app: ReturnType<typeof renderApp>, email: string): Promise<void> {
    await app.user.type(screen.getByLabelText(/work email/i), email);
    await app.user.click(screen.getByRole("button", { name: /send reset link/i }));
  }

  it("R14: shows the same 'Check your email' text for an account and for an unknown email", async () => {
    server.seedUser({ email: "existing@acmepay.in" });

    const first = renderApp({ initialEntries: ["/forgot-password"] });
    await submitEmail(first, "existing@acmepay.in");
    expect(await screen.findByRole("heading", { name: /check your email/i })).toBeInTheDocument();
    const existingText = screen.getByText(/a reset link is on its way/i).textContent;
    first.unmount();

    const second = renderApp({ initialEntries: ["/forgot-password"] });
    await submitEmail(second, "nobody@acmepay.in");
    expect(await screen.findByRole("heading", { name: /check your email/i })).toBeInTheDocument();
    const unknownText = screen.getByText(/a reset link is on its way/i).textContent;

    expect(existingText).toBe(
      "If an account exists for existing@acmepay.in, a reset link is on its way. It works once, for 30 minutes.",
    );
    expect(unknownText.replace("nobody@acmepay.in", "existing@acmepay.in")).toBe(existingText);
  });

  it("R15: the email never appears in a request path or in browser storage", async () => {
    const storageSetSpy = vi.spyOn(Storage.prototype, "setItem");
    const app = renderApp({ initialEntries: ["/forgot-password"] });
    await submitEmail(app, "arjun@acmepay.in");
    await screen.findByRole("heading", { name: /check your email/i });

    for (const req of server.requests) {
      expect(req.path).not.toContain("arjun");
    }
    expect(storageSetSpy).not.toHaveBeenCalled();
  });

  it("R16: a double click on Send reset link sends one request", async () => {
    const app = renderApp({ initialEntries: ["/forgot-password"] });
    await app.user.type(screen.getByLabelText(/work email/i), "arjun@acmepay.in");
    await app.user.dblClick(screen.getByRole("button", { name: /send reset link/i }));

    await screen.findByRole("heading", { name: /check your email/i });
    expect(server.requestCount("POST", FORGOT_PATH)).toBe(1);
  });

  it("R17: a malformed email shows the field error and sends nothing", async () => {
    const app = renderApp({ initialEntries: ["/forgot-password"] });
    await submitEmail(app, "arjun@acmepay");

    expect(await screen.findByText("Enter a valid email address.")).toBeInTheDocument();
    expect(screen.getByLabelText(/work email/i)).toHaveAttribute("aria-invalid", "true");
    expect(server.requestCount("POST", FORGOT_PATH)).toBe(0);
  });

  it("R18: 429 shows the minutes from Retry-After, or 'Try again later.' without the header", async () => {
    const app = renderApp({ initialEntries: ["/forgot-password"] });

    server.rateLimitNext(600);
    await submitEmail(app, "arjun@acmepay.in");
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Too many requests");
    expect(alert).toHaveTextContent("Try again in 10 minutes.");

    server.failNextWith(429, "VF_RATE_LIMITED", "req_429");
    await app.user.click(screen.getByRole("button", { name: /send reset link/i }));
    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent("Try again later.");
    });
  });

  it("R19: a network error shows 'Can't reach Vetoflux' and keeps the email", async () => {
    const app = renderApp({ initialEntries: ["/forgot-password"] });
    server.setUnreachable(true);
    await submitEmail(app, "arjun@acmepay.in");

    expect(await screen.findByRole("alert")).toHaveTextContent("Can't reach Vetoflux");
    expect(screen.getByLabelText(/work email/i)).toHaveValue("arjun@acmepay.in");
  });

  it("R20: Send again posts the same email; 'Sent again.' shows; a 429 on it shows the wait", async () => {
    const app = renderApp({ initialEntries: ["/forgot-password"] });
    await submitEmail(app, "arjun@acmepay.in");
    await screen.findByRole("heading", { name: /check your email/i });

    await app.user.click(screen.getByRole("button", { name: /send again/i }));
    expect(await screen.findByText("Sent again.")).toBeInTheDocument();
    expect(forgotBodies(server)).toEqual([
      { email: "arjun@acmepay.in" },
      { email: "arjun@acmepay.in" },
    ]);

    server.rateLimitNext(2400);
    await app.user.click(screen.getByRole("button", { name: /send again/i }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Too many requests");
    expect(alert).toHaveTextContent("Try again in 40 minutes.");
  });

  it("R21: happy path: submit, 'Check your email', then Back to sign in opens /login", async () => {
    server.seedUser({ email: "arjun@acmepay.in" });
    const app = renderApp({ initialEntries: ["/forgot-password"] });
    await submitEmail(app, "arjun@acmepay.in");

    await screen.findByRole("heading", { name: /check your email/i });
    expect(server.inbox.at(-1)?.link).toMatch(/^\/reset-password#token=/);

    await app.user.click(screen.getByRole("link", { name: /back to sign in/i }));
    expect(await screen.findByRole("heading", { name: /welcome back/i })).toBeInTheDocument();
  });
});
