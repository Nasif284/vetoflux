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

  it("W55: no token, or one that is not 1–43 URL-safe characters, shows 1.15 and sends no request", async () => {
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

  it("W56: a preview answered 400 VF_TOKEN_INVALID shows 1.15; 410 shows 1.14; both offer \"Go to Vetoflux\"", async () => {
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

  it("W57: a preview answered 429 shows \"Too many requests\"; \"Try again\" sends exactly one more preview", async () => {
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

  it("W58: removes #token before the preview request; sends exactly one preview per load (StrictMode on); the token is never in any URL, the document, a query key, the query or mutation cache, localStorage, sessionStorage or document.cookie, after success and after failure", async () => {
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

      await waitFor(() => {
        assertTokenNotLeaked(token, queryClient);
      });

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
        <StrictMode>
          <QueryClientProvider client={failQueryClient}>
            <App
              initialEntries={[`/invite#token=${failToken}`]}
              apiBaseUrl="http://localhost:3000"
              queryClient={failQueryClient}
            />
          </QueryClientProvider>
        </StrictMode>,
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
      expect(storageSetSpy).not.toHaveBeenCalled();
      expect(cookieSetSpy).not.toHaveBeenCalled();
    } finally {
      window.history.replaceState(null, "", "/");
    }
  });

  it("W59: opening the link sends no accept and no invite sign-up; only the buttons do", async () => {
    const server = new FakeApiServer({ delayMs: 10 });
    vi.stubGlobal("fetch", server.fetch);

    const owner = server.seedUser({
      email: "arjun@acmepay.in",
      display_name: "Arjun Menon",
      workspaces: [{ id: WS_ACME_ID, slug: "acme-pay", name: "Acme Pay", role: "owner" }],
    });
    const token = "invtok_strict_w59";
    server.seedInvite(WS_ACME_ID, {
      email: "kiran@acmepay.in",
      role: "approver",
      createdBy: owner.id,
      token,
    });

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
    expect(server.requests.filter((r) => r.path === "/api/v1/invites/preview")).toHaveLength(1);
    expect(server.requests.filter((r) => r.path === "/api/v1/invites/accept")).toHaveLength(0);
    expect(server.requests.filter((r) => r.path === "/api/v1/auth/invite-signup")).toHaveLength(0);

    const user = userEvent.setup();
    await user.type(screen.getByLabelText(/your name/i), "Kiran Rao");
    await user.type(screen.getByLabelText(/^password$/i), "correct-horse-battery");
    await user.type(screen.getByLabelText(/confirm password/i), "correct-horse-battery");
    await user.click(screen.getByRole("button", { name: /create account and join/i }));

    expect(await screen.findByRole("tab", { name: /^members$/i })).toBeInTheDocument();
    expect(server.requests.filter((r) => r.path === "/api/v1/auth/invite-signup")).toHaveLength(1);
  });

  it("W60: signed out with accountExists: false shows 1.11: workspace, inviter line, role badge, the email locked", async () => {
    const server = new FakeApiServer({ delayMs: 10 });
    vi.stubGlobal("fetch", server.fetch);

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

    renderApp({ initialEntries: ["/invite#token=invtok_new_w60"] });
    expect(await screen.findByRole("heading", { name: /join acme pay/i })).toBeInTheDocument();
    expect(screen.getByText(/arjun menon invited kiran@acmepay\.in as an approver/i)).toBeInTheDocument();
    const emailInput = screen.getByLabelText(/email · from the invite/i);
    expect(emailInput).toHaveValue("kiran@acmepay.in");
    expect(emailInput).toBeDisabled();
  });

  it("W61: 1.11 refuses an empty name, a password under 12 characters and a mismatched confirm before sending", async () => {
    const server = new FakeApiServer({ delayMs: 10 });
    vi.stubGlobal("fetch", server.fetch);

    const owner = server.seedUser({
      email: "arjun@acmepay.in",
      display_name: "Arjun Menon",
      workspaces: [{ id: WS_ACME_ID, slug: "acme-pay", name: "Acme Pay", role: "owner" }],
    });
    server.seedInvite(WS_ACME_ID, {
      email: "kiran@acmepay.in",
      role: "approver",
      createdBy: owner.id,
      token: "invtok_new_w61",
    });

    const app = renderApp({ initialEntries: ["/invite#token=invtok_new_w61"] });
    await screen.findByRole("heading", { name: /join acme pay/i });

    await app.user.type(screen.getByLabelText(/^password$/i), "short");
    await app.user.type(screen.getByLabelText(/confirm password/i), "different");
    await app.user.click(screen.getByRole("button", { name: /create account and join/i }));

    expect(await screen.findByText(/enter your name/i)).toBeInTheDocument();
    expect(screen.getByText(/use at least 12 characters/i)).toBeInTheDocument();
    expect(screen.getByText(/passwords don't match/i)).toBeInTheDocument();
    expect(server.requests.filter((r) => r.path === "/api/v1/auth/invite-signup")).toHaveLength(0);
  });

  it("W62: 1.11 network failure on the preview shows \"Can't reach Vetoflux\" and Try again recovers", async () => {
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
      token: "invtok_new_w62",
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

    const app = renderApp({ initialEntries: ["/invite#token=invtok_new_w62"] });
    expect(await screen.findByText(/can't reach vetoflux/i)).toBeInTheDocument();

    await app.user.click(screen.getByRole("button", { name: /try again/i }));
    expect(await screen.findByRole("heading", { name: /join acme pay/i })).toBeInTheDocument();
  });

  it("W63: \"Create account and join\" sends { token, displayName, password } (no email), signs in, and lands on the workspace's Members page; the switcher lists it", async () => {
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

    const secretPw = "super-secret-password-w63";
    await app.user.type(screen.getByLabelText(/your name/i), "Kiran Rao");
    await app.user.type(screen.getByLabelText(/^password$/i), secretPw);
    await app.user.type(screen.getByLabelText(/confirm password/i), secretPw);
    await app.user.click(screen.getByRole("button", { name: /create account and join/i }));

    expect(await screen.findByRole("tab", { name: /^members$/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /acme pay/i })).toBeInTheDocument();

    const signupReqs = server.requests.filter((r) => r.path === "/api/v1/auth/invite-signup");
    expect(signupReqs).toHaveLength(1);
    expect(Object.keys(signupReqs[0]?.body as Record<string, unknown>).sort()).toEqual([
      "displayName",
      "password",
      "token",
    ]);
  });

  it("W64: after a failed and after a successful invite sign-up, the mutation cache holds no password and no token", async () => {
    const server = new FakeApiServer({ delayMs: 10 });
    vi.stubGlobal("fetch", server.fetch);

    const owner = server.seedUser({
      email: "arjun@acmepay.in",
      display_name: "Arjun Menon",
      workspaces: [{ id: WS_ACME_ID, slug: "acme-pay", name: "Acme Pay", role: "owner" }],
    });
    const token = "invtok_signup_w64";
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
    expect(server.requests.filter((r) => r.path === "/api/v1/auth/invite-signup")).toHaveLength(1);
    expect(screen.getByLabelText(/your name/i)).toHaveAccessibleDescription("Enter your name.");
    await waitFor(() => {
      const failMutationJson = JSON.stringify(
        app.queryClient.getMutationCache().getAll().map((m) => [m.state.variables, m.state.data]),
      );
      expect(failMutationJson).not.toContain(secretPwFail);
      expect(failMutationJson).not.toContain(token);
    });

    const secretPw = "super-secret-password-w64";
    await app.user.clear(screen.getByLabelText(/^password$/i));
    await app.user.clear(screen.getByLabelText(/confirm password/i));
    await app.user.type(screen.getByLabelText(/^password$/i), secretPw);
    await app.user.type(screen.getByLabelText(/confirm password/i), secretPw);
    await app.user.click(screen.getByRole("button", { name: /create account and join/i }));

    expect(await screen.findByRole("tab", { name: /^members$/i })).toBeInTheDocument();
    await waitFor(() => {
      const mutationJson = JSON.stringify(
        app.queryClient.getMutationCache().getAll().map((m) => [m.state.variables, m.state.data]),
      );
      expect(mutationJson).not.toContain(secretPw);
      expect(mutationJson).not.toContain(token);
    });
  });

  it("W65: invite sign-up 409 switches to 1.11a with \"You already have an account\"; 410 shows 1.14; 400 shows 1.15; 429 shows \"Too many requests\"", async () => {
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

  it("W66: signed out with accountExists: true shows 1.11a with the email locked; a wrong password shows P01's message; \"Sign in and join\" signs in with the invited email, accepts, and lands on the workspace", async () => {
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

    await app.user.type(screen.getByLabelText(/^password$/i), "wrong-password-123");
    await app.user.click(screen.getByRole("button", { name: /sign in and join/i }));
    expect(await screen.findByText(/email or password is wrong/i)).toBeInTheDocument();

    await app.user.clear(screen.getByLabelText(/^password$/i));
    await app.user.type(screen.getByLabelText(/^password$/i), "correct-password-123");
    await app.user.click(screen.getByRole("button", { name: /sign in and join/i }));

    expect(await screen.findByRole("tab", { name: /^members$/i })).toBeInTheDocument();
    const loginReqs = server.requests.filter((r) => r.path === "/api/v1/auth/login");
    expect(loginReqs.length).toBeGreaterThanOrEqual(2);
    expect(loginReqs[loginReqs.length - 1]?.body).toMatchObject({ email: "kiran@acmepay.in" });
  });

  it("W67: \"Continue with Google\" on 1.11 and 1.11a goes to /auth/google/start with returnTo=/app, and the URL contains no token; a session that then arrives at /app with the invite in /me/invites sees 2.0 listing it", async () => {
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
    const token = "invtok_existing_w67";
    server.seedInvite(WS_ACME_ID, {
      email: "kiran@acmepay.in",
      role: "approver",
      createdBy: owner.id,
      token,
    });

    const app = renderApp({ initialEntries: [`/invite#token=${token}`] });
    expect(await screen.findByRole("button", { name: /continue with google/i })).toBeInTheDocument();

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

    cleanup();
    const newToken = "invtok_new_google_w67";
    server.seedInvite(WS_ACME_ID, {
      email: "newgoogle@acmepay.in",
      role: "viewer",
      createdBy: owner.id,
      token: newToken,
    });
    const newApp = renderApp({ initialEntries: [`/invite#token=${newToken}`] });
    expect(await screen.findByRole("button", { name: /continue with google/i })).toBeInTheDocument();
    const assignSpyNew = vi.fn();
    Object.defineProperty(window, "location", {
      configurable: true,
      value: {
        assign: assignSpyNew,
        hash: originalLocation.hash,
        href: originalLocation.href,
      },
    });
    try {
      await newApp.user.click(screen.getByRole("button", { name: /continue with google/i }));
      expect(assignSpyNew).toHaveBeenCalledWith(
        "http://localhost:3000/api/v1/auth/google/start?returnTo=%2Fapp",
      );
      expect(assignSpyNew.mock.calls[0]?.[0]).not.toContain(newToken);
    } finally {
      Object.defineProperty(window, "location", {
        configurable: true,
        value: originalLocation,
      });
    }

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
    renderApp({ initialEntries: ["/app"] });
    expect(await screen.findByRole("heading", { name: /you've been invited/i })).toBeInTheDocument();
    expect(screen.getByText("Acme Pay")).toBeInTheDocument();
  });

  it("W68: signed in with the invited email (any letter case) shows 1.11b; \"Accept invite\" lands on the workspace; already a member (200, existing role) also lands there", async () => {
    const server = new FakeApiServer({ delayMs: 10 });
    vi.stubGlobal("fetch", server.fetch);

    const owner = server.seedUser({
      email: "arjun@acmepay.in",
      display_name: "Arjun Menon",
      workspaces: [{ id: WS_ACME_ID, slug: "acme-pay", name: "Acme Pay", role: "owner" }],
    });
    const kiran = server.seedUser({
      email: "Kiran@AcmePay.IN",
      display_name: "Kiran Rao",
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
    expect(kiran.email).toBe("Kiran@AcmePay.IN");
    expect(screen.getByText(/signed in as kiran@acmepay\.in/i)).toBeInTheDocument();
    await app.user.click(screen.getByRole("button", { name: /^accept invite$/i }));
    expect(await screen.findByRole("tab", { name: /^members$/i })).toBeInTheDocument();

    cleanup();
    const tokenAlready = "invtok_already_w68";
    server.seedInvite(WS_ACME_ID, {
      email: "kiran@acmepay.in",
      role: "approver",
      createdBy: owner.id,
      token: tokenAlready,
    });
    const app2 = renderApp({ initialEntries: [`/invite#token=${tokenAlready}`] });
    await app2.user.click(await screen.findByRole("button", { name: /^accept invite$/i }));
    expect(await screen.findByRole("tab", { name: /^members$/i })).toBeInTheDocument();
  });

  it("W69: \"Not <email>? Sign out\" on 1.11b shows 1.11 or 1.11a with the token kept, and accepting then works as the invited user", async () => {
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
    const token = "invtok_signedin_w69";
    server.seedInvite(WS_ACME_ID, {
      email: "kiran@acmepay.in",
      role: "approver",
      createdBy: owner.id,
      token,
    });
    server.seedSession(kiran);

    const app = renderApp({ initialEntries: [`/invite#token=${token}`] });
    expect(await screen.findByRole("button", { name: /^accept invite$/i })).toBeInTheDocument();

    await app.user.click(screen.getByRole("button", { name: /sign out/i }));
    expect(await screen.findByRole("button", { name: /sign in and join/i })).toBeInTheDocument();

    await app.user.type(screen.getByLabelText(/^password$/i), "correct-password-123");
    await app.user.click(screen.getByRole("button", { name: /sign in and join/i }));
    expect(await screen.findByRole("tab", { name: /^members$/i })).toBeInTheDocument();
  });

  it("W70: signed in with another email shows 1.11c naming both emails; a 403 on accept from 1.11b also shows 1.11c; after \"Sign out\" the invited user can sign in and join on the same page", async () => {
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

    const app = renderApp({ initialEntries: [`/invite#token=${token}`] });
    expect(await screen.findByText(/this invite is for a different email/i)).toBeInTheDocument();
    expect(screen.getByText(/kiran@acmepay\.in.*kiran\.personal@gmail\.com/i)).toBeInTheDocument();

    await app.user.click(screen.getByRole("button", { name: /^sign out$/i }));
    expect(await screen.findByRole("button", { name: /sign in and join/i })).toBeInTheDocument();

    await app.user.type(screen.getByLabelText(/^password$/i), "correct-password-123");
    await app.user.click(screen.getByRole("button", { name: /sign in and join/i }));
    expect(await screen.findByRole("tab", { name: /^members$/i })).toBeInTheDocument();

    cleanup();
    const token403 = "invtok_403_w70";
    server.seedInvite(WS_ACME_ID, {
      email: "kiran@acmepay.in",
      role: "viewer",
      createdBy: owner.id,
      token: token403,
    });
    server.seedSession(kiran);
    const app403 = renderApp({ initialEntries: [`/invite#token=${token403}`] });
    await screen.findByRole("button", { name: /^accept invite$/i });
    server.failNextWith(403, "VF_FORBIDDEN", "req_forb_w70");
    await app403.user.click(screen.getByRole("button", { name: /^accept invite$/i }));
    expect(await screen.findByText(/this invite is for a different email/i)).toBeInTheDocument();
  });

  it("W71: a network failure on accept shows \"Can't reach Vetoflux\"; pressing again sends the token once more and succeeds", async () => {
    const server = new FakeApiServer({ delayMs: 10 });
    const owner = server.seedUser({
      email: "arjun@acmepay.in",
      display_name: "Arjun Menon",
      workspaces: [{ id: WS_ACME_ID, slug: "acme-pay", name: "Acme Pay", role: "owner" }],
    });
    const kiran = server.seedUser({
      email: "kiran@acmepay.in",
      display_name: "Kiran Rao",
    });
    const token = "invtok_network_w71";
    server.seedInvite(WS_ACME_ID, {
      email: "kiran@acmepay.in",
      role: "approver",
      createdBy: owner.id,
      token,
    });
    server.seedSession(kiran);

    let failFirstAccept = true;
    let acceptAttempts = 0;
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const url =
        typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.endsWith("/api/v1/invites/accept")) {
        acceptAttempts += 1;
        if (failFirstAccept) {
          failFirstAccept = false;
          throw new TypeError("Failed to fetch");
        }
      }
      return server.fetch(input, init);
    });

    const user = userEvent.setup();
    renderApp({ initialEntries: [`/invite#token=${token}`] });
    await user.click(await screen.findByRole("button", { name: /^accept invite$/i }));
    expect(await screen.findByText(/can't reach vetoflux/i)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /^accept invite$/i }));
    expect(await screen.findByRole("tab", { name: /^members$/i })).toBeInTheDocument();
    expect(acceptAttempts).toBe(2);
    expect(server.requests.filter((r) => r.path === "/api/v1/invites/accept")).toHaveLength(1);
  });
});
