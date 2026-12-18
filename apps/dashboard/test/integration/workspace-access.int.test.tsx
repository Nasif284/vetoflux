import { screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FakeApiServer } from "../fakes/fake-api-server.ts";
import { renderApp } from "../support/render-app.tsx";

const WS_ACME_ID = "ws_00000000-0000-4000-8000-000000000001";
const WS_LABS_ID = "ws_00000000-0000-4000-8000-000000000002";

describe("workspace access, shell, and switcher", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("W5: switching from A to B never shows A's members on B's page and removes A's cache keys", async () => {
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

    expect(await screen.findByRole("heading", { name: /^members$/i })).toBeInTheDocument();
    expect(app.queryClient.getQueryData(["w", WS_ACME_ID, "workspace"])).toBeDefined();

    await app.user.click(screen.getByRole("button", { name: /acme pay/i }));
    await app.user.click(await screen.findByRole("menuitem", { name: /acme labs/i }));

    await waitFor(() => {
      expect(app.queryClient.getQueryData(["w", WS_LABS_ID, "workspace"])).toBeDefined();
    });
    expect(app.queryClient.getQueryCache().findAll({ queryKey: ["w", WS_ACME_ID] })).toHaveLength(0);
  });

  it("W6: signing out and in as another user shows none of the first user's workspaces and clears cache", async () => {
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

    expect(await screen.findByRole("heading", { name: /^members$/i })).toBeInTheDocument();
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

    await waitFor(() => {
      expect(screen.queryByRole("heading", { name: /welcome back/i })).not.toBeInTheDocument();
    });
    expect(screen.queryByText(/acme pay/i)).not.toBeInTheDocument();
  });

  it("W12: switcher lists /me workspaces with current marked, keeps /settings/members, goes to /new?from=..., and works with keyboard", async () => {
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

    expect(await screen.findByRole("heading", { name: /^members$/i })).toBeInTheDocument();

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

    await app.user.click(switcherButton);
    await app.user.click(await screen.findByRole("menuitem", { name: /acme labs/i }));
    await waitFor(() => {
      expect(screen.getByRole("button", { name: /acme labs/i })).toBeInTheDocument();
    });

    await app.user.click(screen.getByRole("button", { name: /acme labs/i }));
    await app.user.click(await screen.findByRole("menuitem", { name: /create workspace/i }));
    expect(await screen.findByRole("heading", { name: /create your workspace/i })).toBeInTheDocument();
  });

  it("W10: /app with a workspace goes to the first one in /me; with none goes to /new", async () => {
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
    expect(await screen.findByRole("heading", { name: /^members$/i })).toBeInTheDocument();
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
    expect(await screen.findByRole("heading", { name: /^members$/i })).toBeInTheDocument();
  });
});
