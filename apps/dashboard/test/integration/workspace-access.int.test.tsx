import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../../src/app/app.tsx";
import { FakeApiServer } from "../fakes/fake-api-server.ts";
import { createTestQueryClient, renderApp } from "../support/render-app.tsx";

const WS_ACME_ID = "ws_00000000-0000-4000-8000-000000000001";
const WS_LABS_ID = "ws_00000000-0000-4000-8000-000000000002";

describe("workspace access, shell, and switcher", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("W5: switching from A to B never shows A's members on B's page; afterwards the cache holds no key under [\"w\", <A's id>]", async () => {
    const server = new FakeApiServer({ delayMs: 10 });
    let releaseLabsMembers: () => void = () => {};
    let holdLabsMembers = false;
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const url =
        typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (holdLabsMembers && url.includes(`/api/v1/workspaces/${WS_LABS_ID}/members`)) {
        await new Promise<void>((resolve) => {
          releaseLabsMembers = resolve;
        });
      }
      return server.fetch(input, init);
    });

    const user = server.seedUser({
      email: "arjun@acmepay.in",
      display_name: "Arjun Menon",
      workspaces: [
        { id: WS_ACME_ID, slug: "acme-pay", name: "Acme Pay", role: "owner" },
        { id: WS_LABS_ID, slug: "acme-labs", name: "Acme Labs", role: "viewer" },
      ],
    });
    const aliceA = server.seedUser({ email: "alice-a@acmepay.in", display_name: "Alice A" });
    const bobB = server.seedUser({ email: "bob-b@acmelabs.in", display_name: "Bob B" });
    server.seedMember(WS_ACME_ID, aliceA, "viewer");
    server.seedMember(WS_LABS_ID, bobB, "viewer");
    server.seedSession(user);

    const app = renderApp({ initialEntries: ["/w/acme-pay/settings/members"] });

    expect(await screen.findByText("Alice A")).toBeInTheDocument();
    expect(app.queryClient.getQueryData(["w", WS_ACME_ID, "workspace"])).toBeDefined();

    holdLabsMembers = true;
    await app.user.click(screen.getByRole("button", { name: /acme pay/i }));
    await app.user.click(await screen.findByRole("menuitem", { name: /acme labs/i }));

    expect(await screen.findByRole("button", { name: /acme labs/i })).toBeInTheDocument();
    expect(screen.queryByText("Alice A")).not.toBeInTheDocument();
    expect(screen.queryByText("Bob B")).not.toBeInTheDocument();

    holdLabsMembers = false;
    releaseLabsMembers();
    expect(await screen.findByText("Bob B")).toBeInTheDocument();
    expect(screen.queryByText("Alice A")).not.toBeInTheDocument();
    await waitFor(() => {
      expect(app.queryClient.getQueryData(["w", WS_LABS_ID, "workspace"])).toBeDefined();
    });
    expect(app.queryClient.getQueryCache().findAll({ queryKey: ["w", WS_ACME_ID] })).toHaveLength(0);

    // A -> /new -> B also removes B's previous scope from cache on workspace creation
    await app.user.click(screen.getByRole("button", { name: /acme labs/i }));
    await app.user.click(await screen.findByRole("menuitem", { name: /create workspace/i }));
    await app.user.type(await screen.findByLabelText(/workspace name/i), "Beta Pay");
    await app.user.click(screen.getByRole("button", { name: /create workspace/i }));
    await app.user.click(await screen.findByRole("button", { name: /skip for now/i }));
    expect(await screen.findByRole("button", { name: /beta pay/i })).toBeInTheDocument();
    expect(app.queryClient.getQueryCache().findAll({ queryKey: ["w", WS_LABS_ID] })).toHaveLength(0);
  });

  it("W6: signing out and in as another user shows none of the first user's workspaces or members, and the cache held none of them after sign-out", async () => {
    const server = new FakeApiServer({ delayMs: 10 });
    vi.stubGlobal("fetch", server.fetch);

    const alice = server.seedUser({
      email: "alice@acmepay.in",
      display_name: "Alice Rao",
      password: "alice-password-123",
      workspaces: [{ id: WS_ACME_ID, slug: "acme-pay", name: "Acme Pay", role: "owner" }],
    });
    server.seedUser({
      email: "bob@labs.in",
      display_name: "Bob Verma",
      password: "bob-password-1234",
      workspaces: [{ id: WS_LABS_ID, slug: "bob-labs", name: "Bob Labs", role: "owner" }],
    });
    server.seedSession(alice);

    const app = renderApp({ initialEntries: ["/w/acme-pay/settings/members"] });

    expect(await screen.findByRole("tab", { name: /^members$/i })).toBeInTheDocument();
    expect(screen.getByText(/alice rao/i)).toBeInTheDocument();

    await app.user.click(screen.getByRole("button", { name: /alice rao/i }));
    await app.user.click(await screen.findByRole("menuitem", { name: /sign out/i }));

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: /welcome back/i })).toBeInTheDocument();
    });
    expect(app.queryClient.getQueryCache().getAll()).toHaveLength(0);

    await app.user.type(screen.getByLabelText(/email/i), "bob@labs.in");
    await app.user.type(screen.getByLabelText(/^password$/i), "bob-password-1234");
    await app.user.click(screen.getByRole("button", { name: /^sign in$/i }));

    expect(await screen.findByText(/bob verma/i)).toBeInTheDocument();
    expect(screen.queryByText(/acme pay/i)).not.toBeInTheDocument();
  });

  it("W12: the switcher lists /me workspaces with the current one marked; choosing another keeps /settings/members; \"Create workspace\" goes to /new?from=<current slug>; keyboard alone works", async () => {
    const server = new FakeApiServer({ delayMs: 10 });
    vi.stubGlobal("fetch", server.fetch);

    const user = server.seedUser({
      email: "arjun@acmepay.in",
      display_name: "Arjun Menon",
      workspaces: [
        { id: WS_ACME_ID, slug: "acme-pay", name: "Acme Pay", role: "owner" },
        { id: WS_LABS_ID, slug: "acme-labs", name: "Acme Labs", role: "viewer" },
      ],
    });
    server.seedSession(user);

    const app = renderApp({ initialEntries: ["/w/acme-pay/settings/members"] });

    expect(await screen.findByRole("tab", { name: /^members$/i })).toBeInTheDocument();

    const switcherButton = screen.getByRole("button", { name: /acme pay/i });
    switcherButton.focus();
    await app.user.keyboard("{Enter}");

    const acmeItem = await screen.findByRole("menuitem", { name: /acme pay/i });
    const labsItem = screen.getByRole("menuitem", { name: /acme labs/i });
    const createItem = screen.getByRole("menuitem", { name: /create workspace/i });

    expect(acmeItem).toHaveAttribute("aria-current", "true");
    expect(labsItem).toBeInTheDocument();
    expect(createItem).toBeInTheDocument();

    await app.user.keyboard("{Escape}");
    expect(screen.queryByRole("menuitem", { name: /acme labs/i })).not.toBeInTheDocument();
    expect(switcherButton).toHaveFocus();

    await app.user.keyboard("{Enter}");
    await screen.findByRole("menuitem", { name: /acme labs/i });
    await app.user.keyboard("{ArrowDown}");
    expect(screen.getByRole("menuitem", { name: /acme labs/i })).toHaveFocus();
    await app.user.keyboard("{Enter}");

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /acme labs/i })).toBeInTheDocument();
    });
    expect(await screen.findByRole("tab", { name: /^members$/i })).toBeInTheDocument();

    const accountTrigger = screen.getByRole("button", { name: /arjun menon/i });
    accountTrigger.focus();
    await app.user.keyboard("{Enter}");
    await screen.findByRole("menuitem", { name: /sign out/i });
    await app.user.keyboard("{Escape}");
    expect(screen.queryByRole("menuitem", { name: /sign out/i })).not.toBeInTheDocument();
    expect(accountTrigger).toHaveFocus();

    await app.user.click(screen.getByRole("button", { name: /acme labs/i }));
    await app.user.click(await screen.findByRole("menuitem", { name: /create workspace/i }));
    expect(await screen.findByRole("heading", { name: /create your workspace/i })).toBeInTheDocument();
    await app.user.click(screen.getByRole("button", { name: /cancel/i }));
    expect(await screen.findByRole("button", { name: /acme labs/i })).toBeInTheDocument();
    expect(await screen.findByRole("tab", { name: /^members$/i })).toBeInTheDocument();
  });

  it("W10: /app with a workspace goes to the first one in /me; with none (and, after Gate D, no invites) goes to /new", async () => {
    const server = new FakeApiServer({ delayMs: 10 });
    vi.stubGlobal("fetch", server.fetch);

    const withWs = server.seedUser({
      email: "arjun@acmepay.in",
      display_name: "Arjun Menon",
      workspaces: [
        { id: WS_ACME_ID, slug: "acme-pay", name: "Acme Pay", role: "owner" },
        { id: WS_LABS_ID, slug: "acme-labs", name: "Acme Labs", role: "viewer" },
      ],
    });
    server.seedSession(withWs);

    const app1 = renderApp({ initialEntries: ["/app"] });
    expect(await screen.findByRole("tab", { name: /^members$/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /acme pay/i })).toBeInTheDocument();
    app1.unmount();

    const noWs = server.seedUser({
      email: "new@acmepay.in",
      display_name: "New User",
    });
    server.seedSession(noWs);

    renderApp({ initialEntries: ["/app"] });
    expect(await screen.findByRole("heading", { name: /create your workspace/i })).toBeInTheDocument();
  });

  it("W11: /app: /me failing with 500 shows 'Could not load workspaces' with request id; Retry redirects", async () => {
    const server = new FakeApiServer({ delayMs: 10 });
    const user = server.seedUser({
      email: "arjun@acmepay.in",
      display_name: "Arjun Menon",
      workspaces: [{ id: WS_ACME_ID, slug: "acme-pay", name: "Acme Pay", role: "owner" }],
    });
    server.seedSession(user);

    let failedMeOnce = false;
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const url =
        typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.endsWith("/api/v1/me") && !failedMeOnce) {
        failedMeOnce = true;
        return new Response(
          JSON.stringify({
            statusCode: 500,
            message: "Internal error",
            error: {
              code: "VF_INTERNAL",
              ruleId: null,
              requestId: "req_me_500_w11",
              retryable: true,
              details: [],
            },
          }),
          {
            status: 500,
            headers: {
              "content-type": "application/json",
              "x-request-id": "req_me_500_w11",
            },
          },
        );
      }
      return server.fetch(input, init);
    });

    const app = renderApp({ initialEntries: ["/app"] });
    expect(await screen.findByText(/could not load workspaces/i)).toBeInTheDocument();
    expect(screen.getByText(/req_me_500_w11/)).toBeInTheDocument();

    await app.user.click(screen.getByRole("button", { name: /retry/i }));
    expect(await screen.findByRole("tab", { name: /^members$/i })).toBeInTheDocument();
  });

  it("W1: a malformed slug (/w/AB, /w/a_b, /w/ab, 41 characters, /w/acme%2F..) shows \"Workspace not available\" and sends no request other than /me", async () => {
    const server = new FakeApiServer({ delayMs: 10 });
    vi.stubGlobal("fetch", server.fetch);

    const user = server.seedUser({
      email: "arjun@acmepay.in",
      display_name: "Arjun Menon",
      workspaces: [{ id: WS_ACME_ID, slug: "acme-pay", name: "Acme Pay", role: "owner" }],
    });
    server.seedSession(user);

    const badSlugs = ["AB", "a_b", "ab", "a".repeat(41), "acme%2F.."];
    for (const badSlug of badSlugs) {
      const beforeCount = server.requests.length;
      const app = renderApp({ initialEntries: [`/w/${badSlug}/settings/members`] });
      expect(await screen.findByText(/workspace not available/i)).toBeInTheDocument();
      const workspaceReqs = server.requests
        .slice(beforeCount)
        .filter((r) => r.path.includes("/workspaces"));
      expect(workspaceReqs).toHaveLength(0);
      app.unmount();
    }
  });

  it("W2: a well-formed slug not in the user's /me (another tenant's real slug in the fake) shows the same view and sends no request to /workspaces/…", async () => {
    const server = new FakeApiServer({ delayMs: 10 });
    vi.stubGlobal("fetch", server.fetch);

    const user = server.seedUser({
      email: "arjun@acmepay.in",
      display_name: "Arjun Menon",
      workspaces: [{ id: WS_ACME_ID, slug: "acme-pay", name: "Acme Pay", role: "owner" }],
    });
    server.seedWorkspace({ id: WS_LABS_ID, slug: "other-co", name: "Other Co" });
    server.seedSession(user);

    const app = renderApp({ initialEntries: ["/w/other-co/settings/members"] });

    expect(await screen.findByText(/workspace not available/i)).toBeInTheDocument();
    expect(screen.getByText(/it doesn't exist, or you don't have access to it/i)).toBeInTheDocument();
    expect(server.requests.filter((r) => r.path.includes("/workspaces"))).toHaveLength(0);

    await app.user.click(screen.getByRole("button", { name: /go to vetoflux/i }));
    expect(await screen.findByRole("tab", { name: /^members$/i })).toBeInTheDocument();

    cleanup();
    window.history.replaceState(null, "", "/w/other-co/settings/members");
    try {
      const user = userEvent.setup();
      render(<App apiBaseUrl="http://localhost:3000" queryClient={createTestQueryClient()} />);
      expect(await screen.findByText(/workspace not available/i)).toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: /acme pay/i }));
      await user.click(await screen.findByRole("menuitem", { name: /create workspace/i }));
      expect(
        await screen.findByRole("heading", { name: /create your workspace/i }),
      ).toBeInTheDocument();
      expect(window.location.pathname).toBe("/new");
      expect(window.location.search).toBe("");
    } finally {
      window.history.replaceState(null, "", "/");
    }
  });

  it("W3: every workspace API request uses the ws_ id from /me; no request path contains the slug", async () => {
    const server = new FakeApiServer({ delayMs: 10 });
    vi.stubGlobal("fetch", server.fetch);

    const user = server.seedUser({
      email: "arjun@acmepay.in",
      display_name: "Arjun Menon",
      workspaces: [{ id: WS_ACME_ID, slug: "acme-pay", name: "Acme Pay", role: "owner" }],
    });
    server.seedSession(user);

    renderApp({ initialEntries: ["/w/acme-pay/settings/members"] });
    expect(await screen.findByRole("tab", { name: /^members$/i })).toBeInTheDocument();

    const workspaceReqs = server.requests.filter((r) => r.path.startsWith("/api/v1/workspaces/"));
    expect(workspaceReqs.length).toBeGreaterThanOrEqual(2);
    for (const req of workspaceReqs) {
      expect(req.path).toContain(WS_ACME_ID);
      expect(req.path).not.toContain("acme-pay");
    }
  });

  it("W4: a 403 and a 404 on GET /workspaces/{id} show exactly the W2 view, with no slug or server text", async () => {
    const server = new FakeApiServer({ delayMs: 10 });
    const user = server.seedUser({
      email: "arjun@acmepay.in",
      display_name: "Arjun Menon",
      workspaces: [{ id: WS_ACME_ID, slug: "acme-pay", name: "Acme Pay", role: "owner" }],
    });
    server.seedSession(user);

    for (const status of [403, 404] as const) {
      vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
        const url =
          typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
        if (url.endsWith(`/api/v1/workspaces/${WS_ACME_ID}`)) {
          return new Response(
            JSON.stringify({
              statusCode: status,
              message: "SECRET_SERVER_DETAIL_MARKER",
              error: {
                code: status === 403 ? "VF_FORBIDDEN" : "VF_NOT_FOUND",
                ruleId: null,
                requestId: "req_ws_denied",
                retryable: false,
                details: [],
              },
            }),
            { status, headers: { "content-type": "application/json" } },
          );
        }
        return server.fetch(input, init);
      });

      const app = renderApp({ initialEntries: ["/w/acme-pay/settings/members"] });
      expect(await screen.findByText(/workspace not available/i)).toBeInTheDocument();
      expect(document.body.textContent).not.toContain("SECRET_SERVER_DETAIL_MARKER");
      expect(screen.getByRole("main").textContent).not.toContain("acme-pay");
      app.unmount();
    }
  });

  it("W7: a member removed while on 14.2: their next action gets 403, /me drops the workspace, and the page shows \"Workspace not available\"", async () => {
    const server = new FakeApiServer({ delayMs: 10 });
    vi.stubGlobal("fetch", server.fetch);

    server.seedUser({
      email: "arjun@acmepay.in",
      display_name: "Arjun Menon",
      workspaces: [{ id: WS_ACME_ID, slug: "acme-pay", name: "Acme Pay", role: "owner" }],
    });
    const rahul = server.seedUser({
      email: "rahul@acmepay.in",
      display_name: "Rahul Dev",
    });
    const meera = server.seedUser({
      email: "meera@acmepay.in",
      display_name: "Meera Nair",
    });
    const rahulMember = server.seedMember(WS_ACME_ID, rahul, "admin");
    server.seedMember(WS_ACME_ID, meera, "viewer");
    server.seedSession(rahul);

    const app = renderApp({ initialEntries: ["/w/acme-pay/settings/members"] });
    const meeraSelect = await screen.findByLabelText<HTMLSelectElement>(/role for meera nair/i);

    server.removeMember(WS_ACME_ID, rahulMember.id);

    await app.user.selectOptions(meeraSelect, "approver");
    await app.user.click(await screen.findByRole("button", { name: /change role/i }));

    expect(await screen.findByText(/workspace not available/i)).toBeInTheDocument();
  });

  it("W8: a signed-out visit to /w/<slug>/settings/members goes to /login with return_to, and back after sign-in", async () => {
    const server = new FakeApiServer({ delayMs: 10 });
    vi.stubGlobal("fetch", server.fetch);

    server.seedUser({
      email: "arjun@acmepay.in",
      display_name: "Arjun Menon",
      password: "secret-password-123",
      workspaces: [{ id: WS_ACME_ID, slug: "acme-pay", name: "Acme Pay", role: "owner" }],
    });

    const app = renderApp({ initialEntries: ["/w/acme-pay/settings/members"] });

    expect(await screen.findByRole("button", { name: /^sign in$/i })).toBeInTheDocument();

    await app.user.type(screen.getByLabelText(/work email/i), "arjun@acmepay.in");
    await app.user.type(screen.getByLabelText(/^password$/i), "secret-password-123");
    await app.user.click(screen.getByRole("button", { name: /^sign in$/i }));

    expect(await screen.findByRole("tab", { name: /^members$/i })).toBeInTheDocument();
    expect(screen.getByText(/acme pay workspace/i)).toBeInTheDocument();
  });

  it("W9: /w/<slug> redirects to /w/<slug>/settings/members", async () => {
    const server = new FakeApiServer({ delayMs: 10 });
    vi.stubGlobal("fetch", server.fetch);

    const user = server.seedUser({
      email: "arjun@acmepay.in",
      display_name: "Arjun Menon",
      workspaces: [{ id: WS_ACME_ID, slug: "acme-pay", name: "Acme Pay", role: "owner" }],
    });
    server.seedSession(user);

    renderApp({ initialEntries: ["/w/acme-pay"] });

    expect(await screen.findByRole("tab", { name: /^members$/i })).toBeInTheDocument();
    expect(screen.getByText(/acme pay workspace/i)).toBeInTheDocument();
  });
});
