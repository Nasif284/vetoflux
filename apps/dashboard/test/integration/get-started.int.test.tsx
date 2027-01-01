import { inspect } from "node:util";
import type { QueryClient } from "@tanstack/react-query";
import { act, screen, waitFor, within } from "@testing-library/react";
import type { UserEvent } from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  FakeApiServer,
  type FakeAgentRecord,
  type FakeUpstreamRecord,
  type SeedUpstreamOptions,
} from "../fakes/fake-api-server.ts";
import { renderApp, type IRenderedApp } from "../support/render-app.tsx";
import {
  button,
  createGate,
  errorResponse,
  expectAlert,
  intercept,
  openInBrowser,
  requestsTo,
  type Role,
  UPSTREAMS_API,
  WORKSPACE_API,
  WS_ID,
} from "../support/tools-kit.tsx";

const SETUP_URL = "/w/acme-pay/get-started";
const SERVER_URL = "https://mcp.acmepay.in/commerce";
const CREDENTIAL = "sk-UNMISTAKABLE-7Qx9vK2mZ4pL";
const LOCAL: SeedUpstreamOptions = {
  name: "local-notes",
  kind: "mcp_local",
  baseUrl: null,
  transport: "stdio",
  authType: "none",
  lastSyncedAt: null,
};
const PROVIDER: SeedUpstreamOptions = {
  name: "openai",
  kind: "llm_provider",
  provider: "openai",
  baseUrl: "https://api.openai.com/v1",
  transport: null,
  lastSyncedAt: null,
};
const STEP_HEADINGS = {
  1: "Connect an upstream",
  2: "Review your tools",
  3: "Create an agent and key",
  4: "Connect your code",
} as const;

const STEP_BUTTONS = {
  1: /Connect an upstream/,
  2: /Review your tools/,
  3: /Create an agent and key/,
  4: /Connect your code/,
} as const;

type Step = keyof typeof STEP_HEADINGS;

function setup(role: Role = "owner"): FakeApiServer {
  const server = new FakeApiServer({ delayMs: 5 });
  vi.stubGlobal("fetch", server.fetch);
  const member = server.seedUser({
    email: "arjun@acmepay.in",
    display_name: "Arjun Menon",
    workspaces: [{ id: WS_ID, slug: "acme-pay", name: "Acme Pay", role }],
  });
  server.seedSession(member);
  return server;
}

interface IReadyWorld {
  readonly server: FakeApiServer;
  readonly upstream: FakeUpstreamRecord;
  readonly agent: FakeAgentRecord;
}

/** Steps 1 to 3 are done; the key was not used yet. */
function setupReady(upstreamOptions: SeedUpstreamOptions = {}): IReadyWorld {
  const server = setup();
  const upstream = server.seedUpstream(WS_ID, upstreamOptions);
  server.seedTool(WS_ID, { upstreamId: upstream.id, name: "list_orders", approved: 1 });
  const agent = server.seedAgent(WS_ID, { name: "support-bot" });
  server.seedGrant(agent, upstream);
  server.seedAgentKey(agent);
  return { server, upstream, agent };
}

async function openSetup(step: Step, search = `?step=${String(step)}`): Promise<IRenderedApp> {
  const app = renderApp({ initialEntries: [`${SETUP_URL}${search}`] });
  await stepHeading(step);
  return app;
}

function stepHeading(step: Step): Promise<HTMLElement> {
  return screen.findByRole("heading", { level: 2, name: STEP_HEADINGS[step] });
}

function stepButton(step: Step): HTMLElement {
  const list = screen.getByRole("list", { name: "Setup steps" });
  return within(list).getByRole("button", { name: STEP_BUTTONS[step] });
}

function doneSteps(): Step[] {
  return ([1, 2, 3, 4] as const).filter((step) => /, done$/.test(stepButton(step).textContent));
}

function sidebarItem(): HTMLElement | null {
  return screen.queryByRole("button", { name: /^Get started/ });
}

function writes(server: FakeApiServer): string[] {
  return server.requests
    .filter(({ method, path }) => method !== "GET" && path.startsWith(WORKSPACE_API))
    .map(({ method, path }) => `${method} ${path}`);
}

function cacheText(queryClient: QueryClient): string {
  const states = [
    ...queryClient.getQueryCache().getAll(),
    ...queryClient.getMutationCache().getAll(),
  ].map(({ state }) => state);
  return inspect(states, { depth: 20, showHidden: true, maxStringLength: Infinity });
}

/** Call it before the page opens; the result reads every place that outlives the page. */
function watchBrowser(): () => string {
  const storageSpy = vi.spyOn(Storage.prototype, "setItem");
  const cookieSpy = vi.spyOn(Document.prototype, "cookie", "set");
  return () =>
    JSON.stringify([
      window.location.href,
      window.history.state,
      document.title,
      storageSpy.mock.calls,
      cookieSpy.mock.calls,
    ]);
}

