import { inspect } from "node:util";
import { onlineManager, type QueryClient } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../../src/app/app.tsx";
import {
  FakeApiServer,
  type FakeAgentRecord,
  type SeedAgentOptions,
} from "../fakes/fake-api-server.ts";
import { createTestQueryClient, renderApp, type IRenderedApp } from "../support/render-app.tsx";

const WS_ID = "ws_00000000-0000-4000-8000-000000000001";
const AGENTS_API = `/api/v1/workspaces/${WS_ID}/agents`;
const AGENTS_URL = "/w/acme-pay/agents";
const MISSING_AGENT_ID = "agt_00000000-0000-4000-8000-00000000dead";

type Role = "owner" | "admin" | "approver" | "viewer";

interface IPage {
  readonly user: UserEvent;
}

function setup(role: Role = "owner"): FakeApiServer {
  const server = new FakeApiServer({ delayMs: 10 });
  vi.stubGlobal("fetch", server.fetch);
  const member = server.seedUser({
    email: "arjun@acmepay.in",
    display_name: "Arjun Menon",
    workspaces: [{ id: WS_ID, slug: "acme-pay", name: "Acme Pay", role }],
  });
  server.seedSession(member);
  return server;
}

function seedAgent(server: FakeApiServer, options: SeedAgentOptions = {}): FakeAgentRecord {
  return server.seedAgent(WS_ID, { name: "support-bot", ...options });
}

/** Sends one method and path to `handler`; every other request reaches the fake as usual. */
function intercept(
  server: FakeApiServer,
  method: string,
  path: string,
  handler: (forward: () => Promise<Response>) => Promise<Response>,
): void {
  vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => {
    const request = input instanceof Request ? input : null;
    const url = new URL(
      typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url,
    );
    const sentMethod = (init?.method ?? request?.method ?? "GET").toUpperCase();
    const forward = () => server.fetch(input, init);
    return sentMethod === method && url.pathname === path ? handler(forward) : forward();
  });
}

function validationResponse(
  marker: string,
  details: readonly { field: string; rule: string }[],
): Response {
  return new Response(
    JSON.stringify({
      statusCode: 400,
      message: marker,
      error: {
        code: "VF_VALIDATION_FAILED",
        ruleId: null,
        requestId: "req_validation",
        retryable: false,
        details,
      },
    }),
    { status: 400, headers: { "content-type": "application/json" } },
  );
}

function createGate(): { readonly wait: Promise<void>; readonly open: () => void } {
  let open: () => void = () => {};
  const wait = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { wait, open };
}

function bodiesOf(server: FakeApiServer, method: string): unknown[] {
  return server.requests
    .filter((req) => req.method === method && req.path.startsWith(`/api/v1/workspaces/${WS_ID}/`))
    .map((req) => req.body);
}

function openList(): IRenderedApp {
  return renderApp({ initialEntries: [AGENTS_URL] });
}

async function openAgent(agent: FakeAgentRecord, search = ""): Promise<IRenderedApp> {
  const app = renderApp({ initialEntries: [`${AGENTS_URL}/${agent.id}${search}`] });
  await screen.findByRole("heading", { level: 1, name: agent.name });
  return app;
}

// renderApp uses a MemoryRouter, which never touches the address bar: this one uses the real one.
function openInBrowser(path: string): { user: UserEvent; queryClient: QueryClient } {
  window.history.replaceState(null, "", path);
  const queryClient = createTestQueryClient();
  const user = userEvent.setup();
  render(<App apiBaseUrl="http://localhost:3000" queryClient={queryClient} />);
  return { user, queryClient };
}

function button(name: RegExp | string, scope?: HTMLElement): HTMLElement {
  const queries = scope === undefined ? screen : within(scope);
  return queries.getByRole("button", { name });
}

function field(label: string, scope?: HTMLElement): HTMLElement {
  const queries = scope === undefined ? screen : within(scope);
  return queries.getByLabelText(label);
}

async function replaceText(page: IPage, input: HTMLElement, text: string): Promise<void> {
  await page.user.clear(input);
  if (text !== "") {
    await page.user.type(input, text);
  }
}

async function openCreateAgent(page: IPage): Promise<HTMLElement> {
  // The empty state replaces the loading state's button, so a click before that can be lost.
  await screen.findByText(/no agents yet|daily budgets count only/i);
  await page.user.click(await screen.findByRole("button", { name: /^create agent$/i }));
  return screen.findByRole("dialog", { name: /^create agent$/i });
}

async function openCreateKey(page: IPage): Promise<HTMLElement> {
  await page.user.click(await screen.findByRole("button", { name: /^create key$/i }));
  return screen.findByRole("dialog", { name: /^create a key for support-bot$/i });
}

async function createKey(
  page: IPage,
  server: FakeApiServer,
): Promise<{ readonly dialog: HTMLElement; readonly secret: string }> {
  const form = await openCreateKey(page);
  await page.user.click(button(/^create key$/i, form));
  const dialog = await screen.findByRole("dialog", { name: /^key created for support-bot$/i });
  const secret = server.issuedAgentKeys.at(-1);
  if (secret === undefined) {
    throw new Error("the fake issued no key");
  }
  return { dialog, secret };
}

function cachedState(queryClient: QueryClient): string {
  return JSON.stringify([
    ...queryClient
      .getQueryCache()
      .getAll()
      .map((query) => query.state),
    ...queryClient
      .getMutationCache()
      .getAll()
      .map((mutation) => mutation.state),
  ]);
}

