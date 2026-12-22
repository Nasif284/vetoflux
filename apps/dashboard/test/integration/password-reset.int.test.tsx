import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import type { QueryClient } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../../src/app/app.tsx";
import { FakeApiServer } from "../fakes/fake-api-server.ts";
import { createTestQueryClient, renderApp } from "../support/render-app.tsx";

const FORGOT_PATH = "/api/v1/auth/password/forgot";
const RESET_PATH = "/api/v1/auth/password/reset";
const GOOD_PASSWORD = "correct-horse-battery-2";
const WS_ACME_ID = "ws_00000000-0000-4000-8000-000000000001";

// renderApp uses a MemoryRouter, which never touches the address bar. These helpers use the
// real BrowserRouter, so a test can check window.location and move between pages in one tab.
function renderInBrowser(path: string): { user: UserEvent; queryClient: QueryClient } {
  window.history.replaceState(null, "", path);
  const queryClient = createTestQueryClient();
  render(<App apiBaseUrl="http://localhost:3000" queryClient={queryClient} />);
  return { user: userEvent.setup(), queryClient };
}

function navigateInBrowser(path: string): void {
  act(() => {
    window.history.pushState(null, "", path);
    window.dispatchEvent(new PopStateEvent("popstate"));
  });
}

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
  app: { user: UserEvent },
  password = GOOD_PASSWORD,
  confirm = password,
): Promise<void> {
  await app.user.type(screen.getByLabelText("New password", { exact: true }), password);
  await app.user.type(screen.getByLabelText("Confirm new password"), confirm);
}

