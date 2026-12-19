import { screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FakeApiServer } from "../fakes/fake-api-server.ts";
import { renderApp } from "../support/render-app.tsx";

const WS_ACME_ID = "ws_00000000-0000-4000-8000-000000000001";

describe("settings: role-based UI", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("W29: an admin sees plain text on owner rows and is never offered Owner", async () => {
    const server = new FakeApiServer({ delayMs: 10 });
    vi.stubGlobal("fetch", server.fetch);

    server.seedUser({
      email: "arjun@acmepay.in",
      display_name: "Arjun Menon",
      workspaces: [{ id: WS_ACME_ID, slug: "acme-pay", name: "Acme Pay", role: "owner" }],
    });
    const admin = server.seedUser({
      email: "rahul@acmepay.in",
      display_name: "Rahul Dev",
    });
    const viewer = server.seedUser({
      email: "meera@acmepay.in",
      display_name: "Meera Nair",
    });
    server.seedMember(WS_ACME_ID, admin, "admin");
    server.seedMember(WS_ACME_ID, viewer, "viewer");
    server.seedSession(admin);

    renderApp({ initialEntries: ["/w/acme-pay/settings/members"] });

    expect(await screen.findByText(/arjun menon/i)).toBeInTheDocument();
    expect(screen.queryByLabelText(/role for arjun menon/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/role for rahul dev/i)).not.toBeInTheDocument();

    const meeraSelect = screen.getByLabelText<HTMLSelectElement>(/role for meera nair/i);
    const optionValues = Array.from(meeraSelect.options).map((o) => o.value);
    expect(optionValues).toEqual(["admin", "approver", "viewer"]);
  });

  it("W30: an owner is offered all four roles; on their own row everyone sees plain text", async () => {
    const server = new FakeApiServer({ delayMs: 10 });
    vi.stubGlobal("fetch", server.fetch);

    const owner = server.seedUser({
      email: "arjun@acmepay.in",
      display_name: "Arjun Menon",
      workspaces: [{ id: WS_ACME_ID, slug: "acme-pay", name: "Acme Pay", role: "owner" }],
    });
    const viewer = server.seedUser({
      email: "meera@acmepay.in",
      display_name: "Meera Nair",
    });
    server.seedMember(WS_ACME_ID, viewer, "viewer");
    server.seedSession(owner);

    renderApp({ initialEntries: ["/w/acme-pay/settings/members"] });

    expect(await screen.findByText(/arjun menon \(you\)/i)).toBeInTheDocument();
    expect(screen.queryByLabelText(/role for arjun menon/i)).not.toBeInTheDocument();

    const meeraSelect = screen.getByLabelText<HTMLSelectElement>(/role for meera nair/i);
    const optionValues = Array.from(meeraSelect.options).map((o) => o.value);
    expect(optionValues).toEqual(["owner", "admin", "approver", "viewer"]);
  });

  it("W31: a 403 on an action the UI offered shows 'Your role doesn't allow this', re-reads the role, and controls disappear", async () => {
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

    // Demote rahul on the server meanwhile so PATCH returns 403 and re-reading /workspaces/{id} returns viewer
    rahulMember.role = "viewer";

    await app.user.selectOptions(meeraSelect, "approver");
    await app.user.click(await screen.findByRole("button", { name: /change role/i }));

    expect(await screen.findByText(/your role doesn't allow this/i)).toBeInTheDocument();
    expect(
      screen.getByText(/your role may have changed\. the page now shows what you can do\./i),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.queryByLabelText(/role for meera nair/i)).not.toBeInTheDocument();
    });
  });

  it("W28: a viewer and an approver see plain role text, no Remove, no Invite teammate, no Pending invites, and never call GET /invites", async () => {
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
    const meera = server.seedUser({
      email: "meera@acmepay.in",
      display_name: "Meera Nair",
    });
    server.seedMember(WS_ACME_ID, priya, "approver");
    server.seedMember(WS_ACME_ID, meera, "viewer");
    server.seedInvite(WS_ACME_ID, { email: "kiran@acmepay.in", role: "viewer", createdBy: owner.id });

    for (const actor of [meera, priya]) {
      const beforeCount = server.requests.length;
      server.seedSession(actor);

      const app = renderApp({ initialEntries: ["/w/acme-pay/settings/members"] });
      expect(await screen.findByText(/arjun@acmepay\.in/i)).toBeInTheDocument();

      expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /remove/i })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /invite teammate/i })).not.toBeInTheDocument();
      expect(screen.queryByText(/pending invites/i)).not.toBeInTheDocument();

      const inviteReqs = server.requests
        .slice(beforeCount)
        .filter((r) => r.path.includes("/invites"));
      expect(inviteReqs).toHaveLength(0);
      app.unmount();
    }
  });
});
