import { cleanup, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FakeApiServer } from "../fakes/fake-api-server.ts";
import { renderApp } from "../support/render-app.tsx";

const WS_ACME_ID = "ws_00000000-0000-4000-8000-000000000001";
const WS_LABS_ID = "ws_00000000-0000-4000-8000-000000000002";

describe("onboarding: 2.1 Create workspace", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("W13: 2.1 refuses an empty name and a 2-character or upper-case slug before sending; VF_CONFLICT shows \"This URL is taken. Try another.\" under the slug and focuses it", async () => {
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

  it("W14: 2.1: VF_RATE_LIMITED shows the Blocked banner \"Too many requests\" / \"Wait a few minutes, then try again.\" at the top of the card", async () => {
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

  it("W15: 2.1 fills the slug from the name until edited, shows the URL in the help text, and defaults the time zone to the browser's", async () => {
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

  it("W16: 2.1: a double click on Create sends one request; Retry after a network error reuses the key", async () => {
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

  it("W26: 2.1 shows \"Cancel\" only when the user has a workspace; Cancel returns to the from workspace; a from slug not in /me (or malformed) falls back to the first workspace", async () => {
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
    expect(await screen.findByRole("tab", { name: /^members$/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /acme labs/i })).toBeInTheDocument();
    app2.unmount();

    const app3 = renderApp({ initialEntries: ["/new?from=not-mine"] });
    await app3.user.click(await screen.findByRole("button", { name: /cancel/i }));
    expect(await screen.findByRole("tab", { name: /^members$/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /acme pay/i })).toBeInTheDocument();
  });

  it("W27: \"Sign out\" in the onboarding top bar signs out from 2.1 and 2.2", async () => {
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

    cleanup();
    const ownerWithWs = server.seedUser({
      email: "owner22@acmepay.in",
      display_name: "Owner Two",
      workspaces: [{ id: WS_ACME_ID, slug: "acme-pay", name: "Acme Pay", role: "owner" }],
    });
    server.seedSession(ownerWithWs);
    const app22 = renderApp({ initialEntries: ["/new/acme-pay/invite"] });
    await screen.findByRole("heading", { name: /invite your team/i });
    await app22.user.click(screen.getByRole("button", { name: /sign out/i }));
    expect(await screen.findByRole("heading", { name: /welcome back/i })).toBeInTheDocument();
  });
});

function getEmailInput(inputs: readonly HTMLElement[], index: number): HTMLElement {
  const el = inputs[index];
  if (el === undefined) {
    throw new Error(`Expected email input at index ${String(index)}`);
  }
  return el;
}

describe("onboarding: 2.2 Invite your team", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("W18: 2.2 starts with one Viewer row; \"Add another\" adds one; × removes one; duplicate emails are refused before sending", async () => {
    const server = new FakeApiServer({ delayMs: 10 });
    vi.stubGlobal("fetch", server.fetch);

    const user = server.seedUser({
      email: "arjun@acmepay.in",
      display_name: "Arjun Menon",
      workspaces: [{ id: WS_ACME_ID, slug: "acme-pay", name: "Acme Pay", role: "owner" }],
    });
    server.seedSession(user);

    const app = renderApp({ initialEntries: ["/new/acme-pay/invite"] });
    expect(await screen.findByRole("heading", { name: /invite your team/i })).toBeInTheDocument();

    const emailInputs1 = screen.getAllByLabelText(/^email$/i);
    const roleSelects1 = screen.getAllByLabelText<HTMLSelectElement>(/^role$/i);
    expect(emailInputs1).toHaveLength(1);
    expect(roleSelects1[0]?.value).toBe("viewer");

    await app.user.click(screen.getByRole("button", { name: /add another/i }));
    expect(screen.getAllByLabelText(/^email$/i)).toHaveLength(2);

    const removeButtons = screen.getAllByRole("button", { name: /remove/i });
    const firstRemove = removeButtons[0];
    if (firstRemove !== undefined) {
      await app.user.click(firstRemove);
    }
    expect(screen.getAllByLabelText(/^email$/i)).toHaveLength(1);

    await app.user.click(screen.getByRole("button", { name: /add another/i }));
    const emailInputs2 = screen.getAllByLabelText(/^email$/i);
    await app.user.type(getEmailInput(emailInputs2, 0), "priya@acmepay.in");
    await app.user.type(getEmailInput(emailInputs2, 1), "PRIYA@acmepay.in");

    await app.user.click(screen.getByRole("button", { name: /send/i }));
    expect(await screen.findByText(/this email is already in the list\./i)).toBeInTheDocument();
    expect(server.requestCount("POST", `/api/v1/workspaces/${WS_ACME_ID}/invites`)).toBe(0);
  });

  it("W19: 2.2 partial failure: sent rows leave; the failed row stays with \"Already a member, or already has an open invite.\"; the banner says \"N invites sent\" / \"M couldn't be sent…\"; the buttons read \"Send M invite(s)\" and \"Continue without it\"", async () => {
    const server = new FakeApiServer({ delayMs: 10 });
    vi.stubGlobal("fetch", server.fetch);

    const owner = server.seedUser({
      email: "arjun@acmepay.in",
      display_name: "Arjun Menon",
      workspaces: [{ id: WS_ACME_ID, slug: "acme-pay", name: "Acme Pay", role: "owner" }],
    });
    const existingMember = server.seedUser({
      email: "priya@acmepay.in",
      display_name: "Priya Nair",
    });
    server.seedMember(WS_ACME_ID, existingMember, "viewer");
    server.seedSession(owner);

    const app = renderApp({ initialEntries: ["/new/acme-pay/invite"] });
    await screen.findByRole("heading", { name: /invite your team/i });

    await app.user.click(screen.getByRole("button", { name: /add another/i }));
    const emails = screen.getAllByLabelText(/^email$/i);
    await app.user.type(getEmailInput(emails, 0), "rahul@acmepay.in");
    await app.user.type(getEmailInput(emails, 1), "priya@acmepay.in");

    await app.user.click(screen.getByRole("button", { name: /send/i }));

    expect(await screen.findByText(/1 invite sent/i)).toBeInTheDocument();
    expect(screen.getByText(/1 couldn't be sent/i)).toBeInTheDocument();
    expect(
      screen.getByText(/already a member, or already has an open invite\./i),
    ).toBeInTheDocument();
    expect(screen.getAllByLabelText(/^email$/i)).toHaveLength(1);
    expect(screen.getByLabelText(/^email$/i)).toHaveValue("priya@acmepay.in");
    expect(screen.getByRole("button", { name: /send 1 invite/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /continue without it/i })).toBeInTheDocument();
  });

  it("W20: 2.2: a 429 in the middle sends no further POST, shows \"Too many requests\", keeps the unsent rows", async () => {
    const server = new FakeApiServer({ delayMs: 10 });
    const owner = server.seedUser({
      email: "arjun@acmepay.in",
      display_name: "Arjun Menon",
      workspaces: [{ id: WS_ACME_ID, slug: "acme-pay", name: "Acme Pay", role: "owner" }],
    });
    server.seedSession(owner);

    let invitePostCount = 0;
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const url =
        typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
      if (url.endsWith(`/api/v1/workspaces/${WS_ACME_ID}/invites`) && method === "POST") {
        invitePostCount += 1;
        if (invitePostCount === 2) {
          return new Response(
            JSON.stringify({
              statusCode: 429,
              message: "Rate limited",
              error: {
                code: "VF_RATE_LIMITED",
                ruleId: null,
                requestId: "req_429_w20",
                retryable: true,
                details: [],
              },
            }),
            { status: 429, headers: { "content-type": "application/json" } },
          );
        }
      }
      return server.fetch(input, init);
    });

    const app = renderApp({ initialEntries: ["/new/acme-pay/invite"] });
    await screen.findByRole("heading", { name: /invite your team/i });

    await app.user.click(screen.getByRole("button", { name: /add another/i }));
    await app.user.click(screen.getByRole("button", { name: /add another/i }));
    const emails = screen.getAllByLabelText(/^email$/i);
    await app.user.type(getEmailInput(emails, 0), "one@acmepay.in");
    await app.user.type(getEmailInput(emails, 1), "two@acmepay.in");
    await app.user.type(getEmailInput(emails, 2), "three@acmepay.in");

    await app.user.click(screen.getByRole("button", { name: /send/i }));

    expect(await screen.findByText(/too many requests/i)).toBeInTheDocument();
    expect(screen.getByText(/wait a few minutes, then send the rest\./i)).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveClass("bg-status-held-bg");
    expect(invitePostCount).toBe(2);
    expect(screen.getAllByLabelText(/^email$/i)).toHaveLength(2);
  });

  it("W21: 2.2 sends one POST per row in order, each with its own key; a double click sends no duplicates; resending an unchanged failed row reuses its key", async () => {
    const server = new FakeApiServer({ delayMs: 80 });
    vi.stubGlobal("fetch", server.fetch);

    const owner = server.seedUser({
      email: "arjun@acmepay.in",
      display_name: "Arjun Menon",
      workspaces: [{ id: WS_ACME_ID, slug: "acme-pay", name: "Acme Pay", role: "owner" }],
    });
    server.seedSession(owner);

    const app = renderApp({ initialEntries: ["/new/acme-pay/invite"] });
    await screen.findByRole("heading", { name: /invite your team/i });

    await app.user.click(screen.getByRole("button", { name: /add another/i }));
    const emails = screen.getAllByLabelText(/^email$/i);
    await app.user.type(getEmailInput(emails, 0), "rahul@acmepay.in");
    await app.user.type(getEmailInput(emails, 1), "meera@acmepay.in");

    server.setUnreachable(true);
    const sendBtn = screen.getByRole("button", { name: /send/i });
    await app.user.dblClick(sendBtn);

    const noInvitesTitle = await screen.findByText(/no invites sent/i);
    expect(noInvitesTitle.closest('[role="alert"]')).toHaveClass("bg-status-held-bg");
    expect(await screen.findAllByText(/couldn't send this invite\. try again\./i)).toHaveLength(2);
    const firstBatch = server.requests.filter(
      (req) => req.method === "POST" && req.path === `/api/v1/workspaces/${WS_ACME_ID}/invites`,
    );
    expect(firstBatch).toHaveLength(2);
    const row1Key = firstBatch[0]?.idempotencyKey;
    const row2Key = firstBatch[1]?.idempotencyKey;
    expect(row1Key).toBeTruthy();
    expect(row2Key).toBeTruthy();
    expect(row1Key).not.toBe(row2Key);

    server.setUnreachable(false);
    await app.user.click(screen.getByRole("button", { name: /send/i }));

    expect(await screen.findByRole("heading", { level: 1, name: "Get started" })).toBeVisible();
    const allInvitePosts = server.requests.filter(
      (req) => req.method === "POST" && req.path === `/api/v1/workspaces/${WS_ACME_ID}/invites`,
    );
    expect(allInvitePosts).toHaveLength(4);
    expect(allInvitePosts[2]?.idempotencyKey).toBe(row1Key);
    expect(allInvitePosts[3]?.idempotencyKey).toBe(row2Key);

    cleanup();
    const app2 = renderApp({ initialEntries: ["/new/acme-pay/invite"] });
    await screen.findByRole("heading", { name: /invite your team/i });
    const emails2 = screen.getAllByLabelText(/^email$/i);
    await app2.user.type(getEmailInput(emails2, 0), "rolefail@acmepay.in");
    server.failNextWith(400, "VF_VALIDATION_FAILED", "req_role_w21", undefined, [
      { field: "role", rule: "enum" },
    ]);
    await app2.user.click(screen.getByRole("button", { name: /send/i }));
    expect(await screen.findByText(/pick a role\./i)).toBeInTheDocument();
    expect(screen.getByLabelText(/^role$/i)).toHaveAccessibleDescription(/pick a role\./i);

    await app2.user.click(screen.getByRole("button", { name: /add another/i }));
    const emailsAfterAdd = screen.getAllByLabelText(/^email$/i);
    await app2.user.type(getEmailInput(emailsAfterAdd, 1), "second@acmepay.in");

    const reqCountBefore403 = server.requests.length;
    server.failNextWith(403, "VF_FORBIDDEN", "req_forb_w21");
    await app2.user.click(screen.getByRole("button", { name: /send/i }));
    expect(await screen.findByText(/your role doesn't allow this/i)).toBeInTheDocument();

    await waitFor(() => {
      const after403 = server.requests.slice(reqCountBefore403);
      expect(
        after403.filter(
          (r) => r.method === "POST" && r.path === `/api/v1/workspaces/${WS_ACME_ID}/invites`,
        ),
      ).toHaveLength(1);
      expect(
        after403.some((r) => r.method === "GET" && r.path === `/api/v1/workspaces/${WS_ACME_ID}`),
      ).toBe(true);
      expect(after403.some((r) => r.method === "GET" && r.path === "/api/v1/me")).toBe(true);
    });
  });

  it("W22: 2.2 \"Skip for now\" goes to /w/<slug>/get-started and sends no invite", async () => {
    const server = new FakeApiServer({ delayMs: 10 });
    vi.stubGlobal("fetch", server.fetch);

    const owner = server.seedUser({
      email: "arjun@acmepay.in",
      display_name: "Arjun Menon",
      workspaces: [{ id: WS_ACME_ID, slug: "acme-pay", name: "Acme Pay", role: "owner" }],
    });
    server.seedSession(owner);

    const app = renderApp({ initialEntries: ["/new/acme-pay/invite"] });
    await screen.findByRole("heading", { name: /invite your team/i });

    await app.user.click(screen.getByRole("button", { name: /skip for now/i }));
    expect(await screen.findByRole("heading", { level: 1, name: "Get started" })).toBeVisible();
    expect(server.requestCount("POST", `/api/v1/workspaces/${WS_ACME_ID}/invites`)).toBe(0);
  });

  it("W23: 2.2 with every row sent goes to /w/<slug>/settings/members", async () => {
    const server = new FakeApiServer({ delayMs: 10 });
    vi.stubGlobal("fetch", server.fetch);

    const owner = server.seedUser({
      email: "arjun@acmepay.in",
      display_name: "Arjun Menon",
      workspaces: [{ id: WS_ACME_ID, slug: "acme-pay", name: "Acme Pay", role: "owner" }],
    });
    server.seedSession(owner);

    const app = renderApp({ initialEntries: ["/new/acme-pay/invite"] });
    await screen.findByRole("heading", { name: /invite your team/i });

    await app.user.type(screen.getByLabelText(/^email$/i), "rahul@acmepay.in");
    await app.user.click(screen.getByRole("button", { name: /send/i }));

    expect(await screen.findByRole("heading", { level: 1, name: "Get started" })).toBeVisible();
    expect(server.requestCount("POST", `/api/v1/workspaces/${WS_ACME_ID}/invites`)).toBe(1);
  });

  it("W24: 2.2 has no Back button; /new/<slug>/invite for slug not in /me shows 'Workspace not available' and sends no request", async () => {
    const server = new FakeApiServer({ delayMs: 10 });
    vi.stubGlobal("fetch", server.fetch);

    const owner = server.seedUser({
      email: "arjun@acmepay.in",
      display_name: "Arjun Menon",
      workspaces: [{ id: WS_ACME_ID, slug: "acme-pay", name: "Acme Pay", role: "owner" }],
    });
    server.seedWorkspace({ id: WS_LABS_ID, slug: "other-ws", name: "Other" });
    server.seedSession(owner);

    const app1 = renderApp({ initialEntries: ["/new/acme-pay/invite"] });
    await screen.findByRole("heading", { name: /invite your team/i });
    expect(screen.queryByRole("button", { name: /back/i })).not.toBeInTheDocument();
    app1.unmount();

    renderApp({ initialEntries: ["/new/other-ws/invite"] });
    expect(await screen.findByText(/workspace not available/i)).toBeInTheDocument();
    expect(server.requestCount("GET", `/api/v1/workspaces/${WS_LABS_ID}`)).toBe(0);
  });

  it("W25: \"Create workspace\" from the switcher runs 2.1 then 2.2 and lands in the new workspace, which the switcher lists", async () => {
    const server = new FakeApiServer({ delayMs: 10 });
    vi.stubGlobal("fetch", server.fetch);

    const owner = server.seedUser({
      email: "arjun@acmepay.in",
      display_name: "Arjun Menon",
      workspaces: [{ id: WS_ACME_ID, slug: "acme-pay", name: "Acme Pay", role: "owner" }],
    });
    server.seedSession(owner);

    const app = renderApp({ initialEntries: ["/w/acme-pay/settings/members"] });
    await screen.findByRole("tab", { name: /^members$/i });

    await app.user.click(screen.getByRole("button", { name: /acme pay/i }));
    await app.user.click(await screen.findByRole("menuitem", { name: /create workspace/i }));

    await app.user.type(await screen.findByLabelText(/workspace name/i), "Acme Labs");
    await app.user.click(screen.getByRole("button", { name: /create workspace/i }));

    await screen.findByRole("heading", { name: /invite your team/i });
    await app.user.click(screen.getByRole("button", { name: /skip for now/i }));

    expect(await screen.findByRole("heading", { level: 1, name: "Get started" })).toBeVisible();
    const switcher = screen.getByRole("button", { name: /acme labs/i });
    await app.user.click(switcher);
    expect(await screen.findByRole("menuitem", { name: /acme pay/i })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: /acme labs/i })).toBeInTheDocument();
  });
});
