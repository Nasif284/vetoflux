import { screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { FakeApiServer } from "../fakes/fake-api-server.ts";
import { renderApp, type IRenderedApp } from "../support/render-app.tsx";
import {
  button,
  createGate,
  errorResponse,
  expectAlert,
  intercept,
  openInBrowser,
  requestsTo,
  seedTool,
  setupTools,
  TOOLS_API,
  TOOLS_URL,
  type IToolsWorld,
  UPSTREAMS_API,
  UPSTREAMS_URL,
  WS_ID,
} from "../support/tools-kit.tsx";

async function openUpstream(
  { upstream }: IToolsWorld,
  search = "?tab=tools",
): Promise<IRenderedApp> {
  const app = renderApp({ initialEntries: [`${UPSTREAMS_URL}/${upstream.id}${search}`] });
  await screen.findByRole("heading", { level: 1, name: upstream.name });
  return app;
}

async function addRemoteUpstream(app: IRenderedApp, name: string): Promise<void> {
  await app.user.type(await screen.findByLabelText("Name"), name);
  await app.user.type(screen.getByLabelText("Server URL"), "https://mcp.acmepay.in/helpdesk");
  await app.user.selectOptions(screen.getByLabelText("Authentication"), "none");
  await app.user.click(button(/^add upstream$/i));
}

function listRequests(server: FakeApiServer): string[] {
  return server.requests
    .filter((req) => req.path === TOOLS_API && !req.search.includes("limit=1&"))
    .filter((req) => !req.search.endsWith("limit=1"))
    .map((req) => req.search);
}

function sidebarTools(): HTMLElement {
  return within(screen.getByRole("complementary")).getByRole("button", { name: /^tools/i });
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});

