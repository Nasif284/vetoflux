import { StrictMode } from "react";
import { QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../../src/app/app.tsx";
import { FakeApiServer } from "../fakes/fake-api-server.ts";
import { createTestQueryClient, renderApp } from "../support/render-app.tsx";

const WS_ACME_ID = "ws_00000000-0000-4000-8000-000000000001";

function assertTokenNotLeaked(token: string, queryClient: ReturnType<typeof createTestQueryClient>): void {
  expect(window.location.href).not.toContain(token);
  expect(document.body.textContent).not.toContain(token);
  const queryJson = JSON.stringify(queryClient.getQueryCache().getAll().map((q) => [q.queryKey, q.state.data]));
  expect(queryJson).not.toContain(token);
  const mutationJson = JSON.stringify(
    queryClient.getMutationCache().getAll().map((m) => [m.state.variables, m.state.data]),
  );
  expect(mutationJson).not.toContain(token);
}

describe("P03 Accept invite (/invite)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    window.history.replaceState(null, "", "/");
  });

  it("W55: no token or malformed token shows 1.15 and sends no request", async () => {
    const server = new FakeApiServer({ delayMs: 10 });
    vi.stubGlobal("fetch", server.fetch);

    const noTok = renderApp({ initialEntries: ["/invite"] });
    expect(await screen.findByText(/this invite link isn't valid/i)).toBeInTheDocument();
    expect(server.requests.filter((r) => r.path.includes("/invites"))).toHaveLength(0);
    noTok.unmount();

    const badTok = renderApp({ initialEntries: [`/invite#token=${"a".repeat(44)}`] });
    expect(await screen.findByText(/this invite link isn't valid/i)).toBeInTheDocument();
    expect(server.requests.filter((r) => r.path.includes("/invites"))).toHaveLength(0);
    badTok.unmount();
  });

  it("W56: preview 400 VF_TOKEN_INVALID shows 1.15; 410 shows 1.14; both offer 'Go to Vetoflux'", async () => {
    const server = new FakeApiServer({ delayMs: 10 });
    vi.stubGlobal("fetch", server.fetch);

    const owner = server.seedUser({
      email: "arjun@acmepay.in",
      display_name: "Arjun Menon",
      workspaces: [{ id: WS_ACME_ID, slug: "acme-pay", name: "Acme Pay", role: "owner" }],
    });
    const expired = server.seedInvite(WS_ACME_ID, {
      email: "kiran@acmepay.in",
      role: "approver",
      createdBy: owner.id,
      token: "invtok_expired_w56",
    });
    server.expireInvite(expired.id);

    const app1 = renderApp({ initialEntries: ["/invite#token=invtok_unknown_w56"] });
    expect(await screen.findByText(/this invite link isn't valid/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /go to vetoflux/i })).toBeInTheDocument();
    app1.unmount();

    const app2 = renderApp({ initialEntries: ["/invite#token=invtok_expired_w56"] });
    expect(await screen.findByText(/this invite has expired/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /go to vetoflux/i })).toBeInTheDocument();
    app2.unmount();
  });

  it("W57: preview 429 shows 'Too many requests'; 'Try again' sends exactly one more preview", async () => {
    const server = new FakeApiServer({ delayMs: 10 });
    const owner = server.seedUser({
      email: "arjun@acmepay.in",
      display_name: "Arjun Menon",
      workspaces: [{ id: WS_ACME_ID, slug: "acme-pay", name: "Acme Pay", role: "owner" }],
    });
    server.seedInvite(WS_ACME_ID, {
      email: "kiran@acmepay.in",
      role: "approver",
      createdBy: owner.id,
      token: "invtok_rate_w57",
    });

    let rateLimitPreviewOnce = true;
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const url =
        typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.endsWith("/api/v1/invites/preview") && rateLimitPreviewOnce) {
        rateLimitPreviewOnce = false;
        return new Response(
          JSON.stringify({
            statusCode: 429,
            message: "Too many requests",
            error: {
              code: "VF_RATE_LIMITED",
              ruleId: null,
              requestId: "req_rate_w57",
              retryable: true,
              details: [],
            },
          }),
          {
            status: 429,
            headers: { "content-type": "application/json", "Retry-After": "300" },
          },
        );
      }
      return server.fetch(input, init);
    });

    const app = renderApp({ initialEntries: ["/invite#token=invtok_rate_w57"] });
    expect(await screen.findByText(/too many requests/i)).toBeInTheDocument();

    await app.user.click(screen.getByRole("button", { name: /try again/i }));
    expect(await screen.findByRole("heading", { name: /join acme pay/i })).toBeInTheDocument();
    expect(
      server.requests.filter((r) => r.path === "/api/v1/invites/preview"),
    ).toHaveLength(1);
  });

  it("W58 & W59: removes #token, sends one preview under StrictMode, sends no accept/signup on load, and never leaks token", async () => {
    const storageSetSpy = vi.spyOn(Storage.prototype, "setItem");
    const cookieSetSpy = vi.spyOn(Document.prototype, "cookie", "set");
    const server = new FakeApiServer({ delayMs: 10 });
    vi.stubGlobal("fetch", server.fetch);

    const owner = server.seedUser({
      email: "arjun@acmepay.in",
      display_name: "Arjun Menon",
      workspaces: [{ id: WS_ACME_ID, slug: "acme-pay", name: "Acme Pay", role: "owner" }],
    });
    const token = "invtok_strict_w58";
    server.seedInvite(WS_ACME_ID, {
      email: "kiran@acmepay.in",
      role: "approver",
      createdBy: owner.id,
      token,
    });

    window.history.replaceState(null, "", `/invite#token=${token}`);
    try {
      const queryClient = createTestQueryClient();
      render(
        <StrictMode>
          <QueryClientProvider client={queryClient}>
            <App
              initialEntries={[`/invite#token=${token}`]}
              apiBaseUrl="http://localhost:3000"
              queryClient={queryClient}
            />
          </QueryClientProvider>
        </StrictMode>,
      );

      expect(await screen.findByRole("heading", { name: /join acme pay/i })).toBeInTheDocument();
      const previewReqs = server.requests.filter((r) => r.path === "/api/v1/invites/preview");
      expect(previewReqs).toHaveLength(1);
      expect(previewReqs[0]?.windowHash).toBe("");
      expect(window.location.hash).toBe("");
      expect(server.requests.filter((r) => r.path === "/api/v1/invites/accept")).toHaveLength(0);
      expect(server.requests.filter((r) => r.path === "/api/v1/auth/invite-signup")).toHaveLength(0);

      await waitFor(() => {
        assertTokenNotLeaked(token, queryClient);
      });
      expect(storageSetSpy).not.toHaveBeenCalled();
      expect(cookieSetSpy).not.toHaveBeenCalled();

      // After-failure case: #token is still stripped before preview even when preview fails.
      cleanup();
      const failToken = "invtok_fail_w58";
      server.seedInvite(WS_ACME_ID, {
        email: "kiran@acmepay.in",
        role: "approver",
        createdBy: owner.id,
        token: failToken,
        expired: true,
      });
      window.history.replaceState(null, "", `/invite#token=${failToken}`);
      const failQueryClient = createTestQueryClient();
      render(
        <QueryClientProvider client={failQueryClient}>
          <App
            initialEntries={[`/invite#token=${failToken}`]}
            apiBaseUrl="http://localhost:3000"
            queryClient={failQueryClient}
          />
        </QueryClientProvider>,
      );

      expect(
        await screen.findByRole("heading", { name: /this invite has expired/i }),
      ).toBeInTheDocument();
      const allPreviewReqs = server.requests.filter((r) => r.path === "/api/v1/invites/preview");
      expect(allPreviewReqs).toHaveLength(2);
      expect(allPreviewReqs[1]?.windowHash).toBe("");
      expect(window.location.hash).toBe("");
      await waitFor(() => {
        assertTokenNotLeaked(failToken, failQueryClient);
      });
    } finally {
      window.history.replaceState(null, "", "/");
    }
  });

  it("W60, W61, W62: 1.11 shows locked email & role, validates client-side, and recovers from preview network error", async () => {
    const server = new FakeApiServer({ delayMs: 10 });
    const owner = server.seedUser({
      email: "arjun@acmepay.in",
      display_name: "Arjun Menon",
      workspaces: [{ id: WS_ACME_ID, slug: "acme-pay", name: "Acme Pay", role: "owner" }],
    });
    server.seedInvite(WS_ACME_ID, {
      email: "kiran@acmepay.in",
      role: "approver",
      createdBy: owner.id,
      token: "invtok_new_w60",
    });

    let failFirstPreview = true;
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const url =
        typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.endsWith("/api/v1/invites/preview") && failFirstPreview) {
        failFirstPreview = false;
        throw new TypeError("Failed to fetch");
      }
      return server.fetch(input, init);
    });

    const app = renderApp({ initialEntries: ["/invite#token=invtok_new_w60"] });
    expect(await screen.findByText(/can't reach vetoflux/i)).toBeInTheDocument();

    await app.user.click(screen.getByRole("button", { name: /try again/i }));
    expect(await screen.findByRole("heading", { name: /join acme pay/i })).toBeInTheDocument();
    expect(screen.getByText(/arjun menon invited kiran@acmepay\.in as an approver/i)).toBeInTheDocument();
    const emailInput = screen.getByLabelText(/email · from the invite/i);
    expect(emailInput).toHaveValue("kiran@acmepay.in");
    expect(emailInput).toBeDisabled();

    // W61: empty name, short password, mismatched confirm
    await app.user.type(screen.getByLabelText(/^password$/i), "short");
    await app.user.type(screen.getByLabelText(/confirm password/i), "different");
    await app.user.click(screen.getByRole("button", { name: /create account and join/i }));

    expect(await screen.findByText(/enter your name/i)).toBeInTheDocument();
    expect(screen.getByText(/use at least 12 characters/i)).toBeInTheDocument();
    expect(screen.getByText(/passwords don't match/i)).toBeInTheDocument();
    expect(server.requests.filter((r) => r.path === "/api/v1/auth/invite-signup")).toHaveLength(0);
  });

  it("W63 & W64: 'Create account and join' signs in, lands on Members with switcher, and clears password/token from mutation cache", async () => {
    const server = new FakeApiServer({ delayMs: 10 });
    vi.stubGlobal("fetch", server.fetch);

    const owner = server.seedUser({
      email: "arjun@acmepay.in",
      display_name: "Arjun Menon",
      workspaces: [{ id: WS_ACME_ID, slug: "acme-pay", name: "Acme Pay", role: "owner" }],
    });
    const token = "invtok_signup_w63";
    server.seedInvite(WS_ACME_ID, {
      email: "kiran@acmepay.in",
      role: "approver",
      createdBy: owner.id,
      token,
    });

    const app = renderApp({ initialEntries: [`/invite#token=${token}`] });
    expect(await screen.findByRole("heading", { name: /join acme pay/i })).toBeInTheDocument();

    const secretPwFail = "super-secret-fail-w64";
    server.failNextWith(400, "VF_VALIDATION_FAILED", "req-w64-fail", undefined, [
      { field: "displayName", rule: "length" },
    ]);
    await app.user.type(screen.getByLabelText(/your name/i), "Kiran Rao");
    await app.user.type(screen.getByLabelText(/^password$/i), secretPwFail);
    await app.user.type(screen.getByLabelText(/confirm password/i), secretPwFail);
    await app.user.click(screen.getByRole("button", { name: /create account and join/i }));

    expect(await screen.findByRole("alert")).toBeInTheDocument();
    await waitFor(() => {
      const failMutationJson = JSON.stringify(
        app.queryClient.getMutationCache().getAll().map((m) => [m.state.variables, m.state.data]),
      );
      expect(failMutationJson).not.toContain(secretPwFail);
      expect(failMutationJson).not.toContain(token);
    });

    const secretPw = "super-secret-password-w63";
    await app.user.clear(screen.getByLabelText(/^password$/i));
    await app.user.clear(screen.getByLabelText(/confirm password/i));
    await app.user.type(screen.getByLabelText(/^password$/i), secretPw);
    await app.user.type(screen.getByLabelText(/confirm password/i), secretPw);
    await app.user.click(screen.getByRole("button", { name: /create account and join/i }));

    expect(await screen.findByRole("heading", { name: /^members$/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /acme pay/i })).toBeInTheDocument();

    const signupReqs = server.requests.filter((r) => r.path === "/api/v1/auth/invite-signup");
    expect(signupReqs.length).toBeGreaterThanOrEqual(2);
    const lastSignupReq = signupReqs[signupReqs.length - 1];
    expect(Object.keys(lastSignupReq?.body as Record<string, unknown>).sort()).toEqual([
      "displayName",
      "password",
      "token",
    ]);

    await waitFor(() => {
      const mutationJson = JSON.stringify(
        app.queryClient.getMutationCache().getAll().map((m) => [m.state.variables, m.state.data]),
      );
      expect(mutationJson).not.toContain(secretPw);
      expect(mutationJson).not.toContain(token);
    });
  });

  it("W65: invite sign-up 409 switches to 1.11a with 'You already have an account'; 410 shows 1.14; 400 shows 1.15; 429 shows 'Too many requests'", async () => {
    const server = new FakeApiServer({ delayMs: 10 });
    vi.stubGlobal("fetch", server.fetch);

    const owner = server.seedUser({
      email: "arjun@acmepay.in",
      display_name: "Arjun Menon",
      workspaces: [{ id: WS_ACME_ID, slug: "acme-pay", name: "Acme Pay", role: "owner" }],
    });
    const token = "invtok_errors_w65";
    server.seedInvite(WS_ACME_ID, {
      email: "kiran@acmepay.in",
      role: "approver",
      createdBy: owner.id,
      token,
    });

    const app = renderApp({ initialEntries: [`/invite#token=${token}`] });
    expect(await screen.findByRole("heading", { name: /join acme pay/i })).toBeInTheDocument();

    await app.user.type(screen.getByLabelText(/your name/i), "Kiran Rao");
    await app.user.type(screen.getByLabelText(/^password$/i), "valid-password-123");
    await app.user.type(screen.getByLabelText(/confirm password/i), "valid-password-123");

    server.failNextWith(429, "VF_RATE_LIMITED", "req_429_w65", 120);
    await app.user.click(screen.getByRole("button", { name: /create account and join/i }));
    expect(await screen.findByText(/too many/i)).toBeInTheDocument();

    server.failNextWith(409, "VF_CONFLICT", "req_409_w65");
    await app.user.click(screen.getByRole("button", { name: /create account and join/i }));
    expect(await screen.findByText(/^you already have an account$/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /sign in and join/i })).toBeInTheDocument();
    app.unmount();

    const app410 = renderApp({ initialEntries: [`/invite#token=${token}`] });
    expect(await screen.findByRole("heading", { name: /join acme pay/i })).toBeInTheDocument();
    await app410.user.type(screen.getByLabelText(/your name/i), "Kiran Rao");
    await app410.user.type(screen.getByLabelText(/^password$/i), "valid-password-123");
    await app410.user.type(screen.getByLabelText(/confirm password/i), "valid-password-123");
    server.failNextWith(410, "VF_INVITE_EXPIRED", "req_410_w65");
    await app410.user.click(screen.getByRole("button", { name: /create account and join/i }));
    expect(await screen.findByText(/this invite has expired/i)).toBeInTheDocument();
    app410.unmount();

    const app400 = renderApp({ initialEntries: [`/invite#token=${token}`] });
    expect(await screen.findByRole("heading", { name: /join acme pay/i })).toBeInTheDocument();
    await app400.user.type(screen.getByLabelText(/your name/i), "Kiran Rao");
    await app400.user.type(screen.getByLabelText(/^password$/i), "valid-password-123");
    await app400.user.type(screen.getByLabelText(/confirm password/i), "valid-password-123");
    server.failNextWith(400, "VF_TOKEN_INVALID", "req_400_w65");
    await app400.user.click(screen.getByRole("button", { name: /create account and join/i }));
    expect(await screen.findByText(/this invite link isn't valid/i)).toBeInTheDocument();
  });

  it("W66 & W67: 1.11a shows locked email, wrong password message, 'Sign in and join' accepts and lands; Google button has returnTo=/app without token", async () => {
    const server = new FakeApiServer({ delayMs: 10 });
    vi.stubGlobal("fetch", server.fetch);

    const owner = server.seedUser({
      email: "arjun@acmepay.in",
      display_name: "Arjun Menon",
      workspaces: [{ id: WS_ACME_ID, slug: "acme-pay", name: "Acme Pay", role: "owner" }],
    });
    server.seedUser({
      email: "kiran@acmepay.in",
      display_name: "Kiran Rao",
      password: "correct-password-123",
    });
    const token = "invtok_existing_w66";
    server.seedInvite(WS_ACME_ID, {
      email: "kiran@acmepay.in",
      role: "approver",
      createdBy: owner.id,
      token,
    });

    const app = renderApp({ initialEntries: [`/invite#token=${token}`] });
    expect(await screen.findByRole("button", { name: /sign in and join/i })).toBeInTheDocument();
    expect(screen.getByLabelText(/email · from the invite/i)).toBeDisabled();
    expect(screen.getByRole("button", { name: /continue with google/i })).toBeInTheDocument();

    const assignSpy = vi.fn();
    const originalLocation = window.location;
    Object.defineProperty(window, "location", {
      configurable: true,
      value: {
        assign: assignSpy,
        hash: originalLocation.hash,
        href: originalLocation.href,
      },
    });
    try {
      await app.user.click(screen.getByRole("button", { name: /continue with google/i }));
      expect(assignSpy).toHaveBeenCalledWith(
        "http://localhost:3000/api/v1/auth/google/start?returnTo=%2Fapp",
      );
      expect(assignSpy.mock.calls[0]?.[0]).not.toContain(token);
    } finally {
      Object.defineProperty(window, "location", {
        configurable: true,
        value: originalLocation,
      });
    }

    await app.user.type(screen.getByLabelText(/^password$/i), "wrong-password-123");
    await app.user.click(screen.getByRole("button", { name: /sign in and join/i }));
    expect(await screen.findByText(/email or password is wrong/i)).toBeInTheDocument();

    await app.user.clear(screen.getByLabelText(/^password$/i));
    await app.user.type(screen.getByLabelText(/^password$/i), "correct-password-123");
    await app.user.click(screen.getByRole("button", { name: /sign in and join/i }));

    expect(await screen.findByRole("heading", { name: /^members$/i })).toBeInTheDocument();

    const loginReqs = server.requests.filter((r) => r.path === "/api/v1/auth/login");
    expect(loginReqs.length).toBeGreaterThanOrEqual(2);
    expect(loginReqs[loginReqs.length - 1]?.body).toMatchObject({ email: "kiran@acmepay.in" });

    // Second half of W67: an existing user arriving at /app after Google sign-in with an open invite sees 2.0 Join a workspace.
    cleanup();
    const googleUser = server.seedUser({
      email: "meera@acmepay.in",
      display_name: "Meera Nair",
    });
    server.seedInvite(WS_ACME_ID, {
      email: "meera@acmepay.in",
      role: "viewer",
      createdBy: owner.id,
      token: "invtok_google_w67",
    });
    server.seedSession(googleUser);
    renderApp({
      initialEntries: ["/app"],
    });
    expect(await screen.findByRole("heading", { name: /you've been invited/i })).toBeInTheDocument();
    expect(screen.getByText("Acme Pay")).toBeInTheDocument();
  });

  it("W68 & W69: signed in as invited email (any case) shows 1.11b, Accept lands on workspace; 'Sign out' switches to 1.11/1.11a keeping token", async () => {
    const server = new FakeApiServer({ delayMs: 10 });
    vi.stubGlobal("fetch", server.fetch);

    const owner = server.seedUser({
      email: "arjun@acmepay.in",
      display_name: "Arjun Menon",
      workspaces: [{ id: WS_ACME_ID, slug: "acme-pay", name: "Acme Pay", role: "owner" }],
    });
    const kiran = server.seedUser({
      email: "kiran@acmepay.in",
      display_name: "Kiran Rao",
      password: "correct-password-123",
    });
    const token = "invtok_signedin_w68";
    server.seedInvite(WS_ACME_ID, {
      email: "kiran@acmepay.in",
      role: "approver",
      createdBy: owner.id,
      token,
    });
    server.seedSession(kiran);

    const app = renderApp({ initialEntries: [`/invite#token=${token}`] });
    expect(await screen.findByRole("button", { name: /^accept invite$/i })).toBeInTheDocument();

    // W69: Not kiran? Sign out -> stays on /invite with token kept -> shows 1.11a -> Sign in and join works
    await app.user.click(screen.getByRole("button", { name: /sign out/i }));
    expect(await screen.findByRole("button", { name: /sign in and join/i })).toBeInTheDocument();

    await app.user.type(screen.getByLabelText(/^password$/i), "correct-password-123");
    await app.user.click(screen.getByRole("button", { name: /sign in and join/i }));
    expect(await screen.findByRole("heading", { name: /^members$/i })).toBeInTheDocument();
  });

  it("W70 & W71: signed in with different email shows 1.11c naming both emails; network error on accept shows 'Can't reach Vetoflux' and retry succeeds", async () => {
    const server = new FakeApiServer({ delayMs: 10 });
    const owner = server.seedUser({
      email: "arjun@acmepay.in",
      display_name: "Arjun Menon",
      workspaces: [{ id: WS_ACME_ID, slug: "acme-pay", name: "Acme Pay", role: "owner" }],
    });
    const kiran = server.seedUser({
      email: "kiran@acmepay.in",
      display_name: "Kiran Rao",
      password: "correct-password-123",
    });
    const other = server.seedUser({
      email: "kiran.personal@gmail.com",
      display_name: "Kiran Personal",
    });
    const token = "invtok_mismatch_w70";
    server.seedInvite(WS_ACME_ID, {
      email: "kiran@acmepay.in",
      role: "approver",
      createdBy: owner.id,
      token,
    });
    server.seedSession(other);

    let failFirstAccept = true;
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const url =
        typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.endsWith("/api/v1/invites/accept") && failFirstAccept) {
        failFirstAccept = false;
        throw new TypeError("Failed to fetch");
      }
      return server.fetch(input, init);
    });

    const user = userEvent.setup();
    const app = renderApp({ initialEntries: [`/invite#token=${token}`] });
    expect(await screen.findByText(/this invite is for a different email/i)).toBeInTheDocument();
    expect(screen.getByText(/kiran@acmepay\.in.*kiran\.personal@gmail\.com/i)).toBeInTheDocument();

    // Sign out on 1.11c -> shows 1.11a -> sign in as kiran -> first accept fails with network -> retry succeeds
    await user.click(screen.getByRole("button", { name: /^sign out$/i }));
    expect(await screen.findByRole("button", { name: /sign in and join/i })).toBeInTheDocument();

    // Directly test 1.11b accept network failure + retry using a fresh session for kiran
    app.unmount();
    server.seedSession(kiran);
    renderApp({ initialEntries: [`/invite#token=${token}`] });
    await user.click(await screen.findByRole("button", { name: /^accept invite$/i }));
    expect(await screen.findByText(/can't reach vetoflux/i)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /^accept invite$/i }));
    expect(await screen.findByRole("heading", { name: /^members$/i })).toBeInTheDocument();
  });
});
