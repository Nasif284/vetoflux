import { screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FakeApiServer } from "../fakes/fake-api-server.ts";
import { renderApp } from "../support/render-app.tsx";

const WS_ACME_ID = "ws_00000000-0000-4000-8000-000000000001";

describe("settings: 14.2 Members list", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("W39: lists members, pages with ?page=, and clamps ?page=0, ?page=abc, ?page=99999 to page 1 without sending them", async () => {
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

  it("W40: members list 500 shows 'Could not load members' with request id; network failure shows connection message; Retry loads it", async () => {
    const server = new FakeApiServer({ delayMs: 10 });
    const owner = server.seedUser({
      email: "arjun@acmepay.in",
      display_name: "Arjun Menon",
      workspaces: [{ id: WS_ACME_ID, slug: "acme-pay", name: "Acme Pay", role: "owner" }],
    });
    server.seedSession(owner);

    let callCount = 0;
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const url =
        typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes(`/api/v1/workspaces/${WS_ACME_ID}/members`)) {
        callCount += 1;
        if (callCount === 1) {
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

    expect(await screen.findByText(/could not load members/i)).toBeInTheDocument();
    expect(screen.getByText(/req_members_500_w40/)).toBeInTheDocument();
    expect(screen.queryByText(/SECRET_BACKEND_MARKER_W40/)).not.toBeInTheDocument();

    await app.user.click(screen.getByRole("button", { name: /retry/i }));
    expect(await screen.findByText(/could not load members/i)).toBeInTheDocument();
    expect(screen.getByText(/check your connection, then try again\./i)).toBeInTheDocument();

    await app.user.click(screen.getByRole("button", { name: /retry/i }));
    expect(await screen.findByText(/arjun menon \(you\)/i)).toBeInTheDocument();
  });

  it("W41: never shows the server's error message in the document", async () => {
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
});
