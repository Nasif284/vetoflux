import { screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FakeApiServer } from "../fakes/fake-api-server.ts";
import { renderApp } from "../support/render-app.tsx";

const WS_ACME_ID = "ws_00000000-0000-4000-8000-000000000001";
const WS_LABS_ID = "ws_00000000-0000-4000-8000-000000000002";

describe("onboarding: 2.1 Create workspace", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("W13: 2.1 refuses empty name and 2-char or uppercase slug before sending; VF_CONFLICT shows 'This URL is taken. Try another.' under slug and focuses it", async () => {
    const server = new FakeApiServer({ delayMs: 10 });
    vi.stubGlobal("fetch", server.fetch);

    const user = server.seedUser({ email: "arjun@acmepay.in", display_name: "Arjun Menon" });
    server.seedWorkspace({ id: WS_ACME_ID, slug: "acmepay", name: "Existing" });
    server.seedSession(user);

    const app = renderApp({ initialEntries: ["/new"] });
    const createButton = await screen.findByRole("button", { name: /create workspace/i });

    const beforePosts = server.requestCount("POST", "/api/v1/workspaces");
    await app.user.click(createButton);
    expect(server.requestCount("POST", "/api/v1/workspaces")).toBe(beforePosts);

    const nameInput = screen.getByLabelText(/workspace name/i);
    const slugInput = screen.getByLabelText(/workspace url/i);

    await app.user.type(nameInput, "Acme Pay");
    await app.user.clear(slugInput);
    await app.user.type(slugInput, "ab");
    await app.user.click(createButton);
    expect(server.requestCount("POST", "/api/v1/workspaces")).toBe(beforePosts);

    await app.user.clear(slugInput);
    await app.user.type(slugInput, "AcmePay");
    await app.user.click(createButton);
    expect(server.requestCount("POST", "/api/v1/workspaces")).toBe(beforePosts);

    await app.user.clear(slugInput);
    await app.user.type(slugInput, "acmepay");
    await app.user.click(createButton);

    expect(await screen.findByText(/this url is taken\. try another\./i)).toBeInTheDocument();
    expect(slugInput).toHaveFocus();
  });

  it("W14: 2.1 VF_RATE_LIMITED shows Blocked banner 'Too many requests' / 'Wait a few minutes, then try again.'", async () => {
    const server = new FakeApiServer({ delayMs: 10 });
    vi.stubGlobal("fetch", server.fetch);

    const user = server.seedUser({ email: "arjun@acmepay.in", display_name: "Arjun Menon" });
    server.seedSession(user);

    const app = renderApp({ initialEntries: ["/new"] });
    await app.user.type(await screen.findByLabelText(/workspace name/i), "Acme Pay");
    server.rateLimitNext(60);
    await app.user.click(screen.getByRole("button", { name: /create workspace/i }));

    expect(await screen.findByText(/too many requests/i)).toBeInTheDocument();
    expect(screen.getByText(/wait a few minutes, then try again\./i)).toBeInTheDocument();
  });

  it("W15: 2.1 fills slug from name until edited, shows URL in help text, and defaults time zone to browser's", async () => {
    const server = new FakeApiServer({ delayMs: 10 });
    vi.stubGlobal("fetch", server.fetch);

    const user = server.seedUser({ email: "arjun@acmepay.in", display_name: "Arjun Menon" });
    server.seedSession(user);

    const app = renderApp({ initialEntries: ["/new"] });
    const nameInput = await screen.findByLabelText(/workspace name/i);
    const slugInput = screen.getByLabelText(/workspace url/i);
    const tzSelect = screen.getByLabelText<HTMLSelectElement>(/time zone/i);

    const browserTz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const expectedTz = Intl.supportedValuesOf("timeZone").includes(browserTz) ? browserTz : "UTC";
    expect(tzSelect.value).toBe(expectedTz);

    await app.user.type(nameInput, "Acme Pay");
    expect(slugInput).toHaveValue("acme-pay");
    expect(screen.getByText(/\/w\/acme-pay/i)).toBeInTheDocument();

    await app.user.clear(slugInput);
    await app.user.type(slugInput, "custom-slug");
    await app.user.type(nameInput, " Corp");
    expect(slugInput).toHaveValue("custom-slug");
  });

  it("W16: 2.1 double click sends one request; Retry after network error reuses the Idempotency-Key", async () => {
    const server = new FakeApiServer({ delayMs: 200 });
    vi.stubGlobal("fetch", server.fetch);

    const user = server.seedUser({ email: "arjun@acmepay.in", display_name: "Arjun Menon" });
    server.seedSession(user);

    const app = renderApp({ initialEntries: ["/new"] });
    await app.user.type(await screen.findByLabelText(/workspace name/i), "Acme Pay");

    server.setUnreachable(true);
    const createButton = screen.getByRole("button", { name: /create workspace/i });
    await app.user.dblClick(createButton);

    expect(await screen.findByText(/can't reach vetoflux/i)).toBeInTheDocument();
    const postRequests1 = server.requests.filter(
      (req) => req.method === "POST" && req.path === "/api/v1/workspaces",
    );
    expect(postRequests1).toHaveLength(1);
    const firstKey = postRequests1[0]?.idempotencyKey;
    expect(firstKey).toBeTruthy();

    server.setUnreachable(false);
    await app.user.click(screen.getByRole("button", { name: /create workspace/i }));

    await waitFor(() => {
      const postRequests2 = server.requests.filter(
        (req) => req.method === "POST" && req.path === "/api/v1/workspaces",
      );
      expect(postRequests2).toHaveLength(2);
      expect(postRequests2[1]?.idempotencyKey).toBe(firstKey);
    });
  });

  it("W17: 2.1 success goes to /new/<slug>/invite, and the user is the workspace's owner", async () => {
    const server = new FakeApiServer({ delayMs: 10 });
    vi.stubGlobal("fetch", server.fetch);

    const user = server.seedUser({ email: "arjun@acmepay.in", display_name: "Arjun Menon" });
    server.seedSession(user);

    const app = renderApp({ initialEntries: ["/new"] });
    await app.user.type(await screen.findByLabelText(/workspace name/i), "Acme Pay");
    await app.user.click(screen.getByRole("button", { name: /create workspace/i }));

    expect(await screen.findByRole("heading", { name: /invite your team/i })).toBeInTheDocument();

    const meRes = await server.fetch("http://localhost:3000/api/v1/me", {
      headers: { Authorization: server.requests.find((r) => r.authorization !== null)?.authorization ?? "" },
    });
    const meJson = (await meRes.json()) as { data: { workspaces: Array<{ slug: string; role: string }> } };
    expect(meJson.data.workspaces).toContainEqual(
      expect.objectContaining({ slug: "acme-pay", role: "owner" }),
    );
  });

  it("W26: 2.1 opened from switcher shows Cancel and returns to ?from= or first workspace; user with no workspace never sees Cancel", async () => {
    const server = new FakeApiServer({ delayMs: 10 });
    vi.stubGlobal("fetch", server.fetch);

    const noWs = server.seedUser({ email: "new@acmepay.in", display_name: "New User" });
    server.seedSession(noWs);

    const app1 = renderApp({ initialEntries: ["/new?from=acme-pay"] });
    await screen.findByRole("heading", { name: /create your workspace/i });
    expect(screen.queryByRole("button", { name: /cancel/i })).not.toBeInTheDocument();
    app1.unmount();

    const withWs = server.seedUser({
      email: "arjun@acmepay.in",
      display_name: "Arjun Menon",
      workspaces: [
        { id: WS_ACME_ID, slug: "acme-pay", name: "Acme Pay", role: "owner" },
        { id: WS_LABS_ID, slug: "acme-labs", name: "Acme Labs", role: "viewer" },
      ],
    });
    server.seedSession(withWs);

    const app2 = renderApp({ initialEntries: ["/new?from=acme-labs"] });
    const cancelBtn = await screen.findByRole("button", { name: /cancel/i });
    await app2.user.click(cancelBtn);
    expect(await screen.findByRole("heading", { name: /^members$/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /acme labs/i })).toBeInTheDocument();
    app2.unmount();

    const app3 = renderApp({ initialEntries: ["/new?from=not-mine"] });
    await app3.user.click(await screen.findByRole("button", { name: /cancel/i }));
    expect(await screen.findByRole("heading", { name: /^members$/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /acme pay/i })).toBeInTheDocument();
  });

  it("W27: Sign out from 2.1 top bar signs out; a 503 shows 'Sign-out didn't finish' without leaving 2.1", async () => {
    const server = new FakeApiServer({ delayMs: 10 });
    vi.stubGlobal("fetch", server.fetch);

    const user = server.seedUser({ email: "arjun@acmepay.in", display_name: "Arjun Menon" });
    server.seedSession(user);

    const app = renderApp({ initialEntries: ["/new"] });
    const signOutBtn = await screen.findByRole("button", { name: /sign out/i });
    await waitFor(() => {
      expect(app.queryClient.getQueryData(["account", "me"])).toBeDefined();
    });

    server.failNextWith(503, "VF_DEPENDENCY_UNAVAILABLE", "req_logout_503_w27");
    await app.user.click(signOutBtn);

    expect(await screen.findByText(/sign-out didn't finish/i)).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /create your workspace/i })).toBeInTheDocument();

    await app.user.click(screen.getByRole("button", { name: /sign out/i }));
    await waitFor(() => {
      expect(screen.getByRole("heading", { name: /welcome back/i })).toBeInTheDocument();
    });
  });
});
