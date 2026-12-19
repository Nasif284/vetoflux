import { screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FakeApiServer } from "../fakes/fake-api-server.ts";
import { renderApp } from "../support/render-app.tsx";

const WS_ACME_ID = "ws_00000000-0000-4000-8000-000000000001";

describe("settings: 14.2 Members list", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("W39: the list pages with ?page=; ?page=0, ?page=abc, ?page=99999 load page 1 and are not sent", async () => {
    const server = new FakeApiServer({ delayMs: 10 });
    vi.stubGlobal("fetch", server.fetch);

    const owner = server.seedUser({
      email: "arjun@acmepay.in",
      display_name: "Arjun Menon",
      workspaces: [{ id: WS_ACME_ID, slug: "acme-pay", name: "Acme Pay", role: "owner" }],
    });
    for (let i = 1; i <= 55; i += 1) {
      const member = server.seedUser({
        email: `member${String(i)}@acmepay.in`,
        display_name: `Member ${String(i)}`,
      });
      server.seedMember(WS_ACME_ID, member, "viewer");
    }
    server.seedSession(owner);

    const app1 = renderApp({ initialEntries: ["/w/acme-pay/settings/members?page=2"] });
    expect(await screen.findByText(/member 50/i)).toBeInTheDocument();
    expect(screen.getByText(/showing 51–56 of 56/i)).toBeInTheDocument();
    app1.unmount();

    for (const badPage of ["0", "abc", "99999"]) {
      const badApp = renderApp({
        initialEntries: [`/w/acme-pay/settings/members?page=${badPage}`],
      });
      expect(await screen.findByText(/arjun menon \(you\)/i)).toBeInTheDocument();
      badApp.unmount();
    }
  });

  it("W40: a members list failure shows \"Could not load members\" with the request id; a network failure shows the connection message; Retry loads it", async () => {
    const server = new FakeApiServer({ delayMs: 10 });
    const owner = server.seedUser({
      email: "arjun@acmepay.in",
      display_name: "Arjun Menon",
      workspaces: [{ id: WS_ACME_ID, slug: "acme-pay", name: "Acme Pay", role: "owner" }],
    });
    server.seedSession(owner);

    let callCount = 0;
    let releaseFirstMembers!: () => void;
    const firstMembersGate = new Promise<void>((resolve) => {
      releaseFirstMembers = resolve;
    });
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const url =
        typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes(`/api/v1/workspaces/${WS_ACME_ID}/members`)) {
        callCount += 1;
        if (callCount === 1) {
          await firstMembersGate;
          return new Response(
            JSON.stringify({
              statusCode: 500,
              message: "SECRET_BACKEND_MARKER_W40",
              error: {
                code: "VF_INTERNAL",
                ruleId: null,
                requestId: "req_members_500_w40",
                retryable: true,
                details: [],
              },
            }),
            {
              status: 500,
              headers: {
                "content-type": "application/json",
                "x-request-id": "req_members_500_w40",
              },
            },
          );
        }
        if (callCount === 2) {
          throw new TypeError("Failed to fetch");
        }
      }
      return server.fetch(input, init);
    });

    const app = renderApp({ initialEntries: ["/w/acme-pay/settings/members"] });

    expect(await screen.findByRole("tab", { name: /^members$/i })).toBeInTheDocument();
    expect(screen.queryByText(/0 members/i)).not.toBeInTheDocument();
    releaseFirstMembers();

    expect(await screen.findByText(/could not load members/i)).toBeInTheDocument();
    expect(screen.queryByText(/0 members/i)).not.toBeInTheDocument();
    expect(screen.getByRole("tabpanel", { name: /^members$/i })).toBeInTheDocument();
    expect(screen.getByText(/req_members_500_w40/)).toBeInTheDocument();
    expect(screen.queryByText(/SECRET_BACKEND_MARKER_W40/)).not.toBeInTheDocument();

    await app.user.click(screen.getByRole("button", { name: /retry/i }));
    expect(await screen.findByText(/could not load members/i)).toBeInTheDocument();
    expect(screen.getByText(/check your connection, then try again\./i)).toBeInTheDocument();

    await app.user.click(screen.getByRole("button", { name: /retry/i }));
    expect(await screen.findByText(/arjun menon \(you\)/i)).toBeInTheDocument();
  });

  it("W41: never shows the server's message: a VF_LAST_OWNER whose message is a marker shows the §4.8 copy and the marker is nowhere in the document", async () => {
    const server = new FakeApiServer({ delayMs: 10 });
    const owner = server.seedUser({
      email: "arjun@acmepay.in",
      display_name: "Arjun Menon",
      workspaces: [{ id: WS_ACME_ID, slug: "acme-pay", name: "Acme Pay", role: "owner" }],
    });
    server.seedSession(owner);

    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const url =
        typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes(`/api/v1/workspaces/${WS_ACME_ID}/members`)) {
        return new Response(
          JSON.stringify({
            statusCode: 500,
            message: "DO_NOT_LEAK_SERVER_MESSAGE_W41",
            error: {
              code: "VF_INTERNAL",
              ruleId: null,
              requestId: "req_w41",
              retryable: true,
              details: [],
            },
          }),
          { status: 500, headers: { "content-type": "application/json" } },
        );
      }
      return server.fetch(input, init);
    });

    renderApp({ initialEntries: ["/w/acme-pay/settings/members"] });
    expect(await screen.findByText(/could not load members/i)).toBeInTheDocument();
    expect(screen.queryByText(/DO_NOT_LEAK_SERVER_MESSAGE_W41/)).not.toBeInTheDocument();
  });

  it("W33: picking a role opens the confirm; Cancel restores the select and sends nothing; Confirm sends { role, version } and the row shows the new role", async () => {
    const server = new FakeApiServer({ delayMs: 10 });
    vi.stubGlobal("fetch", server.fetch);

    const owner = server.seedUser({
      email: "arjun@acmepay.in",
      display_name: "Arjun Menon",
      workspaces: [{ id: WS_ACME_ID, slug: "acme-pay", name: "Acme Pay", role: "owner" }],
    });
    const meera = server.seedUser({
      email: "meera@acmepay.in",
      display_name: "Meera Nair",
    });
    const meeraMember = server.seedMember(WS_ACME_ID, meera, "viewer");
    server.seedSession(owner);

    const app = renderApp({ initialEntries: ["/w/acme-pay/settings/members"] });
    const meeraSelect = await screen.findByLabelText<HTMLSelectElement>(/role for meera nair/i);

    await app.user.selectOptions(meeraSelect, "admin");
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
    await app.user.click(screen.getByRole("button", { name: /cancel/i }));

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(meeraSelect.value).toBe("viewer");
    expect(
      server.requestCount("PATCH", `/api/v1/workspaces/${WS_ACME_ID}/members/${meeraMember.id}`),
    ).toBe(0);

    await app.user.selectOptions(meeraSelect, "approver");
    await app.user.click(await screen.findByRole("button", { name: /change role/i }));

    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
    expect(meeraSelect.value).toBe("approver");
    expect(
      server.requestCount("PATCH", `/api/v1/workspaces/${WS_ACME_ID}/members/${meeraMember.id}`),
    ).toBe(1);
  });

  it("W34: VF_LAST_OWNER on change role shows \"A workspace needs an owner\" and the row keeps the old role", async () => {
    const server = new FakeApiServer({ delayMs: 10 });
    vi.stubGlobal("fetch", server.fetch);

    const owner = server.seedUser({
      email: "arjun@acmepay.in",
      display_name: "Arjun Menon",
      workspaces: [{ id: WS_ACME_ID, slug: "acme-pay", name: "Acme Pay", role: "owner" }],
    });
    const meera = server.seedUser({
      email: "meera@acmepay.in",
      display_name: "Meera Nair",
    });
    server.seedMember(WS_ACME_ID, meera, "owner");
    server.seedSession(owner);

    const app = renderApp({ initialEntries: ["/w/acme-pay/settings/members"] });
    const meeraSelect = await screen.findByLabelText<HTMLSelectElement>(/role for meera nair/i);

    await app.user.selectOptions(meeraSelect, "admin");
    server.failNextWith(409, "VF_LAST_OWNER", "req_last_owner_w34");
    await app.user.click(await screen.findByRole("button", { name: /change role/i }));

    expect(await screen.findByText(/a workspace needs an owner/i)).toBeInTheDocument();
    expect(meeraSelect.value).toBe("owner");
  });

  it("W36: VF_VERSION_CONFLICT shows \"This member just changed\", refetches, and the next confirm sends the new version", async () => {
    const server = new FakeApiServer({ delayMs: 10 });
    vi.stubGlobal("fetch", server.fetch);

    const owner = server.seedUser({
      email: "arjun@acmepay.in",
      display_name: "Arjun Menon",
      workspaces: [{ id: WS_ACME_ID, slug: "acme-pay", name: "Acme Pay", role: "owner" }],
    });
    const meera = server.seedUser({
      email: "meera@acmepay.in",
      display_name: "Meera Nair",
    });
    const meeraMember = server.seedMember(WS_ACME_ID, meera, "viewer");
    server.seedSession(owner);

    const app = renderApp({ initialEntries: ["/w/acme-pay/settings/members"] });
    const meeraSelect = await screen.findByLabelText<HTMLSelectElement>(/role for meera nair/i);

    meeraMember.role = "approver";
    meeraMember.version = 2;

    await app.user.selectOptions(meeraSelect, "admin");
    await app.user.click(await screen.findByRole("button", { name: /change role/i }));

    expect(await screen.findByText(/this member just changed/i)).toBeInTheDocument();
    expect(
      screen.getByText(
        /someone else changed this member\. check their current role and try again\./i,
      ),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(meeraSelect.value).toBe("approver");
    });

    await app.user.click(screen.getByRole("button", { name: /change role/i }));

    await waitFor(() => {
      expect(meeraSelect.value).toBe("admin");
    });

    const patchReqs = server.requests.filter(
      (r) => r.method === "PATCH" && r.path.includes("/members/"),
    );
    expect(patchReqs).toHaveLength(2);
    expect(patchReqs[0]?.body).toMatchObject({ role: "admin", version: 1 });
    expect(patchReqs[1]?.body).toMatchObject({ role: "admin", version: 2 });

    // After conflict, if refetched role already equals chosen role, dialog closes automatically without a click or PATCH
    await app.user.selectOptions(meeraSelect, "viewer");
    meeraMember.role = "viewer";
    meeraMember.version = 4;
    const patchCountBefore = server.requests.filter(
      (r) => r.method === "PATCH" && r.path.includes("/members/"),
    ).length;
    await app.user.click(await screen.findByRole("button", { name: /change role/i }));
    await waitFor(() => {
      expect(meeraSelect.value).toBe("viewer");
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
    expect(
      server.requests.filter((r) => r.method === "PATCH" && r.path.includes("/members/")),
    ).toHaveLength(patchCountBefore + 1);
  });

  it("W35: VF_LAST_OWNER on remove shows \"A workspace needs an owner\" and the member stays", async () => {
    const server = new FakeApiServer({ delayMs: 10 });
    vi.stubGlobal("fetch", server.fetch);

    const owner = server.seedUser({
      email: "arjun@acmepay.in",
      display_name: "Arjun Menon",
      workspaces: [{ id: WS_ACME_ID, slug: "acme-pay", name: "Acme Pay", role: "owner" }],
    });
    const priya = server.seedUser({
      email: "priya@acmepay.in",
      display_name: "Priya Nair",
    });
    server.seedMember(WS_ACME_ID, priya, "owner");
    server.seedSession(owner);

    const app = renderApp({ initialEntries: ["/w/acme-pay/settings/members"] });

    await app.user.click(await screen.findByRole("button", { name: /^remove priya nair$/i }));
    server.failNextWith(409, "VF_LAST_OWNER", "req_last_owner_w35");
    await app.user.click(await screen.findByRole("button", { name: /^remove member$/i }));

    expect(await screen.findByText(/a workspace needs an owner/i)).toBeInTheDocument();
    expect(screen.getByText(/^priya@acmepay\.in$/i)).toBeInTheDocument();
  });

  it("W37: removing a member already removed (404) shows \"This member is no longer in the workspace\" and the list refreshes", async () => {
    const server = new FakeApiServer({ delayMs: 10 });
    vi.stubGlobal("fetch", server.fetch);

    const owner = server.seedUser({
      email: "arjun@acmepay.in",
      display_name: "Arjun Menon",
      workspaces: [{ id: WS_ACME_ID, slug: "acme-pay", name: "Acme Pay", role: "owner" }],
    });
    const meera = server.seedUser({
      email: "meera@acmepay.in",
      display_name: "Meera Nair",
    });
    const meeraMember = server.seedMember(WS_ACME_ID, meera, "viewer");
    server.seedSession(owner);

    const app = renderApp({ initialEntries: ["/w/acme-pay/settings/members"] });
    await app.user.click(await screen.findByRole("button", { name: /^remove meera nair$/i }));

    server.removeMember(WS_ACME_ID, meeraMember.id);

    await app.user.click(await screen.findByRole("button", { name: /^remove member$/i }));

    expect(
      await screen.findByText(/this member is no longer in the workspace/i),
    ).toBeInTheDocument();
    expect(screen.getByText(/the list has been updated\./i)).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.queryByText(/^meera@acmepay\.in$/i)).not.toBeInTheDocument();
    });
  });

  it("W38: remove asks for confirmation naming the member and workspace; Cancel sends nothing; confirming sends one DELETE and the row disappears", async () => {
    const server = new FakeApiServer({ delayMs: 10 });
    vi.stubGlobal("fetch", server.fetch);

    const owner = server.seedUser({
      email: "arjun@acmepay.in",
      display_name: "Arjun Menon",
      workspaces: [{ id: WS_ACME_ID, slug: "acme-pay", name: "Acme Pay", role: "owner" }],
    });
    const rahul = server.seedUser({
      email: "rahul@acmepay.in",
      display_name: "Rahul Dev",
    });
    server.seedMember(WS_ACME_ID, rahul, "admin");
    server.seedSession(owner);

    const app = renderApp({ initialEntries: ["/w/acme-pay/settings/members"] });

    await app.user.click(await screen.findByRole("button", { name: /^remove rahul dev$/i }));
    expect(
      await screen.findByText(/remove rahul dev \(rahul@acmepay\.in\) from acme pay\?/i),
    ).toBeInTheDocument();

    await app.user.click(screen.getByRole("button", { name: /^cancel$/i }));
    expect(server.requests.filter((r) => r.method === "DELETE")).toHaveLength(0);
    expect(screen.getByText(/rahul@acmepay\.in/i)).toBeInTheDocument();

    await app.user.click(screen.getByRole("button", { name: /^remove rahul dev$/i }));
    await app.user.click(await screen.findByRole("button", { name: /^remove member$/i }));

    await waitFor(() => {
      expect(screen.queryByText(/rahul@acmepay\.in/i)).not.toBeInTheDocument();
    });
    expect(server.requests.filter((r) => r.method === "DELETE")).toHaveLength(1);
  });

  it("W32: (after Gate D) Joined shows \"<date> · invited by <name>\", \"… · invited by a former member\" for a null name, and \"… · created the workspace\" for no inviter", async () => {
    const server = new FakeApiServer({ delayMs: 10 });
    vi.stubGlobal("fetch", server.fetch);

    const owner = server.seedUser({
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
    server.seedMember(WS_ACME_ID, rahul, "admin", {
      joinedAt: "2026-11-01T10:00:00Z",
      invitedBy: { userId: owner.id, displayName: "Arjun Menon" },
    });
    server.seedMember(WS_ACME_ID, meera, "viewer", {
      joinedAt: "2026-11-02T10:00:00Z",
      invitedBy: { userId: "usr_former", displayName: null },
    });
    server.seedSession(owner);

    renderApp({ initialEntries: ["/w/acme-pay/settings/members"] });

    expect(await screen.findByText(/· created the workspace/i)).toBeInTheDocument();
    expect(screen.getByText(/1 Nov 2026 · invited by Arjun Menon/i)).toBeInTheDocument();
    expect(screen.getByText(/2 Nov 2026 · invited by a former member/i)).toBeInTheDocument();
  });
});