/** A date input value, `days` from today in local time. */
function dateFromToday(days: number): string {
  const date = new Date();
  date.setDate(date.getDate() + days);
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${String(date.getFullYear())}-${month}-${day}`;
}

function pause(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});

describe("agents: list and create", () => {
  it("A1: the list shows a loading state, then the empty state with exactly one Create agent", async () => {
    const server = setup();
    const gate = createGate();
    intercept(server, "GET", AGENTS_API, async (forward) => {
      await gate.wait;
      return forward();
    });

    openList();
    expect(await screen.findByLabelText("Loading agents")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: /no agents yet/i })).not.toBeInTheDocument();
    gate.open();

    expect(await screen.findByRole("heading", { name: /no agents yet/i })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "Agents" })).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /^create agent$/i })).toHaveLength(1);
  });

  it("A1: rows show the name link, environment, status, budget and calls per day", async () => {
    const server = setup();
    seedAgent(server, { dailyBudgetMicros: 25_000_000, maxCallsPerDay: 5000 });
    seedAgent(server, { name: "billing-bot", environment: "staging", status: "paused" });

    openList();

    const first = await screen.findByRole("row", { name: /support-bot/i });
    expect(within(first).getByRole("link", { name: "support-bot" })).toBeInTheDocument();
    expect(first).toHaveTextContent(/production/i);
    expect(first).toHaveTextContent(/active/i);
    expect(first).toHaveTextContent("$25.00");
    expect(first).toHaveTextContent("5,000");
    const second = screen.getByRole("row", { name: /billing-bot/i });
    expect(second).toHaveTextContent(/staging/i);
    expect(second).toHaveTextContent(/paused/i);
    expect(within(second).getAllByText("No cap")).toHaveLength(2);
    for (const name of ["Agent", "Environment", "Status", "Daily budget", "Calls per day"]) {
      expect(screen.getByRole("columnheader", { name })).toBeInTheDocument();
    }
  });

  it("A2: a list failure shows a banner, and Retry loads the list", async () => {
    const server = setup();
    seedAgent(server);
    let failing = true;
    intercept(server, "GET", AGENTS_API, (forward) =>
      failing ? Promise.reject(new TypeError("Failed to fetch")) : forward(),
    );

    const app = openList();

    expect(
      await screen.findByText(/could not load agents/i, {}, { timeout: 5000 }),
    ).toBeInTheDocument();
    expect(screen.getByText(/check your connection, then try again\./i)).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: /no agents yet/i })).not.toBeInTheDocument();
    failing = false;
    await app.user.click(button(/^retry$/i));
    expect(await screen.findByRole("link", { name: "support-bot" })).toBeInTheDocument();
  });

  it("A6: a name with capitals and spaces shows the pattern error and sends nothing", async () => {
    const server = setup();
    const app = openList();
    const dialog = await openCreateAgent(app);

    await app.user.type(field("Name", dialog), "Support Bot");
    await app.user.click(button(/^create agent$/i, dialog));

    expect(
      await within(dialog).findByText(/use 2 to 50 lowercase letters, numbers and dashes/i),
    ).toBeInTheDocument();
    expect(server.requestCount("POST", AGENTS_API)).toBe(0);
  });

  it("A7: a taken name (409) shows the error under the name and keeps the dialog filled", async () => {
    const server = setup();
    seedAgent(server);
    const app = openList();
    await screen.findByRole("link", { name: "support-bot" });
    const dialog = await openCreateAgent(app);

    await app.user.type(field("Name", dialog), "support-bot");
    await app.user.click(button(/^create agent$/i, dialog));

    expect(
      await within(dialog).findByText(/that name is already used in this workspace\./i),
    ).toBeInTheDocument();
    expect(screen.getByRole("dialog", { name: /^create agent$/i })).toBeInTheDocument();
    expect(field("Name", dialog)).toHaveValue("support-bot");
  });

  it("A8: creating sends the defaults 600, 3 and 120 and the agent appears in the list", async () => {
    const server = setup();
    const app = openList();
    const dialog = await openCreateAgent(app);
    expect(field("Environment", dialog)).toHaveValue("production");

    await app.user.type(field("Name", dialog), "support-bot");
    await app.user.click(button(/^create agent$/i, dialog));

    expect(await screen.findByRole("link", { name: "support-bot" })).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(bodiesOf(server, "POST")).toEqual([
      expect.objectContaining({
        name: "support-bot",
        environment: "production",
        maxCallsPerMinute: 600,
        maxIdenticalCalls: 3,
        loopWindowSeconds: 120,
      }),
    ]);
  });

  it("A8: the chosen environment, budget and calls per day are sent and shown", async () => {
    const server = setup();
    const app = openList();
    const dialog = await openCreateAgent(app);

    await app.user.type(field("Name", dialog), "support-bot");
    await app.user.type(field("Description", dialog), "Answers tickets");
    await app.user.selectOptions(field("Environment", dialog), "staging");
    await app.user.type(field("Daily budget (USD)", dialog), "25");
    await app.user.type(field("Calls per day", dialog), "5000");
    await app.user.click(button(/^create agent$/i, dialog));

    const row = await screen.findByRole("row", { name: /support-bot/i });
    expect(row).toHaveTextContent("$25.00");
    expect(row).toHaveTextContent("5,000");
    expect(bodiesOf(server, "POST")).toEqual([
      expect.objectContaining({
        description: "Answers tickets",
        environment: "staging",
        dailyBudgetMicros: 25_000_000,
        maxCallsPerDay: 5000,
      }),
    ]);
  });

  it("A12: a budget with 3 decimals in the create dialog shows the money error and sends nothing", async () => {
    const server = setup();
    const app = openList();
    const dialog = await openCreateAgent(app);

    await app.user.type(field("Name", dialog), "support-bot");
    await app.user.type(field("Daily budget (USD)", dialog), "1.234");
    await app.user.click(button(/^create agent$/i, dialog));

    expect(await within(dialog).findByText(/at most 2 decimals, like 25\.00/i)).toBeInTheDocument();
    expect(server.requestCount("POST", AGENTS_API)).toBe(0);
  });

  it("A13: a 400 on create shows our copy for the field, never the server message", async () => {
    const server = setup();
    intercept(server, "POST", AGENTS_API, () =>
      Promise.resolve(
        validationResponse("SERVER_MARKER_A13", [{ field: "name", rule: "pattern" }]),
      ),
    );
    const app = openList();
    const dialog = await openCreateAgent(app);

    await app.user.type(field("Name", dialog), "support-bot");
    await app.user.click(button(/^create agent$/i, dialog));

    expect(
      await within(dialog).findByText(/use 2 to 50 lowercase letters, numbers and dashes/i),
    ).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent("SERVER_MARKER_A13");
  });
});

describe("agents: detail, limits and lifecycle", () => {
  it.each(["agt_123", "not-an-id", `agt_${"z".repeat(36)}`])(
    "A3: the malformed agent id %s shows Agent not found without a request",
    async (badId) => {
      const server = setup();
      const app = renderApp({ initialEntries: [`${AGENTS_URL}/${badId}`] });

      expect(await screen.findByRole("heading", { name: /agent not found/i })).toBeInTheDocument();
      expect(server.requests.filter((req) => req.path.includes("/agents/"))).toHaveLength(0);

      await app.user.click(button(/go to agents/i));
      expect(await screen.findByRole("heading", { level: 1, name: "Agents" })).toBeInTheDocument();
    },
  );

  it("A4: a 404 shows Agent not found at once, with no retry", async () => {
    const server = setup();
    renderApp({ initialEntries: [`${AGENTS_URL}/${MISSING_AGENT_ID}`] });

    expect(await screen.findByRole("heading", { name: /agent not found/i })).toBeInTheDocument();
    // Longer than the delay before a retry, so a late second request would be seen.
    await pause(1300);
    expect(server.requestCount("GET", `${AGENTS_API}/${MISSING_AGENT_ID}`)).toBe(1);
  });

  it("A5: ?tab=bogus opens Overview, and switching tabs writes ?tab=keys with replace", async () => {
    const server = setup();
    const agent = seedAgent(server);
    const app = openInBrowser(`${AGENTS_URL}/${agent.id}?tab=bogus`);

    expect(
      await screen.findByRole("tab", { name: /^overview and limits$/i, selected: true }),
    ).toBeInTheDocument();
    const entries = window.history.length;
    const pushSpy = vi.spyOn(window.history, "pushState");

    await app.user.click(screen.getByRole("tab", { name: /^keys$/i }));

    expect(await screen.findByRole("heading", { name: /api keys/i })).toBeInTheDocument();
    expect(window.location.search).toBe("?tab=keys");
    expect(window.history.length).toBe(entries);
    expect(pushSpy).not.toHaveBeenCalled();
  });

  it("A5: ?tab=keys opens the Keys tab", async () => {
    const server = setup();
    const agent = seedAgent(server);

    await openAgent(agent, "?tab=keys");

    expect(screen.getByRole("tab", { name: /^keys$/i, selected: true })).toBeInTheDocument();
    expect(await screen.findByRole("heading", { name: /api keys/i })).toBeInTheDocument();
  });

  it("A9: a version conflict shows the banner and the server's new values", async () => {
    const server = setup();
    const agent = seedAgent(server);
    const app = await openAgent(agent);

    agent.maxCallsPerMinute = 900;
    agent.version += 1;
    await replaceText(app, field("Calls per day"), "100");
    await app.user.click(button(/^save limits$/i));

    expect(
      await screen.findByText(/this agent changed while you were editing/i),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(field("Calls per minute")).toHaveDisplayValue("900");
    });
    expect(field("Calls per day")).toHaveDisplayValue("");
    expect(agent.maxCallsPerDay).toBeNull();

    await replaceText(app, field("Calls per day"), "100");
    await app.user.click(button(/^save limits$/i));
    await waitFor(() => {
      expect(agent.maxCallsPerDay).toBe(100);
    });
    expect(bodiesOf(server, "PATCH").at(-1)).toEqual({ maxCallsPerDay: 100, version: 2 });
  });

  it("A10: only the changed limits and the version are sent; Discard sends nothing", async () => {
    const server = setup();
    const agent = seedAgent(server);
    const app = await openAgent(agent);

    await replaceText(app, field("Calls per minute"), "50");
    await app.user.click(button(/^discard$/i));
    expect(field("Calls per minute")).toHaveDisplayValue("600");
    expect(bodiesOf(server, "PATCH")).toHaveLength(0);

    await replaceText(app, field("Calls per minute"), "100");
    await replaceText(app, field("Within (seconds)"), "60");
    await app.user.click(button(/^save limits$/i));

    await waitFor(() => {
      expect(agent.version).toBe(2);
    });
    expect(bodiesOf(server, "PATCH")).toEqual([
      { maxCallsPerMinute: 100, loopWindowSeconds: 60, version: 1 },
    ]);
  });

  it.each([
    ["25.10", 25_100_000],
    ["0.07", 70_000],
    ["", null],
  ])("A11: a daily budget of '%s' is sent as %s micros", async (dollars, micros) => {
    const server = setup();
    const agent = seedAgent(server, { dailyBudgetMicros: 1_000_000 });
    const app = await openAgent(agent);

    await replaceText(app, field("Daily budget (USD)"), dollars);
    await app.user.click(button(/^save limits$/i));

    await waitFor(() => {
      expect(bodiesOf(server, "PATCH")).toEqual([{ dailyBudgetMicros: micros, version: 1 }]);
    });
  });

  it.each(["1.234", "1e3"])(
    "A12: a budget of %s shows the field error and sends nothing",
    async (dollars) => {
      const server = setup();
      const agent = seedAgent(server);
      const app = await openAgent(agent);

      await replaceText(app, field("Session budget (USD)"), dollars);
      await app.user.click(button(/^save limits$/i));

      expect(
        await screen.findByText(/use dollars with at most 2 decimals, like 25\.00/i),
      ).toBeInTheDocument();
      expect(bodiesOf(server, "PATCH")).toHaveLength(0);
    },
  );

  it("A12: a whole number out of range shows the range error and sends nothing", async () => {
    const server = setup();
    const agent = seedAgent(server);
    const app = await openAgent(agent);

    await replaceText(app, field("Identical calls allowed"), "21");
    await app.user.click(button(/^save limits$/i));

    expect(await screen.findByText(/use a whole number from 2 to 20/i)).toBeInTheDocument();
    expect(bodiesOf(server, "PATCH")).toHaveLength(0);
  });

  it.each([
    ["maxIdenticalCalls", "range", /use a whole number from 2 to 20/i],
    ["dailyBudgetMicros", "range", /use dollars with at most 2 decimals, like 25\.00/i],
  ])("A13: a 400 on %s shows our copy, never the server message", async (apiField, rule, copy) => {
    const server = setup();
    const agent = seedAgent(server);
    intercept(server, "PATCH", `${AGENTS_API}/${agent.id}`, () =>
      Promise.resolve(validationResponse("SERVER_MARKER_A13", [{ field: apiField, rule }])),
    );
    const app = await openAgent(agent);

    await replaceText(app, field("Calls per day"), "100");
    await app.user.click(button(/^save limits$/i));

    expect(await screen.findByText(copy)).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent("SERVER_MARKER_A13");
  });

  it("A14: pause asks first, resume acts at once", async () => {
    const server = setup();
    const agent = seedAgent(server);
    const app = await openAgent(agent);
    const pauseButtons = screen.getAllByRole("button", { name: /^pause agent$/i });
    expect(pauseButtons).toHaveLength(2);

    for (const pauseButton of pauseButtons) {
      await app.user.click(pauseButton);
      const dialog = await screen.findByRole("dialog", { name: /^pause support-bot\?$/i });
      await app.user.click(button(/^cancel$/i, dialog));
    }
    expect(bodiesOf(server, "PATCH")).toHaveLength(0);

    const [headerPause] = screen.getAllByRole("button", { name: /^pause agent$/i });
    await app.user.click(headerPause ?? document.body);
    const dialog = await screen.findByRole("dialog", { name: /^pause support-bot\?$/i });
    await app.user.click(button(/^pause agent$/i, dialog));

    const resumeButtons = await screen.findAllByRole("button", { name: /^resume agent$/i });
    expect(resumeButtons).toHaveLength(2);
    await app.user.click(resumeButtons[0] ?? document.body);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    await waitFor(() => {
      expect(agent.status).toBe("active");
    });
    expect(bodiesOf(server, "PATCH")).toEqual([
      { status: "paused", version: 1 },
      { status: "active", version: 2 },
    ]);
  });

  it("A15: archive names the agent, and it is gone from the list", async () => {
    const server = setup();
    const agent = seedAgent(server);
    seedAgent(server, { name: "billing-bot" });
    const app = await openAgent(agent);

    await app.user.click(button(/^archive$/i));
    const first = await screen.findByRole("dialog", { name: /^archive support-bot\?$/i });
    expect(first).toHaveTextContent(/archiving revokes its keys/i);
    await app.user.click(button(/^cancel$/i, first));
    expect(server.requestCount("DELETE", `${AGENTS_API}/${agent.id}`)).toBe(0);

    await app.user.click(button(/^archive$/i));
    const dialog = await screen.findByRole("dialog", { name: /^archive support-bot\?$/i });
    await app.user.click(button(/^archive agent$/i, dialog));

    expect(await screen.findByRole("link", { name: "billing-bot" })).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.queryByRole("link", { name: "support-bot" })).not.toBeInTheDocument();
    });
    expect(server.requestCount("DELETE", `${AGENTS_API}/${agent.id}`)).toBe(1);
  });

  it("A16: an archived agent by URL shows the banner, disabled limits and no actions", async () => {
    const server = setup();
    const agent = seedAgent(server, { archivedAt: "2026-12-12T10:00:00.000Z" });
    server.seedAgentKey(agent, { revokedAt: "2026-12-12T10:00:00.000Z", revokeReason: "other" });
    const app = await openAgent(agent);
    const writeActions = /^(pause agent|resume agent|archive|edit|save limits|create key)$/i;

    expect(screen.getByText(/archived on /i)).toBeInTheDocument();
    expect(
      screen.getByText(/its keys are revoked\. this page is read-only\./i),
    ).toBeInTheDocument();
    for (const label of ["Daily budget (USD)", "Calls per day", "Calls per minute"]) {
      expect(field(label)).toBeDisabled();
    }
    expect(screen.queryByRole("button", { name: writeActions })).not.toBeInTheDocument();

    await app.user.click(screen.getByRole("tab", { name: /^keys$/i }));
    expect(await screen.findByText(/^revoked$/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: writeActions })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^revoke /i })).not.toBeInTheDocument();
  });

  it("A16: a 409 on save because the agent was archived turns the page read-only", async () => {
    const server = setup();
    const agent = seedAgent(server);
    const app = await openAgent(agent);

    agent.archivedAt = "2026-12-12T10:00:00.000Z";
    await replaceText(app, field("Calls per day"), "100");
    await app.user.click(button(/^save limits$/i));

    expect(await screen.findByText(/archived on /i)).toBeInTheDocument();
    await waitFor(() => {
      expect(field("Calls per day")).toBeDisabled();
    });
    expect(screen.queryByRole("button", { name: /^save limits$/i })).not.toBeInTheDocument();
  });

  it("A17: Edit details changes only description and environment", async () => {
    const server = setup();
    const agent = seedAgent(server);
    const app = await openAgent(agent);

    await app.user.click(button(/^edit$/i));
    const dialog = await screen.findByRole("dialog", { name: /^edit details$/i });
    expect(field("Name", dialog)).toBeDisabled();
    await app.user.type(field("Description", dialog), "Answers tickets");
    await app.user.selectOptions(field("Environment", dialog), "development");
    await app.user.click(button(/^save details$/i, dialog));

    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
    expect(bodiesOf(server, "PATCH")).toEqual([
      { description: "Answers tickets", environment: "development", version: 1 },
    ]);
  });
});

describe("agents: keys", () => {
  it("A18: at the key limit the dialog says to revoke one first", async () => {
    const server = setup();
    const agent = seedAgent(server);
    server.seedAgentKey(agent);
    server.seedAgentKey(agent);
    const app = await openAgent(agent, "?tab=keys");
    const dialog = await openCreateKey(app);

    await app.user.click(button(/^create key$/i, dialog));

    expect(await screen.findByText(/this agent already has two active keys/i)).toBeInTheDocument();
    expect(screen.getByText(/revoke one first\./i)).toBeInTheDocument();
    expect(server.issuedAgentKeys).toHaveLength(0);
  });

  it("A19: a double click on Create key sends one request", async () => {
    const server = setup();
    const agent = seedAgent(server);
    const gate = createGate();
    let posts = 0;
    intercept(server, "POST", `${AGENTS_API}/${agent.id}/keys`, async (forward) => {
      posts += 1;
      await gate.wait;
      return forward();
    });
    const app = await openAgent(agent, "?tab=keys");
    const dialog = await openCreateKey(app);

    await app.user.dblClick(button(/^create key$/i, dialog));
    gate.open();

    expect(
      await screen.findByRole("dialog", { name: /^key created for support-bot$/i }),
    ).toBeInTheDocument();
    expect(posts).toBe(1);
    expect(server.issuedAgentKeys).toHaveLength(1);
  });

  it("A20: after Done the key is not in the document, the query cache or the mutation cache", async () => {
    const server = setup();
    const agent = seedAgent(server);
    const app = await openAgent(agent, "?tab=keys");
    const { dialog, secret } = await createKey(app, server);
    expect(within(dialog).getByText(secret)).toBeInTheDocument();

    await app.user.click(button(/i.ve saved the key/i, dialog));

    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(document.documentElement.outerHTML).not.toContain(secret);
      expect(cachedState(app.queryClient)).not.toContain(secret);
    });
  });

  it("A21: the keys list shows the prefix only", async () => {
    const server = setup();
    const agent = seedAgent(server);
    const app = await openAgent(agent, "?tab=keys");
    expect(await screen.findByRole("heading", { name: /no keys yet/i })).toBeInTheDocument();
    const { dialog, secret } = await createKey(app, server);

    await app.user.click(button(/i.ve saved the key/i, dialog));

    const prefix = secret.slice(0, 12);
    expect(await screen.findByText(`${prefix}…`)).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent(secret);
    expect(cachedState(app.queryClient)).not.toContain(secret);
  });

  it("A22: Esc and a scrim click do not close the key dialog; only Done does", async () => {
    const server = setup();
    const agent = seedAgent(server);
    const app = await openAgent(agent, "?tab=keys");
    const { dialog, secret } = await createKey(app, server);

    await app.user.keyboard("{Escape}");
    // The scrim has no role of its own: click what lies behind and around the dialog.
    for (const outside of [dialog.previousElementSibling, dialog.parentElement, document.body]) {
      if (outside !== null) {
        await app.user.click(outside);
      }
    }

    expect(
      screen.getByRole("dialog", { name: /^key created for support-bot$/i }),
    ).toBeInTheDocument();
    expect(within(dialog).getByText(secret)).toBeInTheDocument();
    expect(within(dialog).queryByRole("button", { name: /^close/i })).not.toBeInTheDocument();
    await app.user.click(button(/i.ve saved the key/i, dialog));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("A23: the key never reaches the URL, history, storage, title, attributes or console", async () => {
    const server = setup();
    const agent = seedAgent(server);
    const consoleSpies = (
      ["log", "info", "warn", "error", "debug", "trace", "dir", "table", "group"] as const
    ).map((method) => vi.spyOn(console, method).mockImplementation(() => {}));
    const storageSpy = vi.spyOn(Storage.prototype, "setItem");
    const pushSpy = vi.spyOn(window.history, "pushState");
    const replaceSpy = vi.spyOn(window.history, "replaceState");

    const app = openInBrowser(`${AGENTS_URL}/${agent.id}?tab=keys`);
    const { dialog, secret } = await createKey(app, server);
    const attributes = [...document.querySelectorAll("*")].flatMap((element) =>
      [...element.attributes].map((attribute) => attribute.value),
    );
    expect(attributes.join(" ")).not.toContain(secret);
    await app.user.click(button(/^copy key$/i, dialog));
    await app.user.click(button(/i.ve saved the key/i, dialog));

    const written = inspect(
      [
        ...consoleSpies.map((spy) => spy.mock.calls),
        storageSpy.mock.calls,
        pushSpy.mock.calls,
        replaceSpy.mock.calls,
        window.location.href,
        window.history.state,
        document.title,
      ],
      {
        depth: Infinity,
        breakLength: Infinity,
        maxArrayLength: Infinity,
        maxStringLength: Infinity,
      },
    );
    expect(written).not.toContain(secret);
  });

  it("A24: Copy key writes the whole key to the clipboard and says Copied", async () => {
    const server = setup();
    const agent = seedAgent(server);
    const app = await openAgent(agent, "?tab=keys");
    const { dialog, secret } = await createKey(app, server);

    await app.user.click(button(/^copy key$/i, dialog));

    expect(await within(dialog).findByRole("button", { name: /copied/i })).toBeInTheDocument();
    await expect(navigator.clipboard.readText()).resolves.toBe(secret);
  });

  it.each([
    { reason: "rotated", shownReason: /· rotated/i },
    { reason: "compromised", shownReason: /· compromised/i },
  ])(
    "A25: revoke sends the reason $reason and the row shows Revoked",
    async ({ reason, shownReason }) => {
      const server = setup();
      const agent = seedAgent(server);
      const key = server.seedAgentKey(agent, { keyPrefix: "vf_live_Ab3d" });
      const app = await openAgent(agent, "?tab=keys");

      await app.user.click(await screen.findByRole("button", { name: "Revoke vf_live_Ab3d…" }));
      const dialog = await screen.findByRole("dialog", { name: "Revoke vf_live_Ab3d…?" });
      expect(field("Reason", dialog)).toHaveValue("rotated");
      // The default reason is sent without touching the select.
      if (reason !== "rotated") {
        await app.user.selectOptions(field("Reason", dialog), reason);
      }
      await app.user.click(button(/^revoke key$/i, dialog));

      const row = await screen.findByRole("row", { name: /revoked/i });
      expect(row).toHaveTextContent(shownReason);
      expect(bodiesOf(server, "POST")).toEqual([{ reason }]);
      expect(key.revokeReason).toBe(reason);
    },
  );

  it("A25: revoking an already revoked key closes the dialog, says so and refetches", async () => {
    const server = setup();
    const agent = seedAgent(server);
    const key = server.seedAgentKey(agent, { keyPrefix: "vf_live_Ab3d" });
    const app = await openAgent(agent, "?tab=keys");
    await app.user.click(await screen.findByRole("button", { name: "Revoke vf_live_Ab3d…" }));
    const dialog = await screen.findByRole("dialog", { name: "Revoke vf_live_Ab3d…?" });
    const listPath = `${AGENTS_API}/${agent.id}/keys`;
    const listsBefore = server.requestCount("GET", listPath);

    key.revokedAt = "2026-12-12T10:00:00.000Z";
    key.revokeReason = "compromised";
    await app.user.click(button(/^revoke key$/i, dialog));

    expect(await screen.findByText(/this key is already revoked/i)).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(await screen.findByRole("row", { name: /compromised/i })).toBeInTheDocument();
    expect(server.requestCount("GET", listPath)).toBeGreaterThan(listsBefore);
    expect(screen.queryByRole("button", { name: /^revoke /i })).not.toBeInTheDocument();
  });

  it("A26: active, expired and revoked keys are listed with their badges", async () => {
    const server = setup();
    const agent = seedAgent(server);
    server.seedAgentKey(agent, { keyPrefix: "vf_live_actv" });
    server.seedAgentKey(agent, {
      keyPrefix: "vf_test_expd",
      mode: "test",
      expiresAt: "2026-12-12T10:00:00.000Z",
    });
    server.seedAgentKey(agent, {
      keyPrefix: "vf_live_revk",
      revokedAt: "2026-12-12T10:00:00.000Z",
      revokeReason: "unused",
    });

    await openAgent(agent, "?tab=keys");

    const active = await screen.findByRole("row", { name: /vf_live_actv…/ });
    expect(active).toHaveTextContent(/active/i);
    expect(within(active).getAllByText("Never")).toHaveLength(2);
    expect(screen.getByRole("row", { name: /vf_test_expd…/ })).toHaveTextContent(/expired/i);
    const revoked = screen.getByRole("row", { name: /vf_live_revk…/ });
    expect(revoked).toHaveTextContent(/revoked/i);
    expect(revoked).toHaveTextContent(/12 Dec 2026 · Unused/);
    for (const name of ["Key", "Mode", "Created", "Last used", "Expires", "Status"]) {
      expect(screen.getByRole("columnheader", { name })).toBeInTheDocument();
    }
    expect(screen.getAllByRole("button", { name: /^revoke /i })).toHaveLength(1);
  });

  it("A26: the keys list shows loading, then an error with Retry, then the keys", async () => {
    const server = setup();
    const agent = seedAgent(server);
    server.seedAgentKey(agent, { keyPrefix: "vf_live_actv" });
    const gate = createGate();
    let failing = true;
    intercept(server, "GET", `${AGENTS_API}/${agent.id}/keys`, async (forward) => {
      await gate.wait;
      if (failing) {
        throw new TypeError("Failed to fetch");
      }
      return forward();
    });
    const app = await openAgent(agent, "?tab=keys");

    expect(await screen.findByLabelText("Loading keys")).toBeInTheDocument();
    gate.open();
    expect(
      await screen.findByText(/could not load keys/i, {}, { timeout: 5000 }),
    ).toBeInTheDocument();
    failing = false;
    await app.user.click(button(/^retry$/i));

    expect(await screen.findByText("vf_live_actv…")).toBeInTheDocument();
  });

  it("A34: a refused clipboard says Copy failed and keeps the whole key visible", async () => {
    const server = setup();
    const agent = seedAgent(server);
    const app = await openAgent(agent, "?tab=keys");
    const { dialog, secret } = await createKey(app, server);
    vi.spyOn(navigator.clipboard, "writeText").mockRejectedValue(new Error("denied"));

    await app.user.click(button(/^copy key$/i, dialog));

    expect(await within(dialog).findByText(/copy failed/i)).toBeInTheDocument();
    expect(within(dialog).getByText(/select the key and copy it by hand\./i)).toBeInTheDocument();
    expect(within(dialog).getByText(secret)).toBeInTheDocument();
  });

  it.each([
    ["yesterday", -1],
    ["366 days ahead", 366],
  ])("A35: an expiry of %s shows the field error and sends nothing", async (_label, days) => {
    const server = setup();
    const agent = seedAgent(server);
    const app = await openAgent(agent, "?tab=keys");
    const dialog = await openCreateKey(app);

    fireEvent.change(field("Expires on", dialog), { target: { value: dateFromToday(days) } });
    await app.user.click(button(/^create key$/i, dialog));

    expect(
      await within(dialog).findByText(/use a date from tomorrow to 365 days from today/i),
    ).toBeInTheDocument();
    expect(server.requestCount("POST", `${AGENTS_API}/${agent.id}/keys`)).toBe(0);
  });

  it("A35: a server range error on the expiry shows our copy", async () => {
    const server = setup();
    const agent = seedAgent(server);
    intercept(server, "POST", `${AGENTS_API}/${agent.id}/keys`, () =>
      Promise.resolve(
        validationResponse("SERVER_MARKER_A35", [{ field: "expiresAt", rule: "range" }]),
      ),
    );
    const app = await openAgent(agent, "?tab=keys");
    const dialog = await openCreateKey(app);

    fireEvent.change(field("Expires on", dialog), { target: { value: dateFromToday(30) } });
    await app.user.click(button(/^create key$/i, dialog));

    expect(
      await within(dialog).findByText(/use a date from tomorrow to 365 days from today/i),
    ).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent("SERVER_MARKER_A35");
  });

  it("A35: a test key with a valid expiry date sends the mode and a future time", async () => {
    const server = setup();
    const agent = seedAgent(server);
    const app = await openAgent(agent, "?tab=keys");
    const dialog = await openCreateKey(app);
    expect(within(dialog).getByRole("radio", { name: /^live/i })).toBeChecked();

    await app.user.click(within(dialog).getByRole("radio", { name: /^test/i }));
    fireEvent.change(field("Expires on", dialog), { target: { value: dateFromToday(30) } });
    await app.user.click(button(/^create key$/i, dialog));

    await screen.findByRole("dialog", { name: /^key created for support-bot$/i });
    const expiresAt = server.requests.flatMap(({ body }) =>
      typeof body === "object" && body !== null && "expiresAt" in body ? [body.expiresAt] : [],
    );
    expect(expiresAt).toHaveLength(1);
    expect(Date.parse(String(expiresAt[0]))).toBeGreaterThan(Date.now());
    expect(bodiesOf(server, "POST")).toEqual([expect.objectContaining({ mode: "test" })]);
    expect(server.issuedAgentKeys[0]).toMatch(/^vf_test_/);
  });

  it("A36: a lost answer warns that a key may exist and refetches the list", async () => {
    const server = setup();
    const agent = seedAgent(server);
    const keysPath = `${AGENTS_API}/${agent.id}/keys`;
    // The server creates the key, but its answer never arrives.
    intercept(server, "POST", keysPath, async (forward) => {
      await forward();
      throw new TypeError("Failed to fetch");
    });
    const app = await openAgent(agent, "?tab=keys");
    const dialog = await openCreateKey(app);
    const listsBefore = server.requestCount("GET", keysPath);

    await app.user.click(button(/^create key$/i, dialog));

    expect(await within(dialog).findByText(/we lost the answer/i)).toBeInTheDocument();
    expect(dialog).toHaveTextContent(
      /a key may exist that nobody has seen\. if a new key is in the list, revoke it\./i,
    );
    expect(within(dialog).queryByRole("radio")).not.toBeInTheDocument();
    expect(within(dialog).queryByLabelText("Expires on")).not.toBeInTheDocument();
    expect(within(dialog).queryByRole("button", { name: /^create key$/i })).not.toBeInTheDocument();
    await waitFor(() => {
      expect(server.requestCount("GET", keysPath)).toBeGreaterThan(listsBefore);
    });
    expect(server.requestCount("POST", keysPath)).toBe(1);

    const closeButtons = within(dialog).getAllByRole("button", { name: /^close$/i });
    await app.user.click(closeButtons.at(-1) ?? document.body);
    const prefix = (server.issuedAgentKeys[0] ?? "").slice(0, 12);
    expect(await screen.findByText(`${prefix}…`)).toBeInTheDocument();
  });
});

describe("agents: roles and shell", () => {
  it.each(["viewer", "approver"] as const)(
    "A31: a %s sees the list, the agent and its keys without any write control",
    async (role) => {
      const server = setup(role);
      const agent = seedAgent(server);
      server.seedAgentKey(agent, { keyPrefix: "vf_live_actv" });
      const app = openList();
      const link = await screen.findByRole("link", { name: "support-bot" });
      const writeActions =
        /^(create agent|pause agent|resume agent|archive|edit|save limits|create key)$/i;
      expect(screen.queryByRole("button", { name: writeActions })).not.toBeInTheDocument();

      await app.user.click(link);
      await screen.findByRole("heading", { level: 1, name: "support-bot" });
      expect(screen.queryByRole("button", { name: writeActions })).not.toBeInTheDocument();
      expect(field("Calls per day")).toBeDisabled();
      expect(field("Daily budget (USD)")).toBeDisabled();

      await app.user.click(screen.getByRole("tab", { name: /^keys$/i }));
      expect(await screen.findByText("vf_live_actv…")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: writeActions })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /^revoke /i })).not.toBeInTheDocument();
    },
  );

  it("A31: an admin does get the write controls", async () => {
    const server = setup("admin");
    const agent = seedAgent(server);
    server.seedAgentKey(agent, { keyPrefix: "vf_live_actv" });
    const app = await openAgent(agent);

    expect(button(/^edit$/i)).toBeInTheDocument();
    expect(button(/^archive$/i)).toBeInTheDocument();
    await app.user.click(screen.getByRole("tab", { name: /^keys$/i }));
    expect(await screen.findByRole("button", { name: "Revoke vf_live_actv…" })).toBeInTheDocument();
    expect(button(/^create key$/i)).toBeInTheDocument();
  });

  it("A32: the sidebar shows the live items, and the active item and breadcrumb follow the route", async () => {
    const server = setup();
    seedAgent(server);
    const app = renderApp({ initialEntries: ["/w/acme-pay/settings/members"] });
    const breadcrumb = () => screen.getByRole("navigation", { name: "Breadcrumb" });

    await screen.findByRole("heading", { name: /^settings$/i });
    expect(button(/^settings$/i)).toHaveAttribute("aria-current", "page");
    expect(button(/^agents$/i)).not.toHaveAttribute("aria-current");
    expect(breadcrumb()).toHaveTextContent(/^Settings\s*Members$/);
    expect(button(/^upstreams$/i)).not.toHaveAttribute("aria-current");
    expect(button(/^tools$/i)).not.toHaveAttribute("aria-current");
    expect(screen.queryByRole("button", { name: /^policies/i })).not.toBeInTheDocument();

    await app.user.click(button(/^agents$/i));
    const link = await screen.findByRole("link", { name: "support-bot" });
    expect(button(/^agents$/i)).toHaveAttribute("aria-current", "page");
    expect(button(/^settings$/i)).not.toHaveAttribute("aria-current");
    expect(breadcrumb()).toHaveTextContent(/^Configure\s*Agents$/);

    await app.user.click(link);
    await screen.findByRole("heading", { level: 1, name: "support-bot" });
    expect(button(/^agents$/i)).toHaveAttribute("aria-current", "page");
    expect(breadcrumb()).toHaveTextContent(/^Agents\s*support-bot$/);
  });

  it("A32: the breadcrumb of a missing agent ends in Not found", async () => {
    setup();
    renderApp({ initialEntries: [`${AGENTS_URL}/${MISSING_AGENT_ID}`] });

    await screen.findByRole("heading", { name: /agent not found/i });

    expect(screen.getByRole("navigation", { name: "Breadcrumb" })).toHaveTextContent(
      /^Agents\s*Not found$/,
    );
  });

  it("A32: arrow keys move between the detail tabs", async () => {
    const server = setup();
    const agent = seedAgent(server);
    const app = await openAgent(agent);
    await app.user.click(screen.getByRole("tab", { name: /^overview and limits$/i }));

    await app.user.keyboard("{ArrowRight}");
    const keys = screen.getByRole("tab", { name: /^keys$/i });
    expect(keys).toHaveAttribute("aria-selected", "true");
    expect(keys).toHaveFocus();

    await app.user.keyboard("{ArrowLeft}");
    expect(screen.getByRole("tab", { name: /^overview and limits$/i })).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });

  it("A33: a 403 on save says the role doesn't allow it and refetches the role", async () => {
    const server = setup();
    const agent = seedAgent(server);
    const app = await openAgent(agent);
    await replaceText(app, field("Calls per day"), "100");
    const workspacePath = `/api/v1/workspaces/${WS_ID}`;
    const meBefore = server.requestCount("GET", "/api/v1/me");
    const workspaceBefore = server.requestCount("GET", workspacePath);

    server.failNextWith(403, "VF_FORBIDDEN");
    await app.user.click(button(/^save limits$/i));

    expect(await screen.findByText(/your role doesn.t allow this/i)).toBeInTheDocument();
    await waitFor(() => {
      expect(server.requestCount("GET", "/api/v1/me")).toBeGreaterThan(meBefore);
      expect(server.requestCount("GET", workspacePath)).toBeGreaterThan(workspaceBefore);
    });
    expect(agent.maxCallsPerDay).toBeNull();
  });

  it("A33: a 403 on Create key says the role doesn't allow it and refetches the role", async () => {
    const server = setup();
    const agent = seedAgent(server);
    const app = await openAgent(agent, "?tab=keys");
    const dialog = await openCreateKey(app);
    const meBefore = server.requestCount("GET", "/api/v1/me");

    server.failNextWith(403, "VF_FORBIDDEN");
    await app.user.click(button(/^create key$/i, dialog));

    expect(await screen.findByText(/your role doesn.t allow this/i)).toBeInTheDocument();
    await waitFor(() => {
      expect(server.requestCount("GET", "/api/v1/me")).toBeGreaterThan(meBefore);
    });
    expect(server.issuedAgentKeys).toHaveLength(0);
  });
});

describe("agents: writes whose result is late, lost or unknown", () => {
  const LOST_ANSWER = /we lost the answer/i;

  /** The server applies the write, but its answer never arrives. */
  function loseAnswer(server: FakeApiServer, method: string, path: string): void {
    intercept(server, method, path, async (forward) => {
      await forward();
      throw new TypeError("Failed to fetch");
    });
  }

  it("A42: revoke cannot be closed while it runs, so its failure is shown", async () => {
    const server = setup();
    const agent = seedAgent(server);
    const key = server.seedAgentKey(agent, { keyPrefix: "vf_live_Ab3d" });
    const gate = createGate();
    intercept(server, "POST", `/api/v1/workspaces/${WS_ID}/keys/${key.id}/revoke`, async () => {
      await gate.wait;
      return new Response("{}", { status: 500 });
    });
    const app = await openAgent(agent, "?tab=keys");
    await app.user.click(await screen.findByRole("button", { name: "Revoke vf_live_Ab3d…" }));
    const dialog = await screen.findByRole("dialog", { name: "Revoke vf_live_Ab3d…?" });
    await app.user.click(button(/^revoke key$/i, dialog));

    await app.user.keyboard("{Escape}");
    await app.user.click(button(/^close$/i, dialog));
    expect(dialog).toBeInTheDocument();

    gate.open();
    expect(await within(dialog).findByText(/something went wrong/i)).toBeInTheDocument();
    await app.user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it.each([
    { open: "Pause agent", opens: /^pause agent/i, confirm: /^pause agent$/i, method: "PATCH" },
    { open: "Archive", opens: /^archive/i, confirm: /^archive agent$/i, method: "DELETE" },
    { open: "Edit", opens: /^edit/i, confirm: /^save details$/i, method: "PATCH" },
  ])("A42: Esc does not close $open while it runs", async ({ open, opens, confirm, method }) => {
    const server = setup();
    const agent = seedAgent(server);
    const gate = createGate();
    intercept(server, method, `${AGENTS_API}/${agent.id}`, async () => {
      await gate.wait;
      return new Response("{}", { status: 500 });
    });
    const app = await openAgent(agent);
    const [opener] = screen.getAllByRole("button", { name: opens });
    await app.user.click(opener ?? document.body);
    const dialog = await screen.findByRole("dialog");
    if (open === "Edit") {
      await replaceText(app, field("Description", dialog), "Answers tickets");
    }
    await app.user.click(button(confirm, dialog));

    await app.user.keyboard("{Escape}");
    expect(dialog).toBeInTheDocument();

    gate.open();
    expect(await within(dialog).findByText(/something went wrong/i)).toBeInTheDocument();
  });

  it("A42: Esc does not close Create agent while it runs", async () => {
    const server = setup();
    const gate = createGate();
    intercept(server, "POST", AGENTS_API, async () => {
      await gate.wait;
      return new Response("{}", { status: 500 });
    });
    const app = openList();
    const dialog = await openCreateAgent(app);
    await replaceText(app, field("Name", dialog), "billing-bot");
    await app.user.click(button(/^create agent$/i, dialog));

    await app.user.keyboard("{Escape}");
    expect(dialog).toBeInTheDocument();

    gate.open();
    expect(await within(dialog).findByText(/something went wrong/i)).toBeInTheDocument();
  });

  it("A42: a failed save of the limits is shown after a switch to the Keys tab", async () => {
    const server = setup();
    const agent = seedAgent(server);
    const gate = createGate();
    intercept(server, "PATCH", `${AGENTS_API}/${agent.id}`, async () => {
      await gate.wait;
      return new Response("{}", { status: 500 });
    });
    const app = await openAgent(agent);
    await replaceText(app, field("Calls per day"), "100");
    await app.user.click(button(/^save limits$/i));
    await app.user.click(screen.getByRole("tab", { name: /^keys$/i }));

    gate.open();

    expect(await screen.findByText(/something went wrong/i)).toBeInTheDocument();
  });

  it("A42: limits refused by the server are shown after a switch to the Keys tab", async () => {
    const server = setup();
    const agent = seedAgent(server);
    const gate = createGate();
    intercept(server, "PATCH", `${AGENTS_API}/${agent.id}`, async () => {
      await gate.wait;
      return validationResponse("refused", [{ field: "maxCallsPerDay", rule: "range" }]);
    });
    const app = await openAgent(agent);
    await replaceText(app, field("Calls per day"), "100");
    await app.user.click(button(/^save limits$/i));
    await app.user.click(screen.getByRole("tab", { name: /^keys$/i }));

    gate.open();

    expect(await screen.findByText("The limits were not saved")).toBeInTheDocument();
  });

  it("A42: a refusal that names no known field is still explained after a tab switch", async () => {
    const server = setup();
    const agent = seedAgent(server);
    const gate = createGate();
    intercept(server, "PATCH", `${AGENTS_API}/${agent.id}`, async () => {
      await gate.wait;
      return validationResponse("refused", [{ field: "somethingNew", rule: "range" }]);
    });
    const app = await openAgent(agent);
    await replaceText(app, field("Calls per day"), "100");
    await app.user.click(button(/^save limits$/i));
    await app.user.click(screen.getByRole("tab", { name: /^keys$/i }));

    gate.open();

    expect(await screen.findByText(/something went wrong/i)).toBeInTheDocument();
    expect(screen.queryByText(/were not saved/)).not.toBeInTheDocument();
  });

  it("A42: several refused limits are shown as separate sentences after a tab switch", async () => {
    const server = setup();
    const agent = seedAgent(server);
    const gate = createGate();
    intercept(server, "PATCH", `${AGENTS_API}/${agent.id}`, async () => {
      await gate.wait;
      return validationResponse("refused", [
        { field: "dailyBudgetMicros", rule: "range" },
        { field: "maxCallsPerDay", rule: "range" },
      ]);
    });
    const app = await openAgent(agent);
    await replaceText(app, field("Calls per day"), "100");
    await app.user.click(button(/^save limits$/i));
    await app.user.click(screen.getByRole("tab", { name: /^keys$/i }));

    gate.open();

    expect(
      await screen.findByText(/like 25\.00\. Use a whole number from .*\d\.$/),
    ).toBeInTheDocument();
  });

  it("A43: a lost answer on resume does not claim failure, and the page shows the real status", async () => {
    const server = setup();
    const agent = seedAgent(server, { status: "paused" });
    loseAnswer(server, "PATCH", `${AGENTS_API}/${agent.id}`);
    const app = await openAgent(agent);

    await app.user.click(
      screen.getAllByRole("button", { name: /^resume agent$/i })[0] ?? document.body,
    );

    expect(await screen.findByText(LOST_ANSWER)).toBeInTheDocument();
    expect(screen.queryByText(/can.t reach vetoflux/i)).not.toBeInTheDocument();
    expect(await screen.findAllByRole("button", { name: /^pause agent$/i })).toHaveLength(2);
  });

  it("A43: a lost answer on revoke refetches the keys", async () => {
    const server = setup();
    const agent = seedAgent(server);
    const key = server.seedAgentKey(agent, { keyPrefix: "vf_live_Ab3d" });
    loseAnswer(server, "POST", `/api/v1/workspaces/${WS_ID}/keys/${key.id}/revoke`);
    const app = await openAgent(agent, "?tab=keys");
    await app.user.click(await screen.findByRole("button", { name: "Revoke vf_live_Ab3d…" }));
    const dialog = await screen.findByRole("dialog");

    await app.user.click(button(/^revoke key$/i, dialog));

    expect(await within(dialog).findByText(LOST_ANSWER)).toBeInTheDocument();
    expect(await screen.findByRole("row", { name: /revoked/i })).toBeInTheDocument();
  });

  it("A43: a lost answer on create refetches the list behind the dialog", async () => {
    const server = setup();
    loseAnswer(server, "POST", AGENTS_API);
    const app = openList();
    const dialog = await openCreateAgent(app);
    await replaceText(app, field("Name", dialog), "billing-bot");

    await app.user.click(button(/^create agent$/i, dialog));

    expect(await within(dialog).findByText(LOST_ANSWER)).toBeInTheDocument();
    expect(await screen.findByRole("link", { name: "billing-bot" })).toBeInTheDocument();
  });

  it.each([502, 503, 504])(
    "A43: a %i from a proxy on resume does not claim failure, because the change may be saved",
    async (status) => {
      const server = setup();
      const agent = seedAgent(server, { status: "paused" });
      intercept(server, "PATCH", `${AGENTS_API}/${agent.id}`, async (forward) => {
        await forward();
        return new Response("<html>proxy error</html>", { status });
      });
      const app = await openAgent(agent);

      await app.user.click(
        screen.getAllByRole("button", { name: /^resume agent$/i })[0] ?? document.body,
      );

      expect(await screen.findByText(LOST_ANSWER)).toBeInTheDocument();
      expect(screen.queryByText(/something went wrong/i)).not.toBeInTheDocument();
    },
  );

  it("A43: a 504 on revoke and on create does not claim failure", async () => {
    const server = setup();
    const agent = seedAgent(server);
    const key = server.seedAgentKey(agent, { keyPrefix: "vf_live_Ab3d" });
    const gatewayTimeout = () => Promise.resolve(new Response("", { status: 504 }));
    intercept(server, "POST", `/api/v1/workspaces/${WS_ID}/keys/${key.id}/revoke`, gatewayTimeout);
    const app = await openAgent(agent, "?tab=keys");
    await app.user.click(await screen.findByRole("button", { name: "Revoke vf_live_Ab3d…" }));
    await app.user.click(button(/^revoke key$/i, await screen.findByRole("dialog")));
    expect(await screen.findByText(LOST_ANSWER)).toBeInTheDocument();
    app.unmount();

    intercept(server, "POST", AGENTS_API, gatewayTimeout);
    const list = openList();
    const dialog = await openCreateAgent(list);
    await replaceText(list, field("Name", dialog), "billing-bot");
    await list.user.click(button(/^create agent$/i, dialog));
    expect(await within(dialog).findByText(LOST_ANSWER)).toBeInTheDocument();
  });

  it("A44: a 504 on Create key warns that a key may exist and offers no second try", async () => {
    const server = setup();
    const agent = seedAgent(server);
    intercept(server, "POST", `${AGENTS_API}/${agent.id}/keys`, async (forward) => {
      await forward();
      return new Response("<html>gateway timeout</html>", { status: 504 });
    });
    const app = await openAgent(agent, "?tab=keys");
    const dialog = await openCreateKey(app);

    await app.user.click(button(/^create key$/i, dialog));

    expect(await within(dialog).findByText(LOST_ANSWER)).toBeInTheDocument();
    expect(within(dialog).queryByRole("button", { name: /^create key$/i })).not.toBeInTheDocument();
  });

  it("A45: an archive confirmed offline fails at once and is never sent later", async () => {
    const server = setup();
    const agent = seedAgent(server);
    // The app's own query client: its defaults are what this test checks.
    render(
      <App initialEntries={[`${AGENTS_URL}/${agent.id}`]} apiBaseUrl="http://localhost:3000" />,
    );
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: /^archive/i }));
    const dialog = await screen.findByRole("dialog");
    try {
      onlineManager.setOnline(false);
      server.setUnreachable(true);
      await user.click(button(/^archive agent$/i, dialog));
      expect(await within(dialog).findByText(LOST_ANSWER)).toBeInTheDocument();
    } finally {
      server.setUnreachable(false);
      onlineManager.setOnline(true);
    }

    await pause(200);
    expect(agent.archivedAt).toBeNull();
  });

  it.each(["/api/v1/me", `/api/v1/workspaces/${WS_ID}`])(
    "A46: a failed background reload of %s keeps the new key on screen",
    async (path) => {
      const server = setup();
      const agent = seedAgent(server);
      const app = await openAgent(agent, "?tab=keys");
      const { secret } = await createKey(app, server);
      const failed = vi.fn(() => Promise.resolve(new Response("{}", { status: 500 })));
      intercept(server, "GET", path, failed);

      await app.queryClient.refetchQueries();

      await waitFor(() => {
        expect(failed).toHaveBeenCalled();
      });
      await pause(50);
      expect(screen.getByText(secret)).toBeInTheDocument();
    },
  );

  it("A46: leaving the site asks first while the new key is shown, and not after", async () => {
    const server = setup();
    const agent = seedAgent(server);
    const app = await openAgent(agent, "?tab=keys");
    const { dialog } = await createKey(app, server);

    expect(fireEvent(window, new Event("beforeunload", { cancelable: true }))).toBe(false);
    await app.user.click(button(/i.ve saved the key/i, dialog));
    expect(fireEvent(window, new Event("beforeunload", { cancelable: true }))).toBe(true);
  });

  it("A46: the new key is marked so that page translation leaves it alone", async () => {
    const server = setup();
    const app = await openAgent(seedAgent(server), "?tab=keys");
    const { secret } = await createKey(app, server);

    expect(screen.getByText(secret)).toHaveAttribute("translate", "no");
  });
});
