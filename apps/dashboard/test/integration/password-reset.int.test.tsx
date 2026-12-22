import { screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeApiServer } from "../fakes/fake-api-server.ts";
import { renderApp } from "../support/render-app.tsx";

const FORGOT_PATH = "/api/v1/auth/password/forgot";
const RESET_PATH = "/api/v1/auth/password/reset";
const GOOD_PASSWORD = "correct-horse-battery-2";

function forgotBodies(server: FakeApiServer): unknown[] {
  return server.requests.filter((req) => req.path === FORGOT_PATH).map((req) => req.body);
}

function resetBodies(server: FakeApiServer): unknown[] {
  return server.requests.filter((req) => req.path === RESET_PATH).map((req) => req.body);
}

// Asks the fake for a reset link the way the email would carry it, and returns its token.
async function issueResetToken(server: FakeApiServer, email = "arjun@acmepay.in"): Promise<string> {
  await server.fetch(`http://localhost:3000${FORGOT_PATH}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email }),
  });
  const link = server.inbox.at(-1)?.link ?? "";
  const token = new URLSearchParams(link.split("#")[1] ?? "").get("token");
  if (token === null) {
    throw new Error("the fake sent no reset link");
  }
  return token;
}

function openResetLink(hash: string): ReturnType<typeof renderApp> {
  window.history.replaceState(null, "", `/reset-password${hash}`);
  return renderApp({ initialEntries: [`/reset-password${hash}`] });
}

async function fillNewPassword(
  app: ReturnType<typeof renderApp>,
  password = GOOD_PASSWORD,
  confirm = password,
): Promise<void> {
  await app.user.type(screen.getByLabelText("New password", { exact: true }), password);
  await app.user.type(screen.getByLabelText("Confirm new password"), confirm);
}

function pressSetPassword(app: ReturnType<typeof renderApp>): Promise<void> {
  return app.user.click(screen.getByRole("button", { name: /set new password/i }));
}

describe("P32 Reset password", () => {
  let server: FakeApiServer;

  beforeEach(() => {
    server = new FakeApiServer({ delayMs: 10 });
    vi.stubGlobal("fetch", server.fetch);
    server.seedUser({ email: "arjun@acmepay.in" });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    window.history.replaceState(null, "", "/");
  });

  it("R1: removes #token= from the address bar before the form renders", async () => {
    const token = await issueResetToken(server);
    window.history.replaceState(null, "", `/reset-password#token=${token}`);
    const replaceSpy = vi.spyOn(window.history, "replaceState");

    renderApp({ initialEntries: [`/reset-password#token=${token}`] });

    expect(
      await screen.findByRole("heading", { name: /choose a new password/i }),
    ).toBeInTheDocument();
    expect(window.location.hash).toBe("");
    expect(window.location.href).not.toContain(token);
    expect(replaceSpy).toHaveBeenCalledTimes(1);
  });

  it("R2: no token in the URL shows the dead-link page and sends nothing", async () => {
    openResetLink("");

    expect(
      await screen.findByRole("heading", { name: "This link has expired or was already used" }),
    ).toBeInTheDocument();
    expect(server.requestCount("POST", RESET_PATH)).toBe(0);
  });

  it("R3: a malformed token (45 characters, or a '+') shows the dead-link page and sends nothing", async () => {
    const first = openResetLink(`#token=${"a".repeat(45)}`);
    expect(
      await screen.findByRole("heading", { name: "This link has expired or was already used" }),
    ).toBeInTheDocument();
    first.unmount();

    openResetLink("#token=abc%2Bdef");
    expect(
      await screen.findByRole("heading", { name: "This link has expired or was already used" }),
    ).toBeInTheDocument();
    expect(server.requestCount("POST", RESET_PATH)).toBe(0);
  });

  it("R4: 400 VF_TOKEN_INVALID shows the dead-link page; 'Send a new link' opens /forgot-password", async () => {
    const app = openResetLink("#token=rs_never_issued");
    await screen.findByRole("heading", { name: /choose a new password/i });
    await fillNewPassword(app);
    await pressSetPassword(app);

    expect(
      await screen.findByRole("heading", { name: "This link has expired or was already used" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "Reset links work once, for 30 minutes. Ask for a new one and use it straight away.",
      ),
    ).toBeInTheDocument();
    await app.user.click(screen.getByRole("button", { name: /send a new link/i }));
    expect(
      await screen.findByRole("heading", { name: /reset your password/i }),
    ).toBeInTheDocument();
  });

  it("R5: an 11-character password shows the field error and sends nothing", async () => {
    const token = await issueResetToken(server);
    const app = openResetLink(`#token=${token}`);
    await screen.findByRole("heading", { name: /choose a new password/i });
    await fillNewPassword(app, "short-11chr");
    await pressSetPassword(app);

    expect(await screen.findByText("Use at least 12 characters.")).toBeInTheDocument();
    expect(screen.getByLabelText("New password", { exact: true })).toHaveAttribute(
      "aria-invalid",
      "true",
    );
    expect(server.requestCount("POST", RESET_PATH)).toBe(0);
  });

  it("R6: 400 VF_VALIDATION_FAILED on password shows the app's copy, not the server message", async () => {
    const token = await issueResetToken(server);
    const app = openResetLink(`#token=${token}`);
    await screen.findByRole("heading", { name: /choose a new password/i });
    server.failNextWith(400, "VF_VALIDATION_FAILED", "req_400", undefined, [
      { field: "password", rule: "length" },
    ]);
    await fillNewPassword(app);
    await pressSetPassword(app);

    expect(await screen.findByText("Use 12 to 128 characters.")).toBeInTheDocument();
    expect(screen.queryByText("VF_VALIDATION_FAILED")).not.toBeInTheDocument();
  });

  it('R7: a different confirmation shows "Passwords don\'t match." and sends nothing', async () => {
    const token = await issueResetToken(server);
    const app = openResetLink(`#token=${token}`);
    await screen.findByRole("heading", { name: /choose a new password/i });
    await fillNewPassword(app, GOOD_PASSWORD, `${GOOD_PASSWORD}x`);
    await pressSetPassword(app);

    expect(await screen.findByText("Passwords don't match.")).toBeInTheDocument();
    expect(server.requestCount("POST", RESET_PATH)).toBe(0);
  });

  it("R8: 429 shows the minutes; pressing again sends the same token", async () => {
    const token = await issueResetToken(server);
    const app = openResetLink(`#token=${token}`);
    await screen.findByRole("heading", { name: /choose a new password/i });
    server.rateLimitNext(2400);
    await fillNewPassword(app);
    await pressSetPassword(app);

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Too many requests");
    expect(alert).toHaveTextContent("Try again in 40 minutes.");

    await pressSetPassword(app);
    expect(await screen.findByRole("heading", { name: /password updated/i })).toBeInTheDocument();
    expect(resetBodies(server)).toEqual([
      { token, password: GOOD_PASSWORD },
      { token, password: GOOD_PASSWORD },
    ]);
  });

  it("R9: a signed-in tab is signed out after the reset and its query cache is empty", async () => {
    const user = server.seedUser({ email: "kiran@acmepay.in" });
    server.seedSession(user);
    const token = await issueResetToken(server, "kiran@acmepay.in");
    const app = openResetLink(`#token=${token}`);
    await screen.findByRole("heading", { name: /choose a new password/i });
    await fillNewPassword(app);
    await pressSetPassword(app);

    expect(await screen.findByRole("heading", { name: /password updated/i })).toBeInTheDocument();
    expect(app.queryClient.getQueryCache().getAll()).toHaveLength(0);

    // A signed-in person is sent away from /login; a signed-out one sees the form.
    await app.user.click(screen.getByRole("button", { name: /back to sign in/i }));
    expect(await screen.findByRole("heading", { name: /welcome back/i })).toBeInTheDocument();
  });

  it("R10: a signed-in tab opening the link stays on the page", async () => {
    const user = server.seedUser({ email: "kiran@acmepay.in" });
    server.seedSession(user);
    const token = await issueResetToken(server, "kiran@acmepay.in");
    openResetLink(`#token=${token}`);

    expect(
      await screen.findByRole("heading", { name: /choose a new password/i }),
    ).toBeInTheDocument();
    // Give a redirect the time it would need, then check we are still here.
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(screen.getByRole("heading", { name: /choose a new password/i })).toBeInTheDocument();
  });

  it("R11: the token is sent once, never again after success, and nothing is written to storage", async () => {
    const storageSetSpy = vi.spyOn(Storage.prototype, "setItem");
    const token = await issueResetToken(server);
    const app = openResetLink(`#token=${token}`);
    await screen.findByRole("heading", { name: /choose a new password/i });
    await fillNewPassword(app);
    await pressSetPassword(app);
    await screen.findByRole("heading", { name: /password updated/i });

    const carrying = server.requests.filter((req) => JSON.stringify(req).includes(token));
    expect(carrying).toHaveLength(1);
    expect(carrying[0]?.path).toBe(RESET_PATH);
    expect(storageSetSpy).not.toHaveBeenCalled();
    expect(document.body.textContent).not.toContain(token);
    const mutationJson = JSON.stringify(
      app.queryClient
        .getMutationCache()
        .getAll()
        .map((m) => [m.state.variables, m.state.data]),
    );
    expect(mutationJson).not.toContain(token);
  });

  it("R12: 503 shows the generic error with its request ID; a network error shows 'Can't reach Vetoflux'; the form stays", async () => {
    const token = await issueResetToken(server);
    const app = openResetLink(`#token=${token}`);
    await screen.findByRole("heading", { name: /choose a new password/i });
    server.failNextWith(503, "VF_DEPENDENCY_UNAVAILABLE", "req_503");
    await fillNewPassword(app);
    await pressSetPassword(app);

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Something went wrong. Try again.");
    expect(alert).toHaveTextContent("req_503");

    server.setUnreachable(true);
    await pressSetPassword(app);
    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent("Can't reach Vetoflux");
    });
    expect(screen.getByLabelText("New password", { exact: true })).toHaveValue(GOOD_PASSWORD);
  });

  it("R13: happy path: new password, 'Password updated', then Back to sign in opens /login", async () => {
    const token = await issueResetToken(server);
    const app = openResetLink(`#token=${token}`);
    await screen.findByRole("heading", { name: /choose a new password/i });
    await fillNewPassword(app);
    await pressSetPassword(app);

    expect(await screen.findByRole("heading", { name: /password updated/i })).toBeInTheDocument();
    expect(
      screen.getByText("You’ve been signed out on other devices. Sign in with your new password."),
    ).toBeInTheDocument();
    await app.user.click(screen.getByRole("button", { name: /back to sign in/i }));
    expect(await screen.findByRole("heading", { name: /welcome back/i })).toBeInTheDocument();
  });
});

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

