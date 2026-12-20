import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../../src/app/app.tsx";
import { FakeApiServer } from "../fakes/fake-api-server.ts";
import { createTestQueryClient, renderApp } from "../support/render-app.tsx";

const WS_ACME_ID = "ws_00000000-0000-4000-8000-000000000001";
const WS_LABS_ID = "ws_00000000-0000-4000-8000-000000000002";

describe("onboarding: /app with pending invites and 2.0 Join a workspace", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("W48: after sign-in, after P33 sign-up and on /app, a user with no workspace and an open invite goes to /join; with no invite, to /new", async () => {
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
      password: "secret-password-123",
    });
    server.seedInvite(WS_ACME_ID, {
      email: "kiran@acmepay.in",
      role: "approver",
      createdBy: owner.id,
    });

    const signInApp = renderApp({ initialEntries: ["/login"] });
    await signInApp.user.type(await signInApp.findByLabelText(/work email/i), "kiran@acmepay.in");
    await signInApp.user.type(signInApp.getByLabelText(/^password$/i), "secret-password-123");
    await signInApp.user.click(signInApp.getByRole("button", { name: /^sign in$/i }));

    expect(await screen.findByRole("heading", { name: /you.?ve been invited/i })).toBeInTheDocument();
    signInApp.unmount();

    cleanup();
    const solo = server.seedUser({
      email: "solo@acmepay.in",
      display_name: "Solo User",
    });
    server.seedSession(solo);
    renderApp({ initialEntries: ["/app"] });
    expect(await screen.findByRole("heading", { name: /create your workspace/i })).toBeInTheDocument();

    cleanup();
    server.clearRefreshCookie();
    server.seedInvite(WS_ACME_ID, {
      email: "newbie@acmepay.in",
      role: "viewer",
      createdBy: owner.id,
    });
    const signUpStart = renderApp({ initialEntries: ["/signup"] });
    await signUpStart.user.type(
      await signUpStart.findByLabelText(/work email/i),
      "newbie@acmepay.in",
    );
    await signUpStart.user.click(signUpStart.getByRole("button", { name: /continue with email/i }));
    await waitFor(() => {
      expect(server.inbox.length).toBeGreaterThanOrEqual(1);
    });
    const signupToken = server.inbox[server.inbox.length - 1]?.token ?? "";
    cleanup();
    const completeApp = renderApp({ initialEntries: [`/signup/complete#token=${signupToken}`] });
    await completeApp.user.type(
      await completeApp.findByLabelText(/your name/i),
      "Newbie User",
    );
    await completeApp.user.type(completeApp.getByLabelText(/^password$/i), "newbie-password-123");
    await completeApp.user.type(
      completeApp.getByLabelText(/confirm password/i),
      "newbie-password-123",
    );
    await completeApp.user.click(completeApp.getByRole("button", { name: /create account/i }));
    expect(await screen.findByRole("heading", { name: /you.?ve been invited/i })).toBeInTheDocument();
  });

  it("W49: 2.0 lists each invite with workspace name, \"<inviter> invited you as <role> · expires <date>\", and the line without the inviter when it is null", async () => {
    const server = new FakeApiServer({ delayMs: 10 });
    vi.stubGlobal("fetch", server.fetch);

    const owner = server.seedUser({
      email: "arjun@acmepay.in",
      display_name: "Arjun Menon",
      workspaces: [{ id: WS_ACME_ID, slug: "acme-pay", name: "Acme Pay", role: "owner" }],
    });
    server.seedWorkspace({ id: WS_LABS_ID, slug: "acme-labs", name: "Acme Labs" });
    const kiran = server.seedUser({
      email: "kiran@acmepay.in",
      display_name: "Kiran Rao",
    });

    server.seedInvite(WS_ACME_ID, {
      email: "kiran@acmepay.in",
      role: "approver",
      createdBy: owner.id,
      expiresAt: "2027-11-26T10:00:00Z",
    });
    server.seedInvite(WS_LABS_ID, {
      email: "kiran@acmepay.in",
      role: "viewer",
      createdBy: "usr_deleted_inviter",
      expiresAt: "2027-12-02T10:00:00Z",
    });
    server.seedSession(kiran);

    renderApp({ initialEntries: ["/join"] });

    expect(await screen.findByText("Acme Pay")).toBeInTheDocument();
    expect(screen.getByText(/arjun menon invited you as an approver · expires 26 nov/i)).toBeInTheDocument();
    expect(screen.getByText("Acme Labs")).toBeInTheDocument();
    expect(screen.getByText(/^invited as a viewer · expires 2 dec$/i)).toBeInTheDocument();
  });

  it("W50: Accept sends one POST /me/invites/{id}/accept, refreshes /me and lands on the workspace's Members page", async () => {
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
    });
    const invite = server.seedInvite(WS_ACME_ID, {
      email: "kiran@acmepay.in",
      role: "approver",
      createdBy: owner.id,
    });
    server.seedSession(kiran);

    const visitedPaths: string[] = [];
    const origPushState = window.history.pushState.bind(window.history);
    const origReplaceState = window.history.replaceState.bind(window.history);
    const pushSpy = vi.spyOn(window.history, "pushState").mockImplementation((data, unused, url) => {
      if (typeof url === "string") visitedPaths.push(url);
      origPushState(data, unused, url);
    });
    const replaceSpy = vi
      .spyOn(window.history, "replaceState")
      .mockImplementation((data, unused, url) => {
        if (typeof url === "string") visitedPaths.push(url);
        origReplaceState(data, unused, url);
      });
    origReplaceState(null, "", "/join");

    let sawAppLoadingView = false;
    const observer = new MutationObserver(() => {
      if (document.querySelector('[aria-label="Loading workspaces"]') !== null) {
        sawAppLoadingView = true;
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });

    try {
      const user = userEvent.setup();
      render(<App apiBaseUrl="http://localhost:3000" queryClient={createTestQueryClient()} />);

      await user.click(await screen.findByRole("button", { name: /accept acme pay/i }));

      expect(await screen.findByRole("tab", { name: /^members$/i })).toBeInTheDocument();
      expect(screen.getByText(/acme pay workspace/i)).toBeInTheDocument();
      expect(visitedPaths.some((p) => p === "/app" || p.startsWith("/app?"))).toBe(false);
      expect(sawAppLoadingView).toBe(false);
      expect(
        server.requests.filter((r) => r.method === "GET" && r.path === "/api/v1/me"),
      ).toHaveLength(2);
      const acceptReqs = server.requests.filter(
        (r) => r.method === "POST" && r.path === `/api/v1/me/invites/${invite.id}/accept`,
      );
      expect(acceptReqs).toHaveLength(1);
      expect(acceptReqs[0]?.contentType).toBeNull();
      const refreshReqs = server.requests.filter(
        (r) => r.method === "POST" && r.path === "/api/v1/auth/refresh",
      );
      expect(refreshReqs.length).toBeGreaterThanOrEqual(1);
      expect(refreshReqs[0]?.contentType).toBeNull();
    } finally {
      observer.disconnect();
      pushSpy.mockRestore();
      replaceSpy.mockRestore();
      window.history.replaceState(null, "", "/");
    }
  });

  it("W51: a 404 on accept (gone, or another email's) shows \"This invite is no longer available\" and refreshes the list; when it is then empty, the user goes to /new; a 410 shows \"This invite has expired\" and refreshes", async () => {
    const server = new FakeApiServer({ delayMs: 10 });
    vi.stubGlobal("fetch", server.fetch);

    const owner = server.seedUser({
      email: "arjun@acmepay.in",
      display_name: "Arjun Menon",
      workspaces: [{ id: WS_ACME_ID, slug: "acme-pay", name: "Acme Pay", role: "owner" }],
    });
    const WS_THIRD_ID = "ws_00000000-0000-4000-8000-000000000003";
    server.seedWorkspace({ id: WS_LABS_ID, slug: "acme-labs", name: "Acme Labs" });
    server.seedWorkspace({ id: WS_THIRD_ID, slug: "acme-three", name: "Acme Three" });
    const kiran = server.seedUser({
      email: "kiran@acmepay.in",
      display_name: "Kiran Rao",
    });
    const inv1 = server.seedInvite(WS_ACME_ID, {
      email: "kiran@acmepay.in",
      role: "approver",
      createdBy: owner.id,
    });
    const inv2 = server.seedInvite(WS_LABS_ID, {
      email: "kiran@acmepay.in",
      role: "viewer",
      createdBy: owner.id,
    });
    const inv3 = server.seedInvite(WS_THIRD_ID, {
      email: "kiran@acmepay.in",
      role: "viewer",
      createdBy: owner.id,
    });
    server.seedSession(kiran);

    const app = renderApp({ initialEntries: ["/join"] });
    expect(await screen.findByText("Acme Pay")).toBeInTheDocument();

    server.expireInvite(inv1.id);
    await app.user.click(screen.getByRole("button", { name: /accept acme pay/i }));
    expect(await screen.findByText(/this invite has expired/i)).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.queryByText("Acme Pay")).not.toBeInTheDocument();
    });

    inv2.cancelled = true;
    await app.user.click(screen.getByRole("button", { name: /accept acme labs/i }));
    expect(await screen.findByText(/this invite is no longer available/i)).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.queryByText("Acme Labs")).not.toBeInTheDocument();
    });

    inv3.cancelled = true;
    await app.user.click(screen.getByRole("button", { name: /accept acme three/i }));
    expect(await screen.findByRole("heading", { name: /create your workspace/i })).toBeInTheDocument();
  });

  it("W52: \"Create my own workspace\" goes to /new; \"Sign out\" in the top bar signs out", async () => {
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
    });
    server.seedInvite(WS_ACME_ID, {
      email: "kiran@acmepay.in",
      role: "viewer",
      createdBy: owner.id,
    });
    server.seedSession(kiran);

    const app = renderApp({ initialEntries: ["/join"] });
    await app.user.click(await screen.findByRole("button", { name: /create my own workspace/i }));
    expect(await screen.findByRole("heading", { name: /create your workspace/i })).toBeInTheDocument();

    const app2 = renderApp({ initialEntries: ["/join"] });
    await app2.user.click(await screen.findByRole("button", { name: /^sign out$/i }));
    expect(await screen.findByRole("button", { name: /^sign in$/i })).toBeInTheDocument();
    const logoutReqs = server.requests.filter(
      (r) => r.method === "POST" && r.path === "/api/v1/auth/logout",
    );
    expect(logoutReqs).toHaveLength(1);
    expect(logoutReqs[0]?.contentType).toBeNull();
  });

  it("W53: /join for a user who has a workspace redirects to /app", async () => {
    const server = new FakeApiServer({ delayMs: 10 });
    vi.stubGlobal("fetch", server.fetch);

    const owner = server.seedUser({
      email: "arjun@acmepay.in",
      display_name: "Arjun Menon",
      workspaces: [{ id: WS_ACME_ID, slug: "acme-pay", name: "Acme Pay", role: "owner" }],
    });
    server.seedSession(owner);

    renderApp({ initialEntries: ["/join"] });

    expect(await screen.findByRole("tab", { name: /^members$/i })).toBeInTheDocument();
  });

  it("W54: /app: /me/invites failing shows 'Could not load workspaces' with Retry", async () => {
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
    server.seedInvite(WS_ACME_ID, {
      email: "kiran@acmepay.in",
      role: "viewer",
      createdBy: owner.id,
    });
    server.seedSession(kiran);

    let failInvitesOnce = true;
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const url =
        typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes("/api/v1/me/invites") && failInvitesOnce) {
        failInvitesOnce = false;
        return new Response(
          JSON.stringify({
            statusCode: 500,
            message: "Internal error",
            error: {
              code: "VF_INTERNAL",
              ruleId: null,
              requestId: "req_my_invites_500",
              retryable: true,
              details: [],
            },
          }),
          { status: 500, headers: { "content-type": "application/json" } },
        );
      }
      return server.fetch(input, init);
    });

    const app = renderApp({ initialEntries: ["/app"] });
    expect(await screen.findByText(/could not load workspaces/i)).toBeInTheDocument();

    await app.user.click(screen.getByRole("button", { name: /retry/i }));
    expect(await screen.findByRole("heading", { name: /you.?ve been invited/i })).toBeInTheDocument();
  });
});