describe("tools: sync", () => {
  it.each([
    ["VF_UPSTREAM_UNREACHABLE", undefined, /vetoflux could not connect\. check the url/i],
    ["VF_CREDENTIAL_REJECTED", undefined, /the server refused the credential\./i],
    [
      "VF_UPSTREAM_INVALID_RESPONSE",
      [{ field: "tools", rule: "length" }],
      /it is too large, or has more than 1,000 tools\./i,
    ],
    [
      "VF_UPSTREAM_INVALID_RESPONSE",
      [{ field: "tools.name", rule: "pattern" }],
      /a tool name is missing, repeated or has characters vetoflux refuses\./i,
    ],
  ] as const)(
    "T1: a sync answered 422 %s says why; the upstream is unreachable, its tools stay",
    async (code, details, copy) => {
      const world = setupTools("owner", { lastSyncedAt: "2026-11-02T09:00:00.000Z" });
      seedTool(world);
      world.server.failSync(world.upstream.id, { status: 422, code, ...(details && { details }) });
      const app = await openUpstream(world);
      await screen.findByRole("link", { name: "fetch_url" });

      await app.user.click(button(/^sync tools now$/i));

      expect((await screen.findByText(copy)).closest('[role="alert"]')).toHaveTextContent(
        /the tools below are from the last good sync\./i,
      );
      expect(await screen.findByText("Unreachable")).toBeInTheDocument();
      expect(screen.getByRole("link", { name: "fetch_url" })).toBeInTheDocument();
      expect(document.body).not.toHaveTextContent(code);
    },
  );

  it("T1: a sync that fails from the Settings tab says why there and keeps unsaved edits", async () => {
    const world = setupTools("owner", { lastSyncedAt: "2026-11-02T09:00:00.000Z" });
    world.server.failSync(world.upstream.id, { status: 422, code: "VF_CREDENTIAL_REJECTED" });
    const app = await openUpstream(world, "");
    const url = screen.getByLabelText("Server URL");
    await app.user.clear(url);
    await app.user.type(url, "https://mcp.example.com/unsaved");

    await app.user.click(button(/^sync tools now$/i));

    await expectAlert(/^the credential was refused$/i, /the server refused the credential\./i);
    expect(await screen.findAllByText("Unreachable")).not.toHaveLength(0);
    expect(screen.getByRole("tab", { name: "Settings", selected: true })).toBeInTheDocument();
    expect(screen.getByLabelText("Server URL")).toHaveValue("https://mcp.example.com/unsaved");
    expect(document.body).not.toHaveTextContent(/the tools below/i);
  });

  it("T2: add works and sync fails: the form is gone, so the upstream is added once", async () => {
    const { server } = setupTools();
    intercept(
      server,
      (method, url) => method === "POST" && url.pathname.endsWith("/sync-tools"),
      () => Promise.resolve(errorResponse(422, "VF_CREDENTIAL_REJECTED")),
    );
    const app = renderApp({ initialEntries: [`${UPSTREAMS_URL}/new`] });

    await addRemoteUpstream(app, "acme-helpdesk");

    expect(
      await screen.findByRole("heading", {
        name: /^acme-helpdesk is added, but its tools did not sync$/i,
      }),
    ).toBeInTheDocument();
    expect(screen.getByText(/the server refused the credential\./i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^add upstream$/i })).not.toBeInTheDocument();
    expect(requestsTo(server, "POST", "/upstreams")).toBe(1);

    await app.user.click(button(/^open upstream$/i));
    expect(
      await screen.findByRole("heading", { level: 1, name: "acme-helpdesk" }),
    ).toBeInTheDocument();
    expect(requestsTo(server, "POST", "/upstreams")).toBe(1);
  });

  it("T2: a second click on Add upstream while the sync runs adds nothing", async () => {
    const { server } = setupTools();
    const gate = createGate();
    intercept(
      server,
      (method, url) => method === "POST" && url.pathname.endsWith("/sync-tools"),
      async (forward) => {
        await gate.wait;
        return forward();
      },
    );
    const app = renderApp({ initialEntries: [`${UPSTREAMS_URL}/new`] });
    await addRemoteUpstream(app, "acme-helpdesk");

    expect(await screen.findByText(/acme-helpdesk is added/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^add upstream$/i })).not.toBeInTheDocument();
    gate.open();
    await screen.findByRole("heading", { level: 1, name: "acme-helpdesk" });
    expect(requestsTo(server, "POST", "/upstreams")).toBe(1);
    expect(requestsTo(server, "POST", "/sync-tools")).toBe(1);
  });

  it("T2: a double click on Add upstream adds one upstream", async () => {
    const { server } = setupTools();
    const app = renderApp({ initialEntries: [`${UPSTREAMS_URL}/new`] });
    await app.user.type(await screen.findByLabelText("Name"), "acme-helpdesk");
    await app.user.type(screen.getByLabelText("Server URL"), "https://mcp.example.com/mcp");
    await app.user.type(screen.getByLabelText("Bearer token"), "sk-test-token-1234567");

    await app.user.dblClick(button(/^add upstream$/i));

    await screen.findByRole("heading", { level: 1, name: "acme-helpdesk" });
    expect(requestsTo(server, "POST", "/upstreams")).toBe(1);
  });

  it("T1: a failed first sync does not speak of tools from an earlier one", async () => {
    const world = setupTools("owner", { lastSyncedAt: null });
    world.server.failSync(world.upstream.id, { status: 422, code: "VF_CREDENTIAL_REJECTED" });
    const app = await openUpstream(world);

    await app.user.click(await screen.findByRole("button", { name: /^sync tools now$/i }));

    await screen.findByText(/^the credential was refused$/i);
    expect(document.body).not.toHaveTextContent(/last good sync/i);
  });

  it("T55: after a lost answer the page does not say that the tools did not sync", async () => {
    const { server } = setupTools();
    intercept(
      server,
      (method, url) => method === "POST" && url.pathname.endsWith("/sync-tools"),
      () => Promise.reject(new TypeError("Failed to fetch")),
    );
    const app = renderApp({ initialEntries: [`${UPSTREAMS_URL}/new`] });

    await addRemoteUpstream(app, "acme-helpdesk");

    expect(await screen.findByText(/we lost the answer/i)).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent(/did not sync/i);
  });

  it.each([502, 503, 504])(
    "T55: a %i from a proxy on a sync does not claim failure",
    async (status) => {
      const world = setupTools();
      intercept(
        world.server,
        (method, url) => method === "POST" && url.pathname.endsWith("/sync-tools"),
        async (forward) => {
          await forward();
          return new Response("<html>proxy error</html>", { status });
        },
      );
      const app = await openUpstream(world);

      await app.user.click(await screen.findByRole("button", { name: /^sync tools now$/i }));

      expect(await screen.findByText(/we lost the answer/i)).toBeInTheDocument();
      expect(screen.getByText(/the sync may still finish/i)).toBeInTheDocument();
      expect(document.body).not.toHaveTextContent(/something went wrong/i);
    },
  );

  it("T3: add, then sync: the Tools tab opens with the tools and a toast with the counts", async () => {
    const { server } = setupTools();
    intercept(
      server,
      (method, url) => method === "POST" && url.pathname.endsWith("/sync-tools"),
      (forward) => {
        const added = server.requests.find((req) => req.path === UPSTREAMS_API);
        expect(added).toBeDefined();
        return forward();
      },
    );
    const seedUpstream = server.seedUpstream.bind(server);
    vi.spyOn(server, "seedUpstream").mockImplementation((workspaceId, options) => {
      const upstream = seedUpstream(workspaceId, options);
      server.serveTools(upstream.id, [{ name: "get_ticket" }, { name: "close_ticket" }]);
      return upstream;
    });
    const app = renderApp({ initialEntries: [`${UPSTREAMS_URL}/new`] });

    await addRemoteUpstream(app, "acme-helpdesk");

    expect(await screen.findByText("Synced acme-helpdesk")).toBeInTheDocument();
    expect(
      screen.getByText("2 added · 0 changed · 0 removed · 2 held · 2 tools"),
    ).toBeInTheDocument();
    expect(await screen.findByRole("tab", { name: "Tools", selected: true })).toBeInTheDocument();
    expect(await screen.findByRole("link", { name: "close_ticket" })).toBeInTheDocument();
  });

  it.each([
    ["VF_VERSION_CONFLICT", /the upstream changed during the sync/i, /sync again\./i],
    ["VF_CONFLICT", /this upstream can’t be synced now/i, /the workspace has 5,000 tools/i],
  ] as const)("T4: a sync answered 409 %s says why and refetches", async (code, title, message) => {
    const world = setupTools();
    world.server.failSync(world.upstream.id, { status: 409, code });
    const app = await openUpstream(world);
    const path = `/upstreams/${world.upstream.id}`;
    const before = requestsTo(world.server, "GET", path);

    await app.user.click(button(/^sync tools now$/i));

    await expectAlert(title, message);
    expect(requestsTo(world.server, "GET", path)).toBeGreaterThan(before);
  });

  it.each([
    [5, /another test or sync is running, or there were too many\. try again in a few seconds\./i],
    [600, /try again in 10 minutes\./i],
  ])("T5: a sync answered 429 with Retry-After %d says when to try again", async (wait, copy) => {
    const world = setupTools();
    world.server.failSync(world.upstream.id, {
      status: 429,
      code: "VF_RATE_LIMITED",
      retryAfterSeconds: wait,
    });
    const app = await openUpstream(world);

    await app.user.click(button(/^sync tools now$/i));

    await expectAlert(/^sync not started$/i, copy);
  });

  it("T6: a double click syncs once", async () => {
    const world = setupTools();
    const gate = createGate();
    intercept(
      world.server,
      (method, url) => method === "POST" && url.pathname.endsWith("/sync-tools"),
      async (forward) => {
        await gate.wait;
        return forward();
      },
    );
    const app = await openUpstream(world, "");

    await app.user.dblClick(button(/^sync tools now$/i));

    expect(button(/^syncing…$/i)).toBeDisabled();
    gate.open();
    expect(await screen.findByText("Synced acme-commerce")).toBeInTheDocument();
    expect(requestsTo(world.server, "POST", "/sync-tools")).toBe(1);
  });

  it("T6: a lost answer says that the sync may still finish", async () => {
    const world = setupTools();
    intercept(
      world.server,
      (method, url) => method === "POST" && url.pathname.endsWith("/sync-tools"),
      () => Promise.reject(new TypeError("Failed to fetch")),
    );
    const app = await openUpstream(world);

    await app.user.click(button(/^sync tools now$/i));

    await expectAlert(/^we lost the answer$/i, /the sync may still finish; reload in a moment\./i);
  });

  it.each([
    ["a viewer", "viewer", {}],
    ["an approver", "approver", {}],
    ["a disabled upstream", "owner", { status: "disabled" }],
    [
      "a local server",
      "owner",
      { kind: "mcp_local", baseUrl: null, transport: "stdio", authType: "none" },
    ],
    ["a model provider", "owner", { kind: "llm_provider", provider: "openai", transport: null }],
  ] as const)("T7: no Sync button for %s", async (_case, role, upstream) => {
    const world = setupTools(role, upstream);
    await openUpstream(world, "");
    expect(screen.queryByRole("button", { name: /^sync tools now$/i })).not.toBeInTheDocument();
    expect(screen.queryAllByRole("tab", { name: "Tools" })).toHaveLength(
      world.upstream.kind === "mcp_remote" ? 1 : 0,
    );
  });

  it("T8: the toast names held and changed apart, and what came back; it can be closed", async () => {
    const world = setupTools();
    const changed = seedTool(world, { name: "fetch_url", approved: 1 });
    const back = seedTool(world, { name: "old_tool", approved: 1 });
    back.archived = true;
    seedTool(world, { name: "gone_tool" });
    world.server.serveTools(world.upstream.id, [
      { ...changed.fingerprints[0]?.definition, description: "Changed." },
      { ...back.fingerprints[0]?.definition },
      { name: "new_tool" },
    ]);
    const app = await openUpstream(world);

    await app.user.click(button(/^sync tools now$/i));

    const counts = await screen.findByText(
      "1 added · 1 changed · 1 removed · 2 held · 3 tools · 1 back",
    );
    expect(counts.closest('[role="status"]')).toHaveTextContent("Synced acme-commerce");
    await app.user.click(button(/^dismiss$/i));
    expect(screen.queryByText("Synced acme-commerce")).not.toBeInTheDocument();
  });
});