describe("Links to Forgot password", () => {
  let server: FakeApiServer;

  beforeEach(() => {
    server = new FakeApiServer({ delayMs: 10 });
    vi.stubGlobal("fetch", server.fetch);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    window.history.replaceState(null, "", "/");
  });

  it("R22: P01 shows 'Forgot your password? Reset it' and it opens /forgot-password", async () => {
    const app = renderApp({ initialEntries: ["/login"] });
    await screen.findByRole("heading", { name: /welcome back/i });

    expect(screen.getByText("Forgot your password?")).toBeInTheDocument();
    await app.user.click(screen.getByRole("link", { name: "Reset it" }));
    expect(
      await screen.findByRole("heading", { name: /reset your password/i }),
    ).toBeInTheDocument();
  });

  it("R23: 1.11a shows 'Forgot your password? Reset it'; it opens /forgot-password and carries no invite token", async () => {
    const owner = server.seedUser({
      email: "arjun@acmepay.in",
      workspaces: [
        {
          id: "ws_00000000-0000-4000-8000-000000000001",
          slug: "acme-pay",
          name: "Acme Pay",
          role: "owner",
        },
      ],
    });
    server.seedUser({ email: "kiran@acmepay.in" });
    const token = "invtok_forgot_r23";
    server.seedInvite("ws_00000000-0000-4000-8000-000000000001", {
      email: "kiran@acmepay.in",
      role: "approver",
      createdBy: owner.id,
      token,
    });
    window.history.replaceState(null, "", `/invite#token=${token}`);
    const app = renderApp({ initialEntries: [`/invite#token=${token}`] });
    await screen.findByRole("button", { name: /sign in and join/i });

    expect(screen.getByText("Forgot your password?")).toBeInTheDocument();
    const link = screen.getByRole("link", { name: "Reset it" });
    expect(link).toHaveAttribute("href", "/forgot-password");
    await app.user.click(link);
    expect(
      await screen.findByRole("heading", { name: /reset your password/i }),
    ).toBeInTheDocument();
    expect(window.location.href).not.toContain(token);
  });
});