function pressSetPassword(app: { user: UserEvent }): Promise<void> {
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

  it("R3: a malformed token (42 or 44 characters, or a '+') shows the dead-link page and sends nothing", async () => {
    const short = openResetLink(`#token=${"a".repeat(42)}`);
    expect(
      await screen.findByRole("heading", { name: "This link has expired or was already used" }),
    ).toBeInTheDocument();
    short.unmount();

    const first = openResetLink(`#token=${"a".repeat(44)}`);
    expect(
      await screen.findByRole("heading", { name: "This link has expired or was already used" }),
    ).toBeInTheDocument();
    first.unmount();

    openResetLink(`#token=${"a".repeat(40)}%2Bab`);
    expect(
      await screen.findByRole("heading", { name: "This link has expired or was already used" }),
    ).toBeInTheDocument();
    expect(server.requestCount("POST", RESET_PATH)).toBe(0);
  });

  it("R4: 400 VF_TOKEN_INVALID shows the dead-link page; 'Send a new link' opens /forgot-password", async () => {
    const app = openResetLink(`#token=${"n".repeat(43)}`);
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
    await app.user.click(screen.getByRole("link", { name: /send a new link/i }));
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

  it("R9: a signed-in tab is signed out after the reset: its cached data is dropped and nothing calls the API as that user", async () => {
    const user = server.seedUser({
      email: "kiran@acmepay.in",
      workspaces: [{ id: WS_ACME_ID, slug: "acme-pay", name: "Acme Pay", role: "owner" }],
    });
    server.seedSession(user);
    const token = await issueResetToken(server, "kiran@acmepay.in");

    // Sign the tab in for real: /app boots the session and loads /me.
    const app = renderInBrowser("/app");
    await waitFor(() => {
      expect(server.requestCount("GET", "/api/v1/me")).toBeGreaterThan(0);
    });
    app.queryClient.setQueryData(["probe"], { cached: true });

    navigateInBrowser(`/reset-password#token=${token}`);
    await screen.findByRole("heading", { name: /choose a new password/i });
    await fillNewPassword(app);
    await pressSetPassword(app);
    expect(await screen.findByRole("heading", { name: /password updated/i })).toBeInTheDocument();
    const requestsAtReset = server.requests.length;

    expect(app.queryClient.getQueryData(["probe"])).toBeUndefined();

    // Signed out, /login shows its form without trying to refresh or load /me.
    await app.user.click(screen.getByRole("link", { name: /back to sign in/i }));
    expect(await screen.findByRole("heading", { name: /welcome back/i })).toBeInTheDocument();
    const later = server.requests.slice(requestsAtReset).map((req) => req.path);
    expect(later).not.toContain("/api/v1/auth/refresh");
    expect(later).not.toContain("/api/v1/me");
  });

  it("R10: a tab with a session cookie opening the link stays on the page and does not refresh", async () => {
    const user = server.seedUser({ email: "kiran@acmepay.in" });
    server.seedSession(user);
    const token = await issueResetToken(server, "kiran@acmepay.in");
    openResetLink(`#token=${token}`);

    expect(
      await screen.findByRole("heading", { name: /choose a new password/i }),
    ).toBeInTheDocument();
    // A guard would refresh the session and redirect to /app; give it the time it would need.
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(screen.getByRole("heading", { name: /choose a new password/i })).toBeInTheDocument();
    expect(server.requestCount("POST", "/api/v1/auth/refresh")).toBe(0);
  });

  it("R11: the token is sent once, never again (also after leaving the page), never in mutation variables, and nothing is written to storage", async () => {
    const storageSetSpy = vi.spyOn(Storage.prototype, "setItem");
    const token = await issueResetToken(server);
    const app = openResetLink(`#token=${token}`);
    // Record every mutation's variables while they exist; they are removed after settling.
    const seenVariables: unknown[] = [];
    const unsubscribe = app.queryClient.getMutationCache().subscribe((event) => {
      seenVariables.push(event.mutation?.state.variables);
    });
    await screen.findByRole("heading", { name: /choose a new password/i });
    await fillNewPassword(app);
    await pressSetPassword(app);
    await screen.findByRole("heading", { name: /password updated/i });
    await app.user.click(screen.getByRole("link", { name: /back to sign in/i }));
    await screen.findByRole("heading", { name: /welcome back/i });
    unsubscribe();

    const carrying = server.requests.filter((req) => JSON.stringify(req).includes(token));
    expect(carrying).toHaveLength(1);
    expect(carrying[0]?.path).toBe(RESET_PATH);
    expect(seenVariables.length).toBeGreaterThan(0);
    expect(JSON.stringify(seenVariables)).not.toContain(token);
    expect(storageSetSpy).not.toHaveBeenCalled();
    expect(document.body.textContent).not.toContain(token);
  });

  it("R12: 503 shows the generic error with its request ID; a network error shows 'Can't reach Vetoflux'; the form and the token stay", async () => {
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

    server.setUnreachable(false);
    await pressSetPassword(app);
    expect(await screen.findByRole("heading", { name: /password updated/i })).toBeInTheDocument();
    // The 503, the unreachable attempt (the fake records it too) and the success all carry
    // the same token: a failure that is not about the link keeps it.
    expect(resetBodies(server)).toEqual([
      { token, password: GOOD_PASSWORD },
      { token, password: GOOD_PASSWORD },
      { token, password: GOOD_PASSWORD },
    ]);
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
    await app.user.click(screen.getByRole("link", { name: /back to sign in/i }));
    expect(await screen.findByRole("heading", { name: /welcome back/i })).toBeInTheDocument();
  });

  it("R24: a new link opened in a tab already on the reset page is read (the page starts over)", async () => {
    renderInBrowser("/reset-password");
    expect(
      await screen.findByRole("heading", { name: "This link has expired or was already used" }),
    ).toBeInTheDocument();

    const token = await issueResetToken(server);
    navigateInBrowser(`/reset-password#token=${token}`);

    expect(
      await screen.findByRole("heading", { name: /choose a new password/i }),
    ).toBeInTheDocument();
    expect(window.location.hash).toBe("");
  });

  it("R25: two submits in the same task (before React re-renders) send one reset request", async () => {
    const token = await issueResetToken(server);
    const app = openResetLink(`#token=${token}`);
    await screen.findByRole("heading", { name: /choose a new password/i });
    await fillNewPassword(app);

    // fireEvent runs synchronously, so the button is not yet disabled for the second click.
    const button = screen.getByRole("button", { name: /set new password/i });
    fireEvent.click(button);
    fireEvent.click(button);

    expect(await screen.findByRole("heading", { name: /password updated/i })).toBeInTheDocument();
    expect(server.requestCount("POST", RESET_PATH)).toBe(1);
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

  it("R14: shows exactly the same page for an account and for an unknown email, apart from the typed email", async () => {
    server.seedUser({ email: "existing@acmepay.in" });

    const first = renderApp({ initialEntries: ["/forgot-password"] });
    await submitEmail(first, "existing@acmepay.in");
    expect(await screen.findByRole("heading", { name: /check your email/i })).toBeInTheDocument();
    expect(
      screen.getByText(
        "If an account exists for existing@acmepay.in, a reset link is on its way. It works once, for 30 minutes.",
      ),
    ).toBeInTheDocument();
    const existingPage = document.body.textContent;
    first.unmount();

    const second = renderApp({ initialEntries: ["/forgot-password"] });
    await submitEmail(second, "nobody@acmepay.in");
    expect(await screen.findByRole("heading", { name: /check your email/i })).toBeInTheDocument();
    const unknownPage = document.body.textContent;

    expect(unknownPage.replace("nobody@acmepay.in", "existing@acmepay.in")).toBe(existingPage);
  });

  it("R15: the email never appears in the address bar, a request path or browser storage, before or after submit", async () => {
    const storageSetSpy = vi.spyOn(Storage.prototype, "setItem");
    const app = renderInBrowser("/forgot-password");
    await app.user.type(screen.getByLabelText(/work email/i), "arjun@acmepay.in");
    expect(window.location.href).not.toContain("arjun");

    await app.user.click(screen.getByRole("button", { name: /send reset link/i }));
    await screen.findByRole("heading", { name: /check your email/i });
    expect(window.location.href).not.toContain("arjun");

    await app.user.click(screen.getByRole("link", { name: /back to sign in/i }));
    await screen.findByRole("heading", { name: /welcome back/i });
    expect(window.location.href).not.toContain("arjun");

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

  it("R19: 503 shows the generic error with its request ID; a network error shows 'Can't reach Vetoflux'; the email stays", async () => {
    const app = renderApp({ initialEntries: ["/forgot-password"] });
    server.failNextWith(503, "VF_DEPENDENCY_UNAVAILABLE", "req_503");
    await submitEmail(app, "arjun@acmepay.in");

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Something went wrong. Try again.");
    expect(alert).toHaveTextContent("req_503");
    expect(screen.getByLabelText(/work email/i)).toHaveValue("arjun@acmepay.in");

    server.setUnreachable(true);
    await app.user.click(screen.getByRole("button", { name: /send reset link/i }));
    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent("Can't reach Vetoflux");
    });
    expect(screen.getByLabelText(/work email/i)).toHaveValue("arjun@acmepay.in");
  });

  it("R20: Send again posts the same email; 'Sent again.' shows; a network error keeps Send again; a 429 shows the wait without it", async () => {
    const app = renderApp({ initialEntries: ["/forgot-password"] });
    await submitEmail(app, "arjun@acmepay.in");
    await screen.findByRole("heading", { name: /check your email/i });

    await app.user.click(screen.getByRole("button", { name: /send again/i }));
    expect(await screen.findByText("Sent again.")).toBeInTheDocument();
    expect(forgotBodies(server)).toEqual([
      { email: "arjun@acmepay.in" },
      { email: "arjun@acmepay.in" },
    ]);

    server.setUnreachable(true);
    await app.user.click(screen.getByRole("button", { name: /send again/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Can't reach Vetoflux");
    server.setUnreachable(false);

    server.rateLimitNext(2400);
    await app.user.click(screen.getByRole("button", { name: /send again/i }));
    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent("Try again in 40 minutes.");
    });
    expect(screen.getByRole("alert")).toHaveTextContent("Too many requests");
    expect(screen.queryByRole("button", { name: /send again/i })).not.toBeInTheDocument();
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

  it("R26: two submits in the same task (before React re-renders) send one forgot request", async () => {
    const app = renderApp({ initialEntries: ["/forgot-password"] });
    await app.user.type(screen.getByLabelText(/work email/i), "arjun@acmepay.in");

    const button = screen.getByRole("button", { name: /send reset link/i });
    fireEvent.click(button);
    fireEvent.click(button);

    await screen.findByRole("heading", { name: /check your email/i });
    expect(server.requestCount("POST", FORGOT_PATH)).toBe(1);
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
          id: WS_ACME_ID,
          slug: "acme-pay",
          name: "Acme Pay",
          role: "owner",
        },
      ],
    });
    server.seedUser({ email: "kiran@acmepay.in" });
    const token = "invtok_forgot_r23";
    server.seedInvite(WS_ACME_ID, {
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
  });
});
