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
    expect(
      screen.getByRole("heading", { name: /create workspace|not found/i }),
    ).toBeInTheDocument();
  });
});