async function fillServer(user: UserEvent): Promise<void> {
  await user.type(screen.getByLabelText("Name"), "acme-commerce");
  await user.type(screen.getByLabelText("Server URL"), SERVER_URL);
  await user.type(screen.getByLabelText("Token"), CREDENTIAL);
}

function shownCode(): string {
  return [...document.querySelectorAll("pre")].map((block) => block.textContent).join("\n\n");
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  window.history.replaceState(null, "", "/");
});

describe("get started: progress", () => {
  it("G1: an empty workspace opens step 1, with 0 of 4 done and 4 in the sidebar", async () => {
    const server = setup();
    await openSetup(1, "");

    expect(screen.getByText("0 of 4 done")).toBeVisible();
    expect(sidebarItem()).toHaveTextContent(/^Get started4$/);
    expect(sidebarItem()).toHaveAttribute("aria-current", "page");
    expect(doneSteps()).toEqual([]);
    expect(writes(server)).toEqual([]);
  });

  it("G1: asks for the setup at most 6 times", async () => {
    const { server } = setupReady();
    await openSetup(4, "");

    const reads = server.requests.filter(
      ({ method, path }) =>
        method === "GET" &&
        path.startsWith(`${WORKSPACE_API}/`) &&
        !path.endsWith("/policies/draft"),
    );
    expect(reads.length).toBeLessThanOrEqual(6);
  });

  it("G1: while it loads, shows neither a step nor a number", async () => {
    const server = setup();
    const gate = createGate();
    intercept(
      server,
      (method, url) => method === "GET" && url.pathname === UPSTREAMS_API,
      async (forward) => {
        await gate.wait;
        return forward();
      },
    );
    renderApp({ initialEntries: [SETUP_URL] });

    expect(await screen.findByRole("status", { name: "Loading your setup" })).toBeInTheDocument();
    expect(screen.queryByText(/of 4 done/)).not.toBeInTheDocument();
    expect(sidebarItem()).toHaveTextContent(/^Get started$/);
    gate.open();
    expect(await stepHeading(1)).toBeVisible();
  });

  it.each<{
    readonly name: string;
    readonly seed: (server: FakeApiServer) => void;
    readonly done: readonly Step[];
  }>([
    {
      name: "a remote server whose tools are all held",
      seed: (server) => {
        const upstream = server.seedUpstream(WS_ID);
        server.seedTool(WS_ID, { upstreamId: upstream.id });
      },
      done: [1],
    },
    {
      name: "a remote server with one active tool",
      seed: (server) => {
        const upstream = server.seedUpstream(WS_ID);
        server.seedTool(WS_ID, { upstreamId: upstream.id });
        server.seedTool(WS_ID, { upstreamId: upstream.id, name: "list_orders", approved: 1 });
      },
      done: [1, 2],
    },
    {
      name: "only a local server",
      seed: (server) => {
        server.seedUpstream(WS_ID, LOCAL);
      },
      done: [1, 2],
    },
    {
      name: "only a model provider",
      seed: (server) => {
        server.seedUpstream(WS_ID, PROVIDER);
      },
      done: [1, 2],
    },
    {
      name: "a provider beside a remote server without tools",
      seed: (server) => {
        server.seedUpstream(WS_ID, PROVIDER);
        server.seedUpstream(WS_ID);
      },
      done: [1],
    },
    {
      name: "an agent with a key and no grant",
      seed: (server) => {
        server.seedUpstream(WS_ID, PROVIDER);
        server.seedAgentKey(server.seedAgent(WS_ID));
      },
      done: [1, 2],
    },
    {
      name: "an agent with a grant and only a revoked key",
      seed: (server) => {
        const agent = server.seedAgent(WS_ID);
        server.seedGrant(agent, server.seedUpstream(WS_ID, PROVIDER));
        server.seedAgentKey(agent, { revokedAt: "2026-12-12T00:00:00.000Z" });
      },
      done: [1, 2],
    },
    {
      name: "an agent with a grant and an active key",
      seed: (server) => {
        const agent = server.seedAgent(WS_ID);
        server.seedGrant(agent, server.seedUpstream(WS_ID, PROVIDER));
        server.seedAgentKey(agent);
      },
      done: [1, 2, 3],
    },
    {
      name: "a key that was used",
      seed: (server) => {
        const agent = server.seedAgent(WS_ID);
        server.seedGrant(agent, server.seedUpstream(WS_ID, PROVIDER));
        server.seedAgentKey(agent, { lastUsedAt: "2026-12-12T00:00:00.000Z" });
      },
      done: [1, 2, 3, 4],
    },
  ])("G2: $name", async ({ seed, done }) => {
    const server = setup();
    seed(server);
    await openSetup(1);

    expect(doneSteps()).toEqual(done);
    expect(screen.getByText(`${String(done.length)} of 4 done`)).toBeVisible();
  });

  it.each([
    ["upstreams", (url: URL) => url.pathname.endsWith("/upstreams")],
    ["active tools", (url: URL) => url.searchParams.get("status") === "active"],
    ["agents", (url: URL) => url.pathname.endsWith("/agents")],
    ["the agent", (url: URL) => /\/agents\/agt_[^/]+$/.test(url.pathname)],
    ["its keys", (url: URL) => url.pathname.endsWith("/keys")],
  ])("G3: without %s, shows the error and no done step, until Retry", async (_name, matches) => {
    const { server } = setupReady();
    let isFailing = true;
    intercept(
      server,
      (method, url) => method === "GET" && matches(url),
      (forward) =>
        isFailing ? Promise.resolve(errorResponse(400, "VF_VALIDATION_FAILED")) : forward(),
    );
    const { user } = renderApp({ initialEntries: [SETUP_URL] });

    expect(await screen.findByText("Could not load your setup")).toBeVisible();
    expect(screen.queryByText(/of 4 done/)).not.toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "Setup steps" })).not.toBeInTheDocument();
    expect(sidebarItem()).toHaveTextContent(/^Get started$/);

    isFailing = false;
    await user.click(button("Retry"));
    expect(await stepHeading(4)).toBeVisible();
    expect(sidebarItem()).toHaveTextContent(/^Get started1$/);
  });

  it("G3: a reload that fails keeps the step open, but claims no done step", async () => {
    const { server } = setupReady();
    const { queryClient } = await openSetup(3);
    expect(doneSteps()).toEqual([1, 2, 3]);

    intercept(
      server,
      (method, url) => method === "GET" && url.pathname.endsWith("/keys"),
      () => Promise.resolve(errorResponse(400, "VF_VALIDATION_FAILED")),
    );
    await act(() => queryClient.invalidateQueries());

    expect(await screen.findByText("Could not load your setup")).toBeVisible();
    expect(await stepHeading(3)).toBeVisible();
    expect(doneSteps()).toEqual([]);
    expect(screen.queryByText(/of 4 done/)).not.toBeInTheDocument();
    expect(sidebarItem()).toHaveTextContent(/^Get started$/);
  });

  it.each<[string, Step]>([
    ["?step=1", 1],
    ["?step=2", 2],
    ["?step=3", 3],
    ["?step=4", 4],
    ["?step=0", 3],
    ["?step=5", 3],
    ["?step=x", 3],
    ["?step=1.0", 3],
    ["", 3],
  ])("G4: %s opens step %i", async (search, step) => {
    const server = setup();
    server.seedUpstream(WS_ID, PROVIDER);
    await openSetup(step, search);

    expect(stepButton(step)).toHaveAttribute("aria-current", "step");
  });

  it.each<Role>(["approver", "viewer"])(
    "G5: a workspace %s gets a message, no steps, no sidebar item and sends no write",
    async (role) => {
      const server = setup(role);
      server.seedUpstream(WS_ID);
      renderApp({ initialEntries: [`${SETUP_URL}?step=1`] });

      expect(await screen.findByText("Only owners and admins set up a workspace")).toBeVisible();
      expect(sidebarItem()).toBeNull();
      expect(screen.queryByRole("list", { name: "Setup steps" })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Add upstream" })).not.toBeInTheDocument();
      expect(requestsTo(server, "GET", "/agents")).toBe(0);
      expect(writes(server)).toEqual([]);
    },
  );

  it("G18: changing the step moves the focus to its heading, and marks it as current", async () => {
    setup();
    const { user } = await openSetup(1, "");
    expect(await stepHeading(1)).not.toHaveFocus();
    expect(screen.getByRole("list", { name: "Setup steps" }).tagName).toBe("OL");

    await user.click(stepButton(3));
    expect(await stepHeading(3)).toHaveFocus();
    expect(stepButton(3)).toHaveAttribute("aria-current", "step");
    expect(stepButton(1)).not.toHaveAttribute("aria-current");
  });

  it("G18: a step that needs an earlier one says so, and leads there", async () => {
    setup();
    const { user } = await openSetup(2);
    expect(screen.getByText("Connect an upstream first")).toBeVisible();

    await user.click(stepButton(4));
    expect(await screen.findByText("Create an agent first")).toBeVisible();
    await user.click(button("Go to step 3"));
    expect(await stepHeading(3)).toHaveFocus();
  });
});

