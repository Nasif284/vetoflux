import { screen, waitFor, within } from "@testing-library/react";
import type { UserEvent } from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  FakeApiServer,
  type FakeAgentRecord,
  type SeedAgentOptions,
} from "../fakes/fake-api-server.ts";
import { renderApp, type RenderedApp } from "../support/render-app.tsx";

const WS_ID = "ws_00000000-0000-4000-8000-000000000001";
const AGENTS_API = `/api/v1/workspaces/${WS_ID}/agents`;
const AGENTS_URL = "/w/acme-pay/agents";
const MISSING_AGENT_ID = "agt_00000000-0000-4000-8000-00000000dead";

type Role = "owner" | "admin" | "approver" | "viewer";

interface Page {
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

function openList(): RenderedApp {
  return renderApp({ initialEntries: [AGENTS_URL] });
}

async function openAgent(agent: FakeAgentRecord, search = ""): Promise<RenderedApp> {
  const app = renderApp({ initialEntries: [`${AGENTS_URL}/${agent.id}${search}`] });
  await screen.findByRole("heading", { level: 1, name: agent.name });
  return app;
}

function button(name: RegExp | string, scope?: HTMLElement): HTMLElement {
  const queries = scope === undefined ? screen : within(scope);
  return queries.getByRole("button", { name });
}

function field(label: string, scope?: HTMLElement): HTMLElement {
  const queries = scope === undefined ? screen : within(scope);
  return queries.getByLabelText(label);
}

async function replaceText(page: Page, input: HTMLElement, text: string): Promise<void> {
  await page.user.clear(input);
  if (text !== "") {
    await page.user.type(input, text);
  }
}

async function openCreateAgent(page: Page): Promise<HTMLElement> {
  // The empty state replaces the loading state's button, so a click before that can be lost.
  await screen.findByText(/no agents yet|daily budgets count only/i);
  await page.user.click(await screen.findByRole("button", { name: /^create agent$/i }));
  return screen.findByRole("dialog", { name: /^create agent$/i });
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
      expect(server.requests.filter((req) => req.path.includes("/agents"))).toHaveLength(0);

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

describe("agents: roles and shell", () => {
  it("A32: the sidebar shows the live items, and the active item and breadcrumb follow the route", async () => {
    const server = setup();
    seedAgent(server);
    const app = renderApp({ initialEntries: ["/w/acme-pay/settings/members"] });
    const breadcrumb = () => screen.getByRole("navigation", { name: "Breadcrumb" });

    await screen.findByRole("heading", { name: /^settings$/i });
    expect(button(/^settings$/i)).toHaveAttribute("aria-current", "page");
    expect(button(/^agents$/i)).not.toHaveAttribute("aria-current");
    expect(breadcrumb()).toHaveTextContent(/^Settings\s*Members$/);
    expect(
      screen.queryByRole("button", { name: /^(upstreams|tools|policies)/i }),
    ).not.toBeInTheDocument();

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
});