describe("tools: list", () => {
  it.each(["tool_123", "nope", `tool_${"z".repeat(36)}`])(
    "T9: the malformed tool id %s shows Tool not found without a request",
    async (badId) => {
      const { server } = setupTools();
      const app = renderApp({ initialEntries: [`${TOOLS_URL}/${badId}`] });

      expect(await screen.findByRole("heading", { name: "Tool not found" })).toBeInTheDocument();
      expect(screen.getByText("It may have been removed by the server.")).toBeInTheDocument();
      expect(server.requests.filter((req) => req.path.includes("/tools/"))).toHaveLength(0);

      await app.user.click(button(/^back to tools$/i));
      expect(await screen.findByRole("heading", { level: 1, name: "Tools" })).toBeInTheDocument();
    },
  );

  it("T9: bad ?status=, ?upstream= and ?page= fall back to their defaults", async () => {
    const world = setupTools();
    seedTool(world);
    renderApp({ initialEntries: [`${TOOLS_URL}?status=bogus&upstream=../x&page=-1`] });

    expect(await screen.findByRole("link", { name: "fetch_url" })).toBeInTheDocument();
    expect(button(/^held/i, screen.getByRole("group", { name: "Status" }))).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(listRequests(world.server)).toEqual(["?page=1&limit=50&status=held"]);
  });

  it("T10: loading, then nothing held, then Show all tools", async () => {
    const world = setupTools();
    seedTool(world, { approved: 1 });
    const gate = createGate();
    intercept(
      world.server,
      (_method, url) => url.pathname === TOOLS_API && url.searchParams.get("limit") === "50",
      async (forward) => {
        await gate.wait;
        return forward();
      },
    );
    const app = renderApp({ initialEntries: [TOOLS_URL] });

    expect(await screen.findByLabelText("Loading tools")).toBeInTheDocument();
    expect(screen.queryByText("Nothing is waiting for review.")).not.toBeInTheDocument();
    gate.open();
    expect(await screen.findByText("Nothing is waiting for review.")).toBeInTheDocument();

    await app.user.click(button(/^show all tools$/i));
    expect(await screen.findByRole("link", { name: "fetch_url" })).toBeInTheDocument();
  });

  it("T10: a list failure shows a banner, and Retry loads the list", async () => {
    const world = setupTools();
    seedTool(world);
    let failing = true;
    intercept(
      world.server,
      (_method, url) => url.pathname === TOOLS_API && url.searchParams.get("limit") === "50",
      (forward) => (failing ? Promise.reject(new TypeError("Failed to fetch")) : forward()),
    );
    const app = renderApp({ initialEntries: [TOOLS_URL] });

    expect(
      await screen.findByText("Could not load tools", {}, { timeout: 5000 }),
    ).toBeInTheDocument();
    expect(screen.queryByText("Nothing is waiting for review.")).not.toBeInTheDocument();
    failing = false;
    await app.user.click(button(/^retry$/i));
    expect(await screen.findByRole("link", { name: "fetch_url" })).toBeInTheDocument();
  });

  it("T11: opens on Held, with the counts of every status", async () => {
    const world = setupTools();
    seedTool(world, { name: "new_tool" });
    seedTool(world, {
      name: "changed_tool",
      versions: [{}, { definition: { description: "2" } }],
      approved: 1,
    });
    seedTool(world, { name: "good_tool", approved: 1 });
    seedTool(world, { name: "off_tool", approved: 1, disabled: true });
    const app = renderApp({ initialEntries: [TOOLS_URL] });

    const filter = await screen.findByRole("group", { name: "Status" });
    for (const name of ["Held · 2", "Active · 1", "Disabled · 1", "All · 4"]) {
      expect(await within(filter).findByRole("button", { name })).toBeInTheDocument();
    }
    const newRow = await screen.findByRole("row", { name: /new_tool/ });
    expect(newRow).toHaveTextContent("Waiting for review");
    expect(await within(newRow).findByText("acme-commerce")).toBeInTheDocument();
    expect(screen.getByRole("row", { name: /changed_tool/ })).toHaveTextContent(
      "Changed since it was approved",
    );
    expect(screen.queryByText("good_tool")).not.toBeInTheDocument();

    await app.user.click(button("All · 4", filter));
    expect(await screen.findByRole("row", { name: /good_tool/ })).toHaveTextContent("Active");
    expect(screen.getByRole("row", { name: /off_tool/ })).toHaveTextContent(
      "Turned off for every agent",
    );
  });

  it("T11: a count that fails shows no number, never 0", async () => {
    const world = setupTools();
    seedTool(world);
    intercept(
      world.server,
      (_method, url) =>
        url.pathname === TOOLS_API &&
        url.searchParams.get("limit") === "1" &&
        url.searchParams.get("status") === "active",
      () => Promise.resolve(errorResponse(500, "VF_INTERNAL")),
    );
    renderApp({ initialEntries: [TOOLS_URL] });

    expect(await screen.findByRole("button", { name: "All · 1" })).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "Active" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /active · /i })).not.toBeInTheDocument();
  });

  it("T12: the upstream filter and the page are sent to the API and kept in the URL", async () => {
    const world = setupTools();
    const other = world.server.seedUpstream(WS_ID, { name: "acme-helpdesk" });
    for (let index = 0; index < 51; index += 1) {
      seedTool(world, { name: `tool_${String(index)}` });
    }
    seedTool(world, { name: "helpdesk_tool", upstreamId: other.id });
    const { user } = openInBrowser(TOOLS_URL);
    await screen.findByRole("link", { name: "tool_0" });
    await screen.findByRole("option", { name: "acme-commerce" });
    const entries = window.history.length;

    await user.selectOptions(screen.getByLabelText("Upstream"), "acme-commerce");
    await waitFor(() => {
      expect(window.location.search).toBe(`?upstream=${world.upstream.id}`);
    });
    expect(window.history.length).toBe(entries);
    await user.click(await screen.findByRole("button", { name: "Next" }));

    expect(await screen.findByRole("link", { name: "tool_50" })).toBeInTheDocument();
    expect(window.location.search).toBe(`?upstream=${world.upstream.id}&page=2`);
    expect(window.history.length).toBe(entries + 1);
    expect(listRequests(world.server).at(-1)).toBe(
      `?page=2&limit=50&status=held&upstreamId=${world.upstream.id}`,
    );
    expect(screen.queryByText("helpdesk_tool")).not.toBeInTheDocument();
  });

  it("T13: says who set the labels, and shows only the labels that are on", async () => {
    const world = setupTools();
    seedTool(world, { name: "default_tool" });
    seedTool(world, {
      name: "checked_tool",
      labelSource: "confirmed",
      labels: { readsPrivate: false, readsUntrusted: false, sendsExternal: false },
    });
    renderApp({ initialEntries: [TOOLS_URL] });

    const suggested = await screen.findByRole("row", { name: /default_tool/ });
    expect(suggested).toHaveTextContent("Safe default");
    for (const label of ["Reads private", "Reads untrusted", "Sends external", "Writes data"]) {
      expect(suggested).toHaveTextContent(label);
    }
    const confirmed = screen.getByRole("row", { name: /checked_tool/ });
    expect(confirmed).toHaveTextContent("Confirmed by a person");
    expect(confirmed).toHaveTextContent("Writes data");
    expect(confirmed).not.toHaveTextContent("Reads private");
  });

  it("T14: the sidebar shows the held tools, one less after an approval, and none at 0", async () => {
    const world = setupTools();
    seedTool(world, { name: "first_tool" });
    seedTool(world, { name: "second_tool" });
    const app = renderApp({ initialEntries: [TOOLS_URL] });

    await waitFor(() => {
      expect(sidebarTools()).toHaveTextContent(/^Tools2$/);
    });
    for (const [name, left] of [
      ["first_tool", /^Tools1$/],
      ["second_tool", /^Tools$/],
    ] as const) {
      await app.user.click(await screen.findByRole("link", { name }));
      await app.user.click(await screen.findByRole("button", { name: /^approve$/i }));
      await waitFor(() => {
        expect(sidebarTools()).toHaveTextContent(left);
      });
      await app.user.click(sidebarTools());
    }
  });

  it("T14: the sidebar shows no number when the count fails", async () => {
    const world = setupTools();
    seedTool(world);
    let failed = 0;
    intercept(
      world.server,
      (_method, url) => url.pathname === TOOLS_API,
      () => {
        failed += 1;
        return Promise.resolve(errorResponse(500, "VF_INTERNAL"));
      },
    );
    renderApp({ initialEntries: ["/w/acme-pay/settings/members"] });

    await screen.findByRole("heading", { level: 1, name: "Settings" });
    await waitFor(
      () => {
        expect(failed).toBeGreaterThan(1);
      },
      { timeout: 5000 },
    );
    expect(sidebarTools()).toHaveTextContent(/^Tools$/);
  });
});