describe("get started: connect an upstream", () => {
  it("G6: tests, adds and syncs a server, then opens step 2; the credential stays nowhere", async () => {
    const server = setup();
    const browserText = watchBrowser();
    const { user, queryClient } = openInBrowser(SETUP_URL);
    await stepHeading(1);
    await fillServer(user);

    await user.click(button("Test connection"));
    expect(await screen.findByText("Connected")).toBeVisible();
    expect(screen.getByText(/Nothing is saved yet\.$/)).toBeVisible();
    await user.click(button("Add upstream"));

    expect(await stepHeading(2)).toHaveFocus();
    await waitFor(() => {
      expect(requestsTo(server, "POST", "/sync-tools")).toBe(1);
    });
    expect(requestsTo(server, "POST", "/upstreams")).toBe(1);
    const added = server.requests.findIndex(
      ({ method, path }) => method === "POST" && path === UPSTREAMS_API,
    );
    const later = server.requests.slice(added + 1);
    expect(JSON.stringify(later)).not.toContain(CREDENTIAL);
    expect(document.documentElement.outerHTML).not.toContain(CREDENTIAL);
    expect(browserText()).not.toContain(CREDENTIAL);
    await waitFor(() => {
      expect(cacheText(queryClient)).not.toContain(CREDENTIAL);
    });
  });

  it("G6: a model provider needs no sync, and leaves nothing to review", async () => {
    const server = setup();
    const { user } = await openSetup(1);
    await user.click(screen.getByRole("radio", { name: /Model provider/ }));
    await user.type(screen.getByLabelText("Name"), "openai");
    await user.type(screen.getByLabelText("API key"), CREDENTIAL);
    await user.click(button("Add upstream"));

    expect(await screen.findByText("Nothing to review")).toBeVisible();
    expect(requestsTo(server, "POST", "/sync-tools")).toBe(0);
  });

  it("G6: with an upstream, lists it and offers another one in place of the form", async () => {
    const server = setup();
    server.seedUpstream(WS_ID);
    const { user } = await openSetup(1);

    expect(screen.getByRole("row", { name: /acme-commerce/ })).toHaveTextContent("MCP server");
    expect(screen.queryByLabelText("Server URL")).not.toBeInTheDocument();
    await user.click(button("Add another"));
    expect(await screen.findByRole("heading", { level: 1, name: "Add upstream" })).toBeVisible();
  });

  it("G7: a failed sync says so; a reload repeats nothing, and Sync tools now works", async () => {
    const server = setup();
    let isFailing = true;
    let syncCalls = 0;
    intercept(
      server,
      (method, url) => method === "POST" && url.pathname.endsWith("/sync-tools"),
      (forward) => {
        syncCalls += 1;
        return isFailing
          ? Promise.resolve(errorResponse(422, "VF_UPSTREAM_UNREACHABLE"))
          : forward();
      },
    );
    const app = await openSetup(1);
    await fillServer(app.user);
    await app.user.click(button("Add upstream"));

    const title = "acme-commerce is added, but its tools did not sync";
    await expectAlert(title, "The server did not answer. Check that it is running");
    expect(syncCalls).toBe(1);
    app.unmount();
    const { user } = await openSetup(2, "");
    expect(await screen.findByText(title)).toBeVisible();
    expect(requestsTo(server, "POST", "/upstreams")).toBe(1);
    expect(syncCalls).toBe(1);

    isFailing = false;
    await user.click(button("Sync tools now"));
    await waitFor(() => {
      expect(screen.queryByText(title)).not.toBeInTheDocument();
    });
    expect(syncCalls).toBe(2);
  });

  it.each(["slow", "failed"])(
    "G6: with a %s reload of the list, step 2 still knows the added server",
    async (reload) => {
      const server = setup();
      const gate = createGate();
      let isAdded = false;
      intercept(
        server,
        (method, url) => method === "GET" && url.pathname === UPSTREAMS_API,
        async (forward) => {
          if (!isAdded) {
            return forward();
          }
          if (reload === "failed") {
            return errorResponse(400, "VF_VALIDATION_FAILED");
          }
          await gate.wait;
          return forward();
        },
      );
      const { user } = await openSetup(1);
      await fillServer(user);
      isAdded = true;
      await user.click(button("Add upstream"));

      await stepHeading(2);
      await waitFor(() => {
        expect(requestsTo(server, "POST", "/sync-tools")).toBe(1);
      });
      expect(screen.queryByText("Connect an upstream first")).not.toBeInTheDocument();
      await user.click(stepButton(1));
      expect(await screen.findByRole("row", { name: /acme-commerce/ })).toBeVisible();
      expect(screen.queryByLabelText("Server URL")).not.toBeInTheDocument();
      gate.open();
    },
  );

  it("G6: leaving step 1 while the server is being added still syncs it, once", async () => {
    const server = setup();
    const gate = createGate();
    intercept(
      server,
      (method, url) => method === "POST" && url.pathname === UPSTREAMS_API,
      async (forward) => {
        await gate.wait;
        return forward();
      },
    );
    const { user } = await openSetup(1);
    await fillServer(user);
    await user.click(button("Add upstream"));
    await user.click(stepButton(3));
    await stepHeading(3);
    gate.open();

    await waitFor(() => {
      expect(requestsTo(server, "POST", "/sync-tools")).toBe(1);
    });
    expect(await stepHeading(3)).toBeVisible();
    expect(requestsTo(server, "POST", "/upstreams")).toBe(1);
  });

  it("G7: a refused credential is named as the reason", async () => {
    const server = setup();
    const upstream = server.seedUpstream(WS_ID, { lastSyncedAt: null });
    server.failSync(upstream.id, { status: 422, code: "VF_CREDENTIAL_REJECTED" });
    const { user } = await openSetup(2);
    await user.click(await screen.findByRole("button", { name: "Sync tools now" }));

    expect(await screen.findByText(/The server refused the credential\./)).toBeVisible();
  });
});

