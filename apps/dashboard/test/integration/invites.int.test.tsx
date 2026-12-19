import { screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FakeApiServer } from "../fakes/fake-api-server.ts";
import { renderApp } from "../support/render-app.tsx";

const WS_ACME_ID = "ws_00000000-0000-4000-8000-000000000001";

describe("settings: pending invites, 14.3 invite dialog, and cancel invite", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("W42: 14.3 offers only Admin, Approver, Viewer (Viewer default), shows owner note, and refuses malformed or 255-char email", async () => {
    const server = new FakeApiServer({ delayMs: 10 });
    vi.stubGlobal("fetch", server.fetch);

    const owner = server.seedUser({
      email: "arjun@acmepay.in",
      display_name: "Arjun Menon",
      workspaces: [{ id: WS_ACME_ID, slug: "acme-pay", name: "Acme Pay", role: "owner" }],
    });
    server.seedSession(owner);

    const app = renderApp({ initialEntries: ["/w/acme-pay/settings/members"] });

    await app.user.click(await screen.findByRole("button", { name: /invite teammate/i }));

    expect(screen.getByRole("radio", { name: /admin/i })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: /approver/i })).toBeInTheDocument();
    const viewerRadio = screen.getByRole("radio", { name: /viewer/i });
    expect(viewerRadio).toBeChecked();
    expect(screen.queryByRole("radio", { name: /owner/i })).not.toBeInTheDocument();
    expect(screen.getByText(/owner can't be given by invite/i)).toBeInTheDocument();

    const emailInput = screen.getByLabelText(/^email$/i);
    await app.user.type(emailInput, "not-an-email");
    await app.user.click(screen.getByRole("button", { name: /^send invite$/i }));

    expect(await screen.findByText(/enter a valid email address/i)).toBeInTheDocument();
    expect(server.requests.filter((r) => r.method === "POST" && r.path.includes("/invites"))).toHaveLength(0);

    await app.user.clear(emailInput);
    const longEmail = `${"a".repeat(244)}@acmepay.in`; // 255 chars
    await app.user.click(emailInput);
    await app.user.paste(longEmail);
    await app.user.click(screen.getByRole("button", { name: /^send invite$/i }));

    expect(await screen.findByText(/enter a valid email address/i)).toBeInTheDocument();
    expect(server.requests.filter((r) => r.method === "POST" && r.path.includes("/invites"))).toHaveLength(0);
  });

  it("W43: 14.3: VF_CONFLICT shows 'Can't invite this email'; VF_RATE_LIMITED shows 'Too many requests'", async () => {
    const server = new FakeApiServer({ delayMs: 10 });
    vi.stubGlobal("fetch", server.fetch);

    const owner = server.seedUser({
      email: "arjun@acmepay.in",
      display_name: "Arjun Menon",
      workspaces: [{ id: WS_ACME_ID, slug: "acme-pay", name: "Acme Pay", role: "owner" }],
    });
    server.seedSession(owner);

    const app = renderApp({ initialEntries: ["/w/acme-pay/settings/members"] });
    await app.user.click(await screen.findByRole("button", { name: /invite teammate/i }));

    const emailInput = screen.getByLabelText(/^email$/i);
    await app.user.type(emailInput, "arjun@acmepay.in");
    await app.user.click(screen.getByRole("button", { name: /^send invite$/i }));

    expect(await screen.findByText(/can't invite this email/i)).toBeInTheDocument();

    await app.user.clear(emailInput);
    await app.user.type(emailInput, "kiran@acmepay.in");
    server.failNextWith(429, "VF_RATE_LIMITED", "req_rate_w43");
    await app.user.click(screen.getByRole("button", { name: /^send invite$/i }));

    expect(await screen.findByText(/too many requests/i)).toBeInTheDocument();
  });

  it("W44: 14.3: Retry after a network error sends the same Idempotency-Key; a changed email sends a new one", async () => {
    const server = new FakeApiServer({ delayMs: 10 });
    const owner = server.seedUser({
      email: "arjun@acmepay.in",
      display_name: "Arjun Menon",
      workspaces: [{ id: WS_ACME_ID, slug: "acme-pay", name: "Acme Pay", role: "owner" }],
    });
    server.seedSession(owner);

    let failFirstInvitePost = true;
    const capturedKeys: (string | null)[] = [];
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const url =
        typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      const method = (
        init?.method ?? (input instanceof Request ? input.method : "GET")
      ).toUpperCase();
      if (method === "POST" && url.includes("/invites")) {
        const headers = new Headers(
          init?.headers ?? (input instanceof Request ? input.headers : undefined),
        );
        capturedKeys.push(headers.get("idempotency-key"));
        if (failFirstInvitePost) {
          failFirstInvitePost = false;
          throw new TypeError("Failed to fetch");
        }
      }
      return server.fetch(input, init);
    });

    const app = renderApp({ initialEntries: ["/w/acme-pay/settings/members"] });
    await app.user.click(await screen.findByRole("button", { name: /invite teammate/i }));

    const emailInput = screen.getByLabelText(/^email$/i);
    await app.user.type(emailInput, "kiran@acmepay.in");
    await app.user.click(screen.getByRole("button", { name: /^send invite$/i }));

    expect(await screen.findByText(/can't reach vetoflux/i)).toBeInTheDocument();

    // Retry same email -> succeeds and sends an Idempotency-Key
    await app.user.click(screen.getByRole("button", { name: /^send invite$/i }));
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });

    const firstKey = capturedKeys[0];
    const retryKey = capturedKeys[1];
    expect(firstKey).toBeTruthy();
    expect(retryKey).toBe(firstKey);

    // Open dialog again with a different email -> sends a new Idempotency-Key
    await app.user.click(screen.getByRole("button", { name: /invite teammate/i }));
    await app.user.type(screen.getByLabelText(/^email$/i), "neha@acmepay.in");
    await app.user.click(screen.getByRole("button", { name: /^send invite$/i }));

    await waitFor(() => {
      expect(capturedKeys).toHaveLength(3);
      const secondKey = capturedKeys[2];
      expect(secondKey).toBeTruthy();
      expect(secondKey).not.toBe(firstKey);
    });
  });

  it("W45: a successful invite closes the dialog and appears in Pending invites as 'Today <time> · expires in 7 days'", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2026-12-18T11:20:00Z"));

    const server = new FakeApiServer({ delayMs: 10 });
    vi.stubGlobal("fetch", server.fetch);

    const owner = server.seedUser({
      email: "arjun@acmepay.in",
      display_name: "Arjun Menon",
      workspaces: [{ id: WS_ACME_ID, slug: "acme-pay", name: "Acme Pay", role: "owner" }],
    });
    server.seedSession(owner);

    const app = renderApp({ initialEntries: ["/w/acme-pay/settings/members"] });
    expect(await screen.findByText(/no pending invites/i)).toBeInTheDocument();

    await app.user.click(screen.getByRole("button", { name: /invite teammate/i }));
    await app.user.type(screen.getByLabelText(/^email$/i), "kiran@acmepay.in");
    await app.user.click(screen.getByRole("radio", { name: /approver/i }));
    await app.user.click(screen.getByRole("button", { name: /^send invite$/i }));

    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });

    expect(await screen.findByText("kiran@acmepay.in")).toBeInTheDocument();
    expect(screen.getByText(/today \d{2}:\d{2} · expires in 7 days/i)).toBeInTheDocument();
  });

  it("W46: cancel invite asks for confirmation; VF_CONFLICT shows 'This invite was already accepted' and refreshes both lists", async () => {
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
    server.seedSession(owner);

    const app = renderApp({ initialEntries: ["/w/acme-pay/settings/members"] });

    await app.user.click(
      await screen.findByRole("button", { name: /cancel invite for kiran@acmepay\.in/i }),
    );
    expect(
      await screen.findByText(/cancel the invite to kiran@acmepay\.in\?/i),
    ).toBeInTheDocument();

    // Accept the invite on the server meanwhile so DELETE returns VF_CONFLICT
    invite.accepted = true;
    server.seedMember(WS_ACME_ID, kiran, "approver");

    await app.user.click(screen.getByRole("button", { name: /^cancel invite$/i }));

    expect(await screen.findByText(/this invite was already accepted/i)).toBeInTheDocument();
    expect(screen.getByText(/the person is now a member\./i)).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByText("Kiran Rao")).toBeInTheDocument();
      expect(screen.getByText(/no pending invites/i)).toBeInTheDocument();
    });
  });

  it("W47: an expired invite shows 'Expired' and can be cancelled", async () => {
    const server = new FakeApiServer({ delayMs: 10 });
    vi.stubGlobal("fetch", server.fetch);

    const owner = server.seedUser({
      email: "arjun@acmepay.in",
      display_name: "Arjun Menon",
      workspaces: [{ id: WS_ACME_ID, slug: "acme-pay", name: "Acme Pay", role: "owner" }],
    });
    const invite = server.seedInvite(WS_ACME_ID, {
      email: "dev@acmepay.in",
      role: "viewer",
      createdBy: owner.id,
    });
    server.expireInvite(invite.id);
    server.seedSession(owner);

    const app = renderApp({ initialEntries: ["/w/acme-pay/settings/members"] });

    expect(await screen.findByText("dev@acmepay.in")).toBeInTheDocument();
    expect(screen.getByText(/^expired$/i)).toBeInTheDocument();

    await app.user.click(
      screen.getByRole("button", { name: /cancel invite for dev@acmepay\.in/i }),
    );
    await app.user.click(await screen.findByRole("button", { name: /^cancel invite$/i }));

    await waitFor(() => {
      expect(screen.queryByText("dev@acmepay.in")).not.toBeInTheDocument();
    });
  });
});