describe("tools: on the upstream page", () => {
  it("T38: the Tools tab shows the tools, the last sync, and opens the filtered list", async () => {
    const world = setupTools("owner", { lastSyncedAt: new Date().toISOString() });
    seedTool(world);
    seedTool(world, { name: "good_tool", approved: 1 });
    const other = world.server.seedUpstream(WS_ID, { name: "acme-helpdesk" });
    seedTool(world, { name: "helpdesk_tool", upstreamId: other.id });
    const app = await openUpstream(world);

    expect(await screen.findByRole("link", { name: "good_tool" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "fetch_url" })).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "All · 2" })).toBeInTheDocument();
    expect(screen.getByText(/^last sync today \d\d:\d\d$/i)).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "Last seen" })).toBeInTheDocument();
    await app.user.click(await screen.findByRole("button", { name: "Held · 1" }));
    await waitFor(() => {
      expect(screen.queryByRole("link", { name: "good_tool" })).not.toBeInTheDocument();
    });

    await app.user.click(button(/^open in tools$/i));

    expect(await screen.findByRole("heading", { level: 1, name: "Tools" })).toBeInTheDocument();
    expect(
      await screen.findByRole("option", { name: "acme-commerce", selected: true }),
    ).toBeInTheDocument();
    expect(await screen.findByRole("link", { name: "fetch_url" })).toBeInTheDocument();
    expect(screen.queryByText("helpdesk_tool")).not.toBeInTheDocument();
  });

  it("T38: an upstream that never synced says so, and one without tools too", async () => {
    const world = setupTools();
    const app = await openUpstream(world);

    expect(await screen.findByText("Never synced")).toBeInTheDocument();
    expect(await screen.findByRole("heading", { name: "No tools yet" })).toBeInTheDocument();
    await app.user.click(
      screen.getAllByRole("button", { name: /^sync tools now$/i })[1] ?? document.body,
    );
    expect(
      await screen.findByRole("heading", { name: "This server has no tools" }),
    ).toBeInTheDocument();
  });

  it("T39: after a base URL change the tools show as held", async () => {
    const world = setupTools("owner", {
      authType: "none",
      credentialVersion: null,
      credentialHint: null,
    });
    seedTool(world, { approved: 1 });
    const app = await openUpstream(world);
    expect(await screen.findByRole("row", { name: /fetch_url/ })).toHaveTextContent("Active");

    await app.user.click(screen.getByRole("tab", { name: "Settings" }));
    const url = screen.getByLabelText("Server URL");
    await app.user.clear(url);
    await app.user.type(url, "https://mcp.acmepay.in/v2");
    await app.user.click(button(/^save/i));
    await waitFor(() => {
      expect(requestsTo(world.server, "PATCH", world.upstream.id)).toBe(1);
    });
    await app.user.click(screen.getByRole("tab", { name: "Tools" }));

    await waitFor(() => {
      expect(screen.getByRole("row", { name: /fetch_url/ })).toHaveTextContent("Held");
    });
    expect(sidebarTools()).toHaveTextContent(/^Tools1$/);
  });

  it("T40: after archiving an upstream its tools are gone from the list and the count", async () => {
    const world = setupTools();
    seedTool(world);
    const app = await openUpstream(world);
    await waitFor(() => {
      expect(sidebarTools()).toHaveTextContent(/^Tools1$/);
    });

    await app.user.click(button(/^archive$/i));
    await app.user.click(button(/^archive upstream$/i, await screen.findByRole("dialog")));
    await screen.findByRole("heading", { level: 1, name: "Upstreams" });
    await waitFor(() => {
      expect(sidebarTools()).toHaveTextContent(/^Tools$/);
    });
    await app.user.click(sidebarTools());

    expect(await screen.findByText("Nothing is waiting for review.")).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "All · 0" })).toBeInTheDocument();
  });
});