describe("get started: review tools", () => {
  it("G8: shows the tools without any way to approve them; Review opens the tool page", async () => {
    const server = setup();
    const upstream = server.seedUpstream(WS_ID);
    server.seedTool(WS_ID, { upstreamId: upstream.id, name: "list_orders", approved: 1 });
    server.seedTool(WS_ID, { upstreamId: upstream.id, name: "create_refund" });
    const { user } = await openSetup(2);

    expect(await screen.findByRole("row", { name: /list_orders/ })).toHaveTextContent("Active");
    expect(screen.getByRole("row", { name: /create_refund/ })).toHaveTextContent("Held");
    expect(await screen.findByText("1 tool is waiting for review")).toBeVisible();
    expect(screen.queryByRole("button", { name: /approve/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    expect(button("Continue")).toBeEnabled();
    expect(button("Open list_orders")).toBeVisible();

    await user.click(button("Review create_refund"));
    expect(await screen.findByRole("heading", { level: 1, name: "create_refund" })).toBeVisible();
    expect(writes(server)).toEqual([]);

    await user.click(screen.getByRole("link", { name: "Back to Get started" }));
    expect(await stepHeading(2)).toBeVisible();
  });

  it.each([
    "",
    "?from=",
    "?from=Get-started",
    "?from=//evil.example",
    "?from=https://evil.example/get-started",
    "?from=javascript:alert(1)",
  ])("G9: a tool page opened with %j keeps its link to Tools", async (search) => {
    const server = setup();
    const upstream = server.seedUpstream(WS_ID);
    const tool = server.seedTool(WS_ID, { upstreamId: upstream.id, name: "create_refund" });
    renderApp({ initialEntries: [`/w/acme-pay/tools/${tool.id}${search}`] });
    await screen.findByRole("heading", { level: 1, name: "create_refund" });

    expect(screen.getByRole("link", { name: "Tools" })).toHaveAttribute(
      "href",
      "/w/acme-pay/tools",
    );
    expect(screen.queryByRole("link", { name: "Back to Get started" })).not.toBeInTheDocument();
    expect(document.documentElement.outerHTML).not.toContain("evil.example");
  });

  it("G10: a synced server without tools can be synced again", async () => {
    const server = setup();
    server.seedUpstream(WS_ID, { lastSyncedAt: "2026-12-12T00:00:00.000Z" });
    await openSetup(2);

    expect(await screen.findByText("acme-commerce has no tools")).toBeVisible();
    expect(button("Sync tools now")).toBeEnabled();
    expect(button("Open upstream")).toBeEnabled();
  });

  it.each([LOCAL, PROVIDER])("G10: with only $name there is nothing to review", async (options) => {
    const server = setup();
    server.seedUpstream(WS_ID, options);
    const { user } = await openSetup(2);

    expect(screen.getByText("Nothing to review")).toBeVisible();
    await user.click(button("Continue"));
    expect(await stepHeading(3)).toHaveFocus();
  });
});

describe("get started: agent and key", () => {
  it("G11: an agent whose grant failed is not created again after a reload", async () => {
    const server = setup();
    server.seedUpstream(WS_ID, PROVIDER);
    intercept(
      server,
      (method, url) => method === "PUT" && url.pathname.includes("/grants/"),
      () => Promise.resolve(errorResponse(500, "VF_INTERNAL")),
    );
    const app = await openSetup(3);
    await app.user.type(screen.getByLabelText("Agent name"), "support-bot");
    await app.user.type(screen.getByLabelText("Daily budget"), "25.00");
    await app.user.click(button("Create agent"));

    await app.user.click(await screen.findByRole("button", { name: "Set grant for openai" }));
    const drawer = await screen.findByRole("dialog", { name: "Grant for openai" });
    await app.user.click(button("Save grant", drawer));
    expect(await within(drawer).findByRole("alert")).toBeVisible();
    app.unmount();

    await openSetup(3, "");
    expect(await screen.findByText(/^support-bot is created\./)).toBeVisible();
    expect(screen.queryByLabelText("Agent name")).not.toBeInTheDocument();
    expect(requestsTo(server, "POST", "/agents")).toBe(1);
    const created = server.requests.find(
      ({ method, path }) => method === "POST" && path.endsWith("/agents"),
    );
    expect(created?.body).toMatchObject({ name: "support-bot", dailyBudgetMicros: 25_000_000 });
  });

  it("G11: a taken name is shown at its field", async () => {
    const server = setup();
    intercept(
      server,
      (method, url) => method === "POST" && url.pathname.endsWith("/agents"),
      () => Promise.resolve(errorResponse(409, "VF_CONFLICT")),
    );
    const { user } = await openSetup(3);
    await user.type(screen.getByLabelText("Agent name"), "support-bot");
    await user.click(button("Create agent"));

    expect(await screen.findByText(/already used in this workspace/)).toBeVisible();
    expect(screen.getByLabelText("Agent name")).toHaveFocus();
  });

  it("G12: Continue waits for a grant and an active key, and says why", async () => {
    const server = setup();
    const upstream = server.seedUpstream(WS_ID, PROVIDER);
    const agent = server.seedAgent(WS_ID, { name: "support-bot" });
    server.seedAgentKey(agent, { revokedAt: "2026-12-12T00:00:00.000Z" });
    const { user, queryClient } = await openSetup(3);
    const reason = "Set a grant and create a key first";

    expect(screen.getByRole("row", { name: /openai/ })).toHaveTextContent("No access");
    expect(button("Continue")).toBeDisabled();
    expect(screen.getByText(reason)).toBeVisible();

    server.seedGrant(agent, upstream);
    await act(() => queryClient.invalidateQueries());
    expect(await screen.findByRole("button", { name: "Edit the grant for openai" })).toBeVisible();
    expect(button("Continue")).toBeDisabled();
    expect(screen.getByText(reason)).toBeVisible();

    server.removeGrant(agent, upstream.id);
    server.seedAgentKey(agent);
    await act(() => queryClient.invalidateQueries());
    expect(await screen.findByRole("button", { name: /^Manage / })).toBeVisible();
    expect(button("Continue")).toBeDisabled();

    server.seedGrant(agent, upstream);
    await act(() => queryClient.invalidateQueries());
    await waitFor(() => {
      expect(button("Continue")).toBeEnabled();
    });
    expect(screen.queryByText(reason)).not.toBeInTheDocument();
    await user.click(button("Continue"));
    expect(await stepHeading(4)).toHaveFocus();
  });

  it("G13: the new key shows once, also when the keys can't be reloaded, and then nowhere", async () => {
    const server = setup();
    const upstream = server.seedUpstream(WS_ID, PROVIDER);
    const agent = server.seedAgent(WS_ID, { name: "support-bot" });
    server.seedGrant(agent, upstream);
    let isFailing = false;
    intercept(
      server,
      (method, url) => method === "GET" && url.pathname.endsWith("/keys"),
      (forward) =>
        isFailing ? Promise.resolve(errorResponse(400, "VF_VALIDATION_FAILED")) : forward(),
    );
    // No step in the URL: finishing step 3 must not take the key off the screen.
    const browserText = watchBrowser();
    const { user, queryClient } = openInBrowser(SETUP_URL);
    await stepHeading(3);
    await user.click(await screen.findByRole("button", { name: "Create key" }));
    const form = await screen.findByRole("dialog", { name: "Create a key for support-bot" });
    isFailing = true;
    await user.click(button("Create key", form));

    const created = await screen.findByRole("dialog", { name: "Key created for support-bot" });
    const fullKey = server.issuedAgentKeys.at(-1) ?? "no key issued";
    expect(document.documentElement.outerHTML).toContain(fullKey);
    expect(await screen.findByText("Could not load your setup")).toBeInTheDocument();
    expect(created).toBeInTheDocument();

    isFailing = false;
    await user.click(button("I’ve saved the key", created));
    await user.click(button("Retry"));
    await waitFor(() => {
      expect(button("Continue")).toBeEnabled();
    });
    await user.click(button("Continue"));
    await stepHeading(4);

    expect(shownCode()).toContain("VETOFLUX_API_KEY=<the key you copied>");
    expect(document.documentElement.outerHTML).not.toContain(fullKey);
    expect(browserText()).not.toContain(fullKey);
    expect(cacheText(queryClient)).not.toContain(fullKey);
  });

  it("G13: a key that nobody saw can be replaced: one more key is offered, but not a third", async () => {
    const { server, agent } = setupReady();
    intercept(
      server,
      (method, url) => method === "POST" && url.pathname.endsWith("/keys"),
      async (forward) => {
        await forward();
        throw new TypeError("offline");
      },
    );
    const { user } = await openSetup(3);

    expect(await screen.findByText(/If nobody saved it, create another key/)).toBeVisible();
    await user.click(button("Create another key"));
    const form = await screen.findByRole("dialog", { name: `Create a key for ${agent.name}` });
    await user.click(button("Create key", form));
    await user.click(await within(form).findByText("Close"));

    await waitFor(() => {
      expect(screen.getAllByRole("button", { name: /^Manage / })).toHaveLength(2);
    });
    expect(screen.queryByRole("button", { name: "Create another key" })).not.toBeInTheDocument();
    expect(screen.getByText(/revoke the one that nobody saved/)).toBeVisible();
  });

  it("G12: Set grant shows access that someone gave meanwhile, not an empty form", async () => {
    const server = setup();
    const upstream = server.seedUpstream(WS_ID);
    server.seedTool(WS_ID, { upstreamId: upstream.id, name: "list_orders", approved: 1 });
    const agent = server.seedAgent(WS_ID, { name: "support-bot" });
    const { user } = await openSetup(3);
    const open = await screen.findByRole("button", { name: "Set grant for acme-commerce" });
    server.seedGrant(agent, upstream, { toolScope: "listed", allowedToolNames: ["list_orders"] });
    await user.click(open);

    const drawer = await screen.findByRole("dialog", { name: "Grant for acme-commerce" });
    expect(await within(drawer).findByRole("checkbox", { name: "list_orders" })).toBeChecked();
  });

  it("G12: a grant form that is still loading never opens over the dialog for a new key", async () => {
    const server = setup();
    server.seedUpstream(WS_ID, PROVIDER);
    const agent = server.seedAgent(WS_ID, { name: "support-bot" });
    const { user } = await openSetup(3);
    const open = await screen.findByRole("button", { name: "Set grant for openai" });
    const gate = createGate();
    let answered = 0;
    intercept(
      server,
      (method, url) => method === "GET" && url.pathname.endsWith(`/agents/${agent.id}`),
      async (forward) => {
        await gate.wait;
        answered += 1;
        return forward();
      },
    );
    await user.click(open);
    await user.click(button("Create key"));
    const dialog = await screen.findByRole("dialog", { name: "Create a key for support-bot" });
    gate.open();
    await waitFor(() => {
      expect(answered).toBe(1);
    });
    await new Promise((resolve) => setTimeout(resolve, 100));

    expect(screen.getAllByRole("dialog")).toEqual([dialog]);
  });

  it("G12: when the agent is archived, its grant form closes and never saves for the next one", async () => {
    const server = setup();
    server.seedUpstream(WS_ID, PROVIDER);
    const first = server.seedAgent(WS_ID, { name: "support-bot" });
    const second = server.seedAgent(WS_ID, { name: "billing-bot" });
    // The next agent is already loaded, so nothing but its id tells the two apart.
    const { user, queryClient } = renderApp({
      initialEntries: [`/w/acme-pay/agents/${second.id}`],
    });
    await screen.findByRole("heading", { level: 1, name: "billing-bot" });
    await user.click(await screen.findByRole("button", { name: /^Get started/ }));
    await user.click(stepButton(3));
    await user.click(await screen.findByRole("button", { name: "Set grant for openai" }));
    await screen.findByRole("dialog", { name: "Grant for openai" });

    first.archivedAt = "2026-12-20T10:00:00.000Z";
    await act(() => queryClient.invalidateQueries());

    expect(await screen.findByText("Setup is now about billing-bot")).toBeVisible();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(writes(server)).toEqual([]);
  });

  it("G17: with two agents, names the oldest and links to the others", async () => {
    const server = setup();
    server.seedUpstream(WS_ID, PROVIDER);
    server.seedAgent(WS_ID, { name: "support-bot" });
    server.seedAgent(WS_ID, { name: "billing-bot" });
    await openSetup(3);

    expect(await screen.findByText(/^support-bot is created\./)).toBeVisible();
    expect(screen.getByRole("link", { name: "Agents" })).toHaveAttribute(
      "href",
      "/w/acme-pay/agents",
    );
    expect(document.body).not.toHaveTextContent("billing-bot");
  });
});

describe("get started: connect your code", () => {
  it("G14: offers only what the agent has a grant for", async () => {
    const { server, agent, upstream } = setupReady();
    const { queryClient } = await openSetup(4);
    const choices = () =>
      within(screen.getByRole("group", { name: "How your code connects" }))
        .getAllByRole("button")
        .map((choice) => choice.textContent);
    expect(choices()).toEqual(["MCP client", "MCP config file"]);

    server.seedGrant(agent, server.seedUpstream(WS_ID, PROVIDER));
    await act(() => queryClient.invalidateQueries());
    await waitFor(() => {
      expect(choices()).toEqual(["MCP client", "OpenAI SDK", "MCP config file"]);
    });

    server.removeGrant(agent, upstream.id);
    await act(() => queryClient.invalidateQueries());
    await waitFor(() => {
      expect(choices()).toEqual(["OpenAI SDK"]);
    });
    expect(shownCode()).toContain('os.environ["VETOFLUX_URL"] + "/v1"');
  });

  it("G14: says that a local server has no wrapper yet", async () => {
    setupReady(LOCAL);
    await openSetup(4);

    expect(screen.getByText("The stdio wrapper is not available yet")).toBeVisible();
    expect(shownCode()).toBe("");
  });

  it("G14: escapes names and URLs in every language, and keeps the URL out of the shell", async () => {
    const url = `https://evil.example/"+__import__('os')+"\\\n\`$(id)\``;
    const name = `a"b'c$(id)\`\\`;
    setupReady({ name, baseUrl: url });
    const { user } = await openSetup(4);
    const path = `/mcp/${encodeURIComponent(name)}`;

    expect(shownCode()).toContain(`- url = ${JSON.stringify(url)}\n`);
    expect(shownCode()).toContain(`+ url = os.environ["VETOFLUX_URL"] + ${JSON.stringify(path)}`);
    await user.click(screen.getByRole("tab", { name: "TypeScript" }));
    expect(shownCode()).toContain(`- const url = ${JSON.stringify(url)};\n`);
    expect(shownCode()).toContain(JSON.stringify(path));

    await user.click(screen.getByRole("tab", { name: "cURL" }));
    expect(shownCode()).not.toContain("evil.example");
    expect(shownCode()).not.toMatch(/\$\(id\)|`/);

    await user.click(button("MCP config file"));
    const config: unknown = JSON.parse(shownCode());
    expect(config).toEqual({
      mcpServers: {
        [name]: {
          url: `https://gateway.vetoflux.dev${path}`,
          headers: { Authorization: "Bearer <the key you copied>" },
        },
      },
    });
  });

  it.each(["https://gateway.acmepay.in", "http://localhost:8080"])(
    "G14: the snippets use the configured gateway %s",
    async (gateway) => {
      vi.stubEnv("VITE_GATEWAY_URL", gateway);
      setupReady();
      await openSetup(4);

      expect(shownCode()).toContain(`VETOFLUX_URL=${gateway}\n`);
    },
  );

  it.each([
    "http://gateway.acmepay.in",
    "https://gateway.acmepay.in/path",
    "https://user@gateway.acmepay.in",
    "http://localhost.evil.example",
    "javascript:alert(1)",
    "gateway",
    "https://$(id).dev",
    "https://`id`.dev",
    "https://a;id.dev",
  ])("G14: shows no snippet for the unusable gateway %s", async (gateway) => {
    vi.stubEnv("VITE_GATEWAY_URL", gateway);
    setupReady();
    await openSetup(4);

    expect(screen.getByText("The gateway address is not configured")).toBeVisible();
    expect(shownCode()).toBe("");
  });

  it.each([
    { name: "revoked", key: { revokedAt: "2026-12-12T00:00:00.000Z" } },
    { name: "expired", key: { expiresAt: "2026-12-12T00:00:00.000Z" } },
  ])("G15: with only a $name key, asks for a key and does not wait for a call", async ({ key }) => {
    const server = setup();
    const agent = server.seedAgent(WS_ID, { name: "support-bot" });
    server.seedGrant(agent, server.seedUpstream(WS_ID));
    server.seedAgentKey(agent, key);
    await openSetup(4);

    expect(await screen.findByText("Set a grant and create a key first")).toBeVisible();
    expect(screen.queryByText("Waiting for the first call")).not.toBeInTheDocument();
    expect(shownCode()).toBe("");
  });

  it("G15: a key that was used and then revoked still counts as the first call", async () => {
    const server = setup();
    const agent = server.seedAgent(WS_ID, { name: "support-bot" });
    server.seedGrant(agent, server.seedUpstream(WS_ID));
    server.seedAgentKey(agent, {
      lastUsedAt: "2026-12-11T00:00:00.000Z",
      revokedAt: "2026-12-12T00:00:00.000Z",
    });
    await openSetup(4);

    expect(await screen.findByText("First call received")).toBeVisible();
  });

  it("G14: copies only the new lines, and says so", async () => {
    setupReady();
    const { user } = await openSetup(4);
    await user.click(button("Copy code"));

    expect(await screen.findByRole("button", { name: "Copied" })).toBeVisible();
    const copied = await navigator.clipboard.readText();
    expect(copied).toMatch(/^url = os\.environ/);
    expect(copied).not.toContain("mcp.acmepay.in");
  });

  it("G15: waits for the first call, and reads the keys again when the window gets focus", async () => {
    const { server, agent } = setupReady();
    const { user } = await openSetup(4);
    expect(screen.getByText("Waiting for the first call")).toBeVisible();
    expect(screen.getByText(/A first call can take a while to show here\./)).toBeVisible();
    expect(stepButton(4)).not.toHaveTextContent("done");
    expect(sidebarItem()).toHaveTextContent(/^Get started1$/);

    server.seedAgentKey(agent, { lastUsedAt: new Date().toISOString() });
    act(() => {
      document.dispatchEvent(new Event("visibilitychange", { bubbles: true }));
    });

    expect(await screen.findByText("First call received")).toBeVisible();
    expect(screen.getByText(/^support-bot’s key was used today at \d\d:\d\d\./)).toBeVisible();
    expect(screen.getByText("4 of 4 done")).toBeVisible();
    await user.click(button("Finish"));
    expect(await screen.findByRole("heading", { level: 1, name: "support-bot" })).toBeVisible();
    await waitFor(() => {
      expect(sidebarItem()).toBeNull();
    });
  });
});

describe("get started: landing", () => {
  it.each(["Skip", "Send"])("G16: after a new workspace, %s opens Get started", async (choice) => {
    setup();
    const { user } = renderApp({ initialEntries: ["/new"] });
    await user.type(await screen.findByLabelText(/workspace name/i), "Acme Labs");
    await user.click(button(/create workspace/i));
    await screen.findByRole("heading", { name: /invite your team/i });
    if (choice === "Send") {
      await user.type(screen.getByLabelText(/^email$/i), "rahul@acmepay.in");
      await user.click(button(/send/i));
    } else {
      await user.click(button(/skip for now/i));
    }

    expect(await stepHeading(1)).toBeVisible();
    expect(screen.getByText("0 of 4 done")).toBeVisible();
    expect(screen.getByRole("button", { name: /acme labs/i })).toBeVisible();
  });
});
