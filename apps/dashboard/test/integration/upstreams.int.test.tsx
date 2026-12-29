import { inspect } from "node:util";
import { onlineManager, type QueryClient } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../../src/app/app.tsx";
import {
  FakeApiServer,
  type FakeUpstreamRecord,
  type SeedUpstreamOptions,
} from "../fakes/fake-api-server.ts";
import { createTestQueryClient, renderApp, type IRenderedApp } from "../support/render-app.tsx";

const WS_ID = "ws_00000000-0000-4000-8000-000000000001";
const UPSTREAMS_API = `/api/v1/workspaces/${WS_ID}/upstreams`;
const TEST_API = `${UPSTREAMS_API}/test`;
const UPSTREAMS_URL = "/w/acme-pay/upstreams";
const NEW_URL = `${UPSTREAMS_URL}/new`;
const MISSING_UPSTREAM_ID = "up_00000000-0000-4000-8000-00000000dead";
const SERVER_URL = "https://mcp.acmepay.in/commerce";
const SECRET = "sk-UNMISTAKABLE-7Qx9vK2mZ4pL";
const NEEDS_CREDENTIAL = /this auth type needs a credential\./i;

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

function seedUpstream(
  server: FakeApiServer,
  options: SeedUpstreamOptions = {},
): FakeUpstreamRecord {
  return server.seedUpstream(WS_ID, options);
}

function seedProvider(
  server: FakeApiServer,
  options: SeedUpstreamOptions = {},
): FakeUpstreamRecord {
  return seedUpstream(server, {
    name: "openai-main",
    kind: "llm_provider",
    provider: "openai",
    baseUrl: "https://api.openai.com/v1",
    transport: null,
    ...options,
  });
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

/** The tool sync that follows adding a remote MCP server sends no body. */
const NO_BODY = undefined;

function bodiesOf(server: FakeApiServer, method: string): unknown[] {
  return server.requests
    .filter((req) => req.method === method && req.path.startsWith(`/api/v1/workspaces/${WS_ID}/`))
    .map((req) => req.body);
}

function openList(search = ""): IRenderedApp {
  return renderApp({ initialEntries: [`${UPSTREAMS_URL}${search}`] });
}

async function openAdd(): Promise<IRenderedApp> {
  const app = renderApp({ initialEntries: [NEW_URL] });
  await screen.findByRole("heading", { level: 1, name: "Add upstream" });
  return app;
}

async function openUpstream(upstream: FakeUpstreamRecord, search = ""): Promise<IRenderedApp> {
  const app = renderApp({ initialEntries: [`${UPSTREAMS_URL}/${upstream.id}${search}`] });
  await screen.findByRole("heading", { level: 1, name: upstream.name });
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

function radio(name: RegExp): HTMLElement {
  return screen.getByRole("radio", { name });
}

async function replaceText(page: IPage, input: HTMLElement, text: string): Promise<void> {
  await page.user.clear(input);
  if (text !== "") {
    await page.user.type(input, text);
  }
}

async function fillRemote(
  page: IPage,
  values: { readonly name?: string; readonly url?: string; readonly token?: string } = {},
): Promise<void> {
  const { name = "acme-helpdesk", url = SERVER_URL, token = SECRET } = values;
  await replaceText(page, field("Name"), name);
  await replaceText(page, field("Server URL"), url);
  if (token !== "") {
    await replaceText(page, field("Bearer token"), token);
  }
}

async function chooseAuth(page: IPage, authType: string, scope?: HTMLElement): Promise<void> {
  await page.user.selectOptions(field("Authentication", scope), authType);
}

async function clickAdd(page: IPage): Promise<void> {
  await page.user.click(button(/^add upstream$/i));
}

async function clickTest(page: IPage): Promise<void> {
  await page.user.click(button(/^test connection$/i));
}

async function openRotate(page: IPage, title: RegExp): Promise<HTMLElement> {
  const trigger = await screen.findByRole("button", {
    name: /^(rotate credential|add credential)$/i,
  });
  await page.user.click(trigger);
  return screen.findByRole("dialog", { name: title });
}

async function openArchive(page: IPage): Promise<HTMLElement> {
  await page.user.click(button(/^archive$/i));
  return screen.findByRole("dialog", { name: /^archive acme-commerce\?$/i });
}

async function expectAlert(title: RegExp | string, message: RegExp | string): Promise<void> {
  const heading = await screen.findByText(title);
  expect(heading.closest('[role="alert"]')).toHaveTextContent(message);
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

/** Looks inside errors too, which JSON.stringify leaves empty. */
function deepText(value: unknown): string {
  return inspect(value, {
    depth: 20,
    showHidden: true,
    breakLength: Infinity,
    maxArrayLength: Infinity,
    maxStringLength: Infinity,
  });
}

function cachedObjects(queryClient: QueryClient): string {
  return deepText([
    queryClient
      .getQueryCache()
      .getAll()
      .map((query) => query.state),
    queryClient
      .getMutationCache()
      .getAll()
      .map((mutation) => mutation.state),
  ]);
}

/** Keeps every mutation error, also one that `reset()` removes from the cache at once. */
function recordMutationErrors(queryClient: QueryClient): unknown[] {
  const errors: unknown[] = [];
  queryClient.getMutationCache().subscribe((event) => {
    const error: unknown = event.mutation?.state.error ?? null;
    if (error !== null) {
      errors.push(error);
    }
  });
  return errors;
}

async function expectNotCached(queryClient: QueryClient, secret = SECRET): Promise<void> {
  await waitFor(() => {
    expect(cachedState(queryClient)).not.toContain(secret);
    expect(cachedObjects(queryClient)).not.toContain(secret);
  });
}

function spyOnConsole() {
  return (["log", "info", "warn", "error", "debug", "trace", "dir", "table", "group"] as const).map(
    (method) => vi.spyOn(console, method).mockImplementation(() => {}),
  );
}

function pause(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function expectHiddenCredential(input: HTMLElement): void {
  expect(input).toHaveAttribute("type", "password");
  expect(input).toHaveAttribute("autocomplete", "new-password");
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});

describe("upstreams: list", () => {
  it("U1: the list shows a loading state, then the empty state with one Add upstream", async () => {
    const server = setup();
    const gate = createGate();
    intercept(server, "GET", UPSTREAMS_API, async (forward) => {
      await gate.wait;
      return forward();
    });

    const app = openList();
    expect(await screen.findByLabelText("Loading upstreams")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: /no upstreams yet/i })).not.toBeInTheDocument();
    gate.open();

    expect(await screen.findByRole("heading", { name: /^no upstreams yet$/i })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "Upstreams" })).toBeInTheDocument();
    expect(
      screen.getByText("Connect an MCP server to start protecting calls."),
    ).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /^add upstream$/i })).toHaveLength(1);

    await app.user.click(button(/^add upstream$/i));
    expect(
      await screen.findByRole("heading", { level: 1, name: "Add upstream" }),
    ).toBeInTheDocument();
  });

  it("U1: rows show the name link, kind, address, status and credential type", async () => {
    const server = setup();
    seedUpstream(server);
    seedUpstream(server, {
      name: "local-files",
      kind: "mcp_local",
      baseUrl: null,
      transport: "stdio",
      authType: "none",
      credentialVersion: null,
      credentialHint: null,
      status: "disabled",
    });
    seedProvider(server, { status: "unreachable" });
    seedProvider(server, { name: "claude-main", provider: "anthropic", authType: "custom_header" });
    seedProvider(server, { name: "gemini-main", provider: "gemini", authType: "custom_header" });
    seedUpstream(server, { name: "old-sse", transport: "sse", authType: "basic" });
    seedUpstream(server, { name: "keyed", authType: "custom_header", authHeaderName: "X-Key" });

    openList();

    const rows: readonly (readonly [string, readonly string[]])[] = [
      ["acme-commerce", ["MCP server", "Streamable HTTP", SERVER_URL, "Bearer token", "Active"]],
      ["local-files", ["Local MCP server", "stdio", "—", "No credential", "Disabled"]],
      ["openai-main", ["Model provider", "OpenAI", "API key", "Unreachable"]],
      ["claude-main", ["Model provider", "Anthropic", "API key"]],
      ["gemini-main", ["Model provider", "Gemini", "API key"]],
      ["old-sse", ["SSE", "Basic auth"]],
      ["keyed", ["Custom header"]],
    ];
    await screen.findByRole("link", { name: "acme-commerce" });
    for (const [name, texts] of rows) {
      const row = screen.getByRole("row", { name: new RegExp(name) });
      expect(within(row).getByRole("link", { name })).toBeInTheDocument();
      for (const text of texts) {
        expect(within(row).getAllByText(text).length).toBeGreaterThan(0);
      }
    }
    for (const name of ["Upstream", "Kind", "Address", "Status", "Last synced"]) {
      expect(screen.getByRole("columnheader", { name })).toBeInTheDocument();
    }
  });

  it("U1: an upstream of another workspace is never listed", async () => {
    const server = setup();
    seedUpstream(server);
    const other = server.seedWorkspace({ slug: "other-co", name: "Other Co" });
    server.seedUpstream(other.id, { name: "other-secret-server" });

    openList();

    expect(await screen.findByRole("link", { name: "acme-commerce" })).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent("other-secret-server");
  });

  it("U2: a list failure shows a banner, and Retry loads the list", async () => {
    const server = setup();
    seedUpstream(server);
    let failing = true;
    intercept(server, "GET", UPSTREAMS_API, (forward) =>
      failing ? Promise.reject(new TypeError("Failed to fetch")) : forward(),
    );

    const app = openList();

    expect(
      await screen.findByText(/could not load upstreams/i, {}, { timeout: 5000 }),
    ).toBeInTheDocument();
    expect(screen.getByText(/check your connection, then try again\./i)).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: /no upstreams yet/i })).not.toBeInTheDocument();
    failing = false;
    await app.user.click(button(/^retry$/i));
    expect(await screen.findByRole("link", { name: "acme-commerce" })).toBeInTheDocument();
  });

  it.each(["up_123", "not-an-id", `up_${"z".repeat(36)}`])(
    "U3: the malformed upstream id %s shows Upstream not found without a request",
    async (badId) => {
      const server = setup();
      const app = renderApp({ initialEntries: [`${UPSTREAMS_URL}/${badId}`] });

      expect(
        await screen.findByRole("heading", { name: /upstream not found/i }),
      ).toBeInTheDocument();
      expect(server.requests.filter((req) => req.path.includes("/upstreams/"))).toHaveLength(0);

      await app.user.click(button(/^back to upstreams$/i));
      expect(
        await screen.findByRole("heading", { level: 1, name: "Upstreams" }),
      ).toBeInTheDocument();
    },
  );

  it("U3: ?kind=bogus shows All and sends no kind", async () => {
    const server = setup();
    seedUpstream(server);
    seedProvider(server);

    openList("?kind=bogus");

    expect(await screen.findByRole("link", { name: "acme-commerce" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "openai-main" })).toBeInTheDocument();
    const filter = screen.getByRole("group", { name: "Kind" });
    expect(button("All", filter)).toHaveAttribute("aria-pressed", "true");
    expect(server.requests.filter((req) => req.search.includes("kind="))).toHaveLength(0);
  });

  it("U4: the kind filter writes ?kind= with replace and sends it", async () => {
    const server = setup();
    seedUpstream(server);
    seedProvider(server);
    const app = openInBrowser(UPSTREAMS_URL);
    await screen.findByRole("link", { name: "openai-main" });
    const entries = window.history.length;
    const filter = () => screen.getByRole("group", { name: "Kind" });
    const choices = [
      ["Remote MCP", "mcp_remote"],
      ["Model providers", "llm_provider"],
      ["Local MCP", "mcp_local"],
    ] as const;

    for (const [name, kind] of choices) {
      await app.user.click(button(name, filter()));
      await waitFor(() => {
        expect(window.location.search).toBe(`?kind=${kind}`);
        expect(server.requests.some((req) => req.search.includes(`kind=${kind}`))).toBe(true);
      });
      expect(button(name, filter())).toHaveAttribute("aria-pressed", "true");
      expect(button("All", filter())).toHaveAttribute("aria-pressed", "false");
    }
    expect(
      await screen.findByRole("heading", { name: /no upstreams of this kind/i }),
    ).toBeInTheDocument();
    expect(filter()).toBeInTheDocument();
    expect(window.history.length).toBe(entries);

    await app.user.click(button("All", filter()));
    expect(await screen.findByRole("link", { name: "acme-commerce" })).toBeInTheDocument();
    expect(window.location.search).not.toContain("kind=");
  });

  it("U4: opening ?kind=llm_provider shows only the model providers", async () => {
    const server = setup();
    seedUpstream(server);
    seedProvider(server);

    openList("?kind=llm_provider");

    expect(await screen.findByRole("link", { name: "openai-main" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "acme-commerce" })).not.toBeInTheDocument();
    expect(button("Model providers")).toHaveAttribute("aria-pressed", "true");
  });

  it("U5: a 404 shows Upstream not found at once, with no retry", async () => {
    const server = setup();
    renderApp({ initialEntries: [`${UPSTREAMS_URL}/${MISSING_UPSTREAM_ID}`] });

    expect(await screen.findByRole("heading", { name: /upstream not found/i })).toBeInTheDocument();
    // Longer than the delay before a retry, so a late second request would be seen.
    await pause(1300);
    expect(server.requestCount("GET", `${UPSTREAMS_API}/${MISSING_UPSTREAM_ID}`)).toBe(1);
  });

  it("U5: an archived upstream and one of another workspace are not found", async () => {
    const server = setup();
    const archived = seedUpstream(server, { archivedAt: "2026-12-12T10:00:00.000Z" });
    const other = server.seedWorkspace({ slug: "other-co", name: "Other Co" });
    const foreign = server.seedUpstream(other.id, { name: "other-secret-server" });

    for (const upstream of [archived, foreign]) {
      const app = renderApp({ initialEntries: [`${UPSTREAMS_URL}/${upstream.id}`] });
      expect(
        await screen.findByRole("heading", { name: /upstream not found/i }),
      ).toBeInTheDocument();
      expect(document.body).not.toHaveTextContent(upstream.name);
      app.unmount();
    }
  });

  it("U28: the sidebar shows Upstreams after Agents and marks it on its pages", async () => {
    const server = setup();
    seedUpstream(server);
    const app = renderApp({ initialEntries: ["/w/acme-pay/settings/members"] });

    await screen.findByRole("heading", { name: /^settings$/i });
    const item = () => button(/^upstreams$/i);
    expect(item()).not.toHaveAttribute("aria-current");
    expect(button(/^agents$/i).compareDocumentPosition(item())).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );

    await app.user.click(item());
    const link = await screen.findByRole("link", { name: "acme-commerce" });
    expect(item()).toHaveAttribute("aria-current", "page");
    expect(button(/^settings$/i)).not.toHaveAttribute("aria-current");

    await app.user.click(link);
    await screen.findByRole("heading", { level: 1, name: "acme-commerce" });
    expect(item()).toHaveAttribute("aria-current", "page");
  });
});

describe("upstreams: add", () => {
  it("U6: a name with capitals and spaces shows the pattern error and sends nothing", async () => {
    const server = setup();
    const app = await openAdd();

    await fillRemote(app, { name: "Acme Helpdesk" });
    await clickAdd(app);

    expect(
      await screen.findByText(/use 2 to 50 lowercase letters, numbers, - and _/i),
    ).toBeInTheDocument();
    expect(server.requestCount("POST", UPSTREAMS_API)).toBe(0);
  });

  it("U7: a taken name (409) shows the error under the name and keeps the form", async () => {
    const server = setup();
    seedUpstream(server);
    const app = await openAdd();

    await fillRemote(app, { name: "acme-commerce" });
    await clickAdd(app);

    expect(
      await screen.findByText(/that name is already used in this workspace\./i),
    ).toBeInTheDocument();
    expect(field("Name")).toHaveValue("acme-commerce");
    expect(field("Server URL")).toHaveValue(SERVER_URL);
  });

  it("U8: bearer without a secret asks for a credential and sends nothing", async () => {
    const server = setup();
    const app = await openAdd();

    await fillRemote(app, { token: "" });
    await clickAdd(app);

    expect(await screen.findByText(NEEDS_CREDENTIAL)).toBeInTheDocument();
    expect(server.requestCount("POST", UPSTREAMS_API)).toBe(0);
  });

  it.each(["custom_header", "basic"])(
    "U8: %s with empty credential fields asks for a credential and sends nothing",
    async (authType) => {
      const server = setup();
      const app = await openAdd();

      await fillRemote(app, { token: "" });
      await chooseAuth(app, authType);
      await clickAdd(app);

      expect((await screen.findAllByText(NEEDS_CREDENTIAL)).length).toBeGreaterThan(0);
      expect(server.requestCount("POST", UPSTREAMS_API)).toBe(0);
    },
  );

  it("U9: an http:// URL is refused before any request", async () => {
    const server = setup();
    const app = await openAdd();

    await fillRemote(app, { url: "http://mcp.acmepay.in/commerce" });
    await clickAdd(app);

    expect(await screen.findByText(/use an https:\/\/ url\./i)).toBeInTheDocument();
    expect(server.requestCount("POST", UPSTREAMS_API)).toBe(0);
  });

  it.each([
    ["https_only", /use an https:\/\/ url\./i],
    ["private_address", /use a public address\./i],
    ["format", /use a url without credentials, query or fragment\./i],
    ["not_allowed", /use a url without credentials, query or fragment\./i],
  ])("U9: the server rule %s on baseUrl shows our copy", async (rule, copy) => {
    const server = setup();
    intercept(server, "POST", UPSTREAMS_API, () =>
      Promise.resolve(validationResponse("SERVER_MARKER_U9", [{ field: "baseUrl", rule }])),
    );
    const app = await openAdd();

    await fillRemote(app);
    await clickAdd(app);

    expect(await screen.findByText(copy)).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent("SERVER_MARKER_U9");
  });

  it("U10: a forbidden header name shows our copy", async () => {
    setup();
    const app = await openAdd();

    await fillRemote(app, { token: "" });
    await chooseAuth(app, "custom_header");
    await app.user.type(field("Header name"), "Host");
    await app.user.type(field("Value"), SECRET);
    await clickAdd(app);

    expect(await screen.findByText(/this header can.t be used\./i)).toBeInTheDocument();
  });

  it("U10: a server printable_ascii rule on the secret shows our copy", async () => {
    const server = setup();
    intercept(server, "POST", UPSTREAMS_API, () =>
      Promise.resolve(
        validationResponse("SERVER_MARKER_U10", [
          { field: "credential.secret", rule: "printable_ascii" },
        ]),
      ),
    );
    const app = await openAdd();

    await fillRemote(app);
    await clickAdd(app);

    expect(await screen.findByText(/use plain letters, digits and symbols\./i)).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent("SERVER_MARKER_U10");
  });

  it("U11: bearer is the default and sends the secret", async () => {
    const server = setup();
    const app = await openAdd();
    expect(radio(/^MCP server/)).toBeChecked();
    expect(field("Authentication")).toHaveValue("bearer");
    expect(field("Transport")).toHaveValue("streamable_http");

    await fillRemote(app);
    await clickAdd(app);

    await screen.findByRole("heading", { level: 1, name: "acme-helpdesk" });
    expect(bodiesOf(server, "POST")).toEqual([
      {
        name: "acme-helpdesk",
        kind: "mcp_remote",
        transport: "streamable_http",
        baseUrl: SERVER_URL,
        authType: "bearer",
        credential: { secret: SECRET },
      },
      NO_BODY,
    ]);
  });

  it("U11: custom header sends the header name and secret, with the chosen transport", async () => {
    const server = setup();
    const app = await openAdd();

    await fillRemote(app, { token: "" });
    await app.user.selectOptions(field("Transport"), "sse");
    await chooseAuth(app, "custom_header");
    expect(screen.queryByLabelText("Bearer token")).not.toBeInTheDocument();
    await app.user.type(field("Header name"), "X-Api-Token");
    await app.user.type(field("Value"), SECRET);
    await clickAdd(app);

    await screen.findByRole("heading", { level: 1, name: "acme-helpdesk" });
    expect(bodiesOf(server, "POST")).toEqual([
      {
        name: "acme-helpdesk",
        kind: "mcp_remote",
        transport: "sse",
        baseUrl: SERVER_URL,
        authType: "custom_header",
        authHeaderName: "X-Api-Token",
        credential: { secret: SECRET },
      },
      NO_BODY,
    ]);
  });

  it("U11: basic sends the username and password", async () => {
    const server = setup();
    const app = await openAdd();

    await fillRemote(app, { token: "" });
    await chooseAuth(app, "basic");
    await app.user.type(field("Username"), "arjun");
    await app.user.type(field("Password"), SECRET);
    await clickAdd(app);

    await screen.findByRole("heading", { level: 1, name: "acme-helpdesk" });
    expect(bodiesOf(server, "POST")).toEqual([
      expect.objectContaining({
        authType: "basic",
        credential: { username: "arjun", password: SECRET },
      }),
      NO_BODY,
    ]);
  });

  it("U11: none sends no credential, also after a token was typed", async () => {
    const server = setup();
    const app = await openAdd();

    await fillRemote(app);
    await chooseAuth(app, "none");
    for (const label of ["Bearer token", "Header name", "Value", "Username", "Password"]) {
      expect(screen.queryByLabelText(label)).not.toBeInTheDocument();
    }
    await clickAdd(app);

    await screen.findByRole("heading", { level: 1, name: "acme-helpdesk" });
    expect(bodiesOf(server, "POST")).toEqual([
      {
        name: "acme-helpdesk",
        kind: "mcp_remote",
        transport: "streamable_http",
        baseUrl: SERVER_URL,
        authType: "none",
      },
      NO_BODY,
    ]);
  });

  it.each([
    ["openai", "https://api.openai.com/v1", { authType: "bearer" }],
    [
      "anthropic",
      "https://api.anthropic.com",
      { authType: "custom_header", authHeaderName: "x-api-key" },
    ],
    [
      "gemini",
      "https://generativelanguage.googleapis.com",
      { authType: "custom_header", authHeaderName: "x-goog-api-key" },
    ],
  ])("U12: a %s provider sends its auth type and no transport", async (provider, url, auth) => {
    const server = setup();
    const app = await openAdd();

    await app.user.click(radio(/^Model provider/));
    expect(field("Provider")).toHaveValue("openai");
    await app.user.selectOptions(field("Provider"), provider);
    expect(field("Base URL")).toHaveValue(url);
    expect(screen.queryByLabelText("Transport")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Authentication")).not.toBeInTheDocument();
    await app.user.type(field("Name"), "models");
    await app.user.type(field("API key"), SECRET);
    await clickAdd(app);

    await screen.findByRole("heading", { level: 1, name: "models" });
    expect(bodiesOf(server, "POST")).toEqual([
      {
        name: "models",
        kind: "llm_provider",
        provider,
        baseUrl: url,
        ...auth,
        credential: { secret: SECRET },
      },
    ]);
  });

  it("U13: a local MCP server has only a name, and sends stdio with no credential", async () => {
    const server = setup();
    const app = await openAdd();
    await fillRemote(app);

    await app.user.click(radio(/^Local MCP server/));
    for (const label of ["Server URL", "Base URL", "Bearer token", "API key"]) {
      expect(screen.queryByLabelText(label)).not.toBeInTheDocument();
    }
    const options = within(field("Transport")).getAllByRole("option");
    expect(options.map((option) => option.textContent)).toEqual(["stdio"]);
    expect(screen.queryByLabelText("Authentication")).not.toBeInTheDocument();
    await replaceText(app, field("Name"), "local-files");
    await clickAdd(app);

    await screen.findByRole("heading", { level: 1, name: "local-files" });
    expect(bodiesOf(server, "POST")).toEqual([
      { name: "local-files", kind: "mcp_local", transport: "stdio", authType: "none" },
    ]);
  });

  it("U13: a local MCP server offers no command, because the wrapper is not published", async () => {
    setup();
    const app = await openAdd();

    await app.user.click(radio(/^Local MCP server/));

    expect(screen.getByText("The stdio wrapper is not available yet")).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent(/npx|@vetoflux\//);
    expect(screen.queryByRole("button", { name: /copy/i })).not.toBeInTheDocument();
  });

  it("U14: adding opens the new upstream on its Tools tab, after one sync", async () => {
    const server = setup();
    const app = openInBrowser(NEW_URL);
    await screen.findByRole("heading", { level: 1, name: "Add upstream" });

    await fillRemote(app);
    await clickAdd(app);

    await screen.findByRole("heading", { level: 1, name: "acme-helpdesk" });
    expect(window.location.pathname).toMatch(/^\/w\/acme-pay\/upstreams\/up_[0-9a-f-]{36}$/);
    expect(screen.getByRole("tab", { name: "Tools", selected: true })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Settings" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Credential" })).toBeInTheDocument();
    expect(server.requestCount("POST", UPSTREAMS_API)).toBe(1);
    const syncs = server.requests.filter(({ path }) => path.endsWith("/sync-tools"));
    expect(syncs).toHaveLength(1);
  });

  it("U14: Cancel goes back to the list and sends nothing", async () => {
    const server = setup();
    const app = await openAdd();
    await fillRemote(app);

    await app.user.click(button(/^cancel$/i));

    expect(await screen.findByRole("heading", { level: 1, name: "Upstreams" })).toBeInTheDocument();
    expect(server.requestCount("POST", UPSTREAMS_API)).toBe(0);
  });
});

describe("upstreams: test connection", () => {
  it("U32: a test shows the result, sends no name and saves nothing", async () => {
    const server = setup();
    const app = await openAdd();
    expect(screen.getByText(/not tested yet/i)).toBeInTheDocument();

    await fillRemote(app);
    await clickTest(app);

    expect(await screen.findByText("Connected")).toBeInTheDocument();
    expect(
      screen.getByText(/6 tools found in 140 ms\. nothing is saved until you add the upstream\./i),
    ).toBeInTheDocument();
    expect(screen.getByText(/tested at \d{2}:\d{2}/i)).toBeInTheDocument();
    expect(bodiesOf(server, "POST")).toEqual([
      {
        kind: "mcp_remote",
        baseUrl: SERVER_URL,
        transport: "streamable_http",
        authType: "bearer",
        credential: { secret: SECRET },
      },
    ]);
    expect(server.requestCount("POST", UPSTREAMS_API)).toBe(0);
  });

  it("U32: Test connection shows for a remote MCP server only", async () => {
    setup();
    const app = await openAdd();
    const testButton = () => screen.queryByRole("button", { name: /^test connection$/i });
    expect(testButton()).toBeInTheDocument();

    await app.user.click(radio(/^Local MCP server/));
    expect(testButton()).not.toBeInTheDocument();
    await app.user.click(radio(/^Model provider/));
    expect(testButton()).not.toBeInTheDocument();
    await app.user.click(radio(/^MCP server/));
    expect(testButton()).toBeInTheDocument();
  });

  it.each<[string, (page: IPage) => Promise<void>]>([
    ["server URL", (page) => page.user.type(field("Server URL"), "-v2")],
    ["transport", (page) => page.user.selectOptions(field("Transport"), "sse")],
    ["authentication", (page) => chooseAuth(page, "none")],
    ["token", (page) => page.user.type(field("Bearer token"), "x")],
  ])("U29: changing the %s clears the test result", async (_name, change) => {
    setup();
    const app = await openAdd();
    await fillRemote(app);
    await clickTest(app);
    await screen.findByText("Connected");

    await change(app);

    expect(screen.queryByText("Connected")).not.toBeInTheDocument();
    expect(screen.queryByText(/tested at/i)).not.toBeInTheDocument();
    expect(screen.getByText(/not tested yet/i)).toBeInTheDocument();
  });

  it("U29: an answer that arrives after an edit is ignored", async () => {
    const server = setup();
    const gate = createGate();
    let answered = false;
    intercept(server, "POST", TEST_API, async (forward) => {
      await gate.wait;
      const response = await forward();
      answered = true;
      return response;
    });
    const app = await openAdd();
    await fillRemote(app);
    await clickTest(app);

    await app.user.type(field("Server URL"), "-v2");
    gate.open();
    await waitFor(() => {
      expect(answered).toBe(true);
    });
    await pause(100);

    expect(screen.queryByText("Connected")).not.toBeInTheDocument();
    expect(screen.queryByText(/tested at/i)).not.toBeInTheDocument();
    expect(screen.getByText(/not tested yet/i)).toBeInTheDocument();
  });

  const unreachable =
    "Vetoflux could not connect. Check the URL, and that the server is public and uses a valid " +
    "certificate.";
  const badList = /the server.s tool list can.t be used/i;

  it.each([
    ["VF_UPSTREAM_UNREACHABLE", [], "Could not connect", unreachable],
    ["VF_CREDENTIAL_REJECTED", [], "Credential refused", "The server refused the credential."],
    [
      "VF_UPSTREAM_INVALID_RESPONSE",
      [{ field: "tools", rule: "length" }],
      badList,
      "It is too large, or has more than 1,000 tools.",
    ],
    [
      "VF_UPSTREAM_INVALID_RESPONSE",
      [{ field: "tools.name", rule: "pattern" }],
      badList,
      "A tool name is missing, repeated or has characters Vetoflux refuses.",
    ],
    [
      "VF_UPSTREAM_INVALID_RESPONSE",
      [{ field: "tools", rule: "not_allowed" }],
      badList,
      "A definition has something Vetoflux refuses, such as a link to a remote schema.",
    ],
  ] as const)("U30: a 422 %s %j shows its copy", async (code, details, title, message) => {
    const server = setup();
    const app = await openAdd();
    await fillRemote(app);

    server.failNextWith(422, code, "req-u30", undefined, details);
    await clickTest(app);

    await expectAlert(title, message);
    expect(screen.getByText(/tested at \d{2}:\d{2}/i)).toBeInTheDocument();
    expect(screen.queryByText("Connected")).not.toBeInTheDocument();
  });

  it("U30: a blocked address reads like any other connection failure", async () => {
    const server = setup();
    const app = await openAdd();
    await fillRemote(app, { url: "https://rebinds-to-private.example.com/mcp" });

    server.failNextWith(422, "VF_UPSTREAM_UNREACHABLE");
    await clickTest(app);

    await expectAlert("Could not connect", unreachable);
    expect(document.body).not.toHaveTextContent(/private address|blocked address/i);
  });

  it.each([
    [5, "Another test or sync is running, or there were too many. Try again in a few seconds."],
    [60, "Try again in 1 minute."],
    [90, "Try again in 2 minutes."],
  ])("U31: a 429 with Retry-After %i says when to try again", async (seconds, message) => {
    const server = setup();
    const app = await openAdd();
    await fillRemote(app);

    server.failNextWith(429, "VF_RATE_LIMITED", "req-u31", seconds);
    await clickTest(app);

    await expectAlert("Test not started", message);
  });

  it("U33: the test and the sync time out after 45 s, every other request after 15 s", async () => {
    setup();
    const timeoutSpy = vi.spyOn(AbortSignal, "timeout");
    const app = await openAdd();
    await fillRemote(app);

    timeoutSpy.mockClear();
    await clickTest(app);
    await screen.findByText("Connected");
    expect(timeoutSpy.mock.calls).toEqual([[45_000]]);

    timeoutSpy.mockClear();
    await clickAdd(app);
    await screen.findByRole("heading", { level: 1, name: "acme-helpdesk" });
    expect(timeoutSpy.mock.calls.length).toBeGreaterThan(0);
    expect(timeoutSpy.mock.calls.filter(([ms]) => ms !== 15_000)).toEqual([[45_000]]);
  });
});

describe("upstreams: credentials stay secret", () => {
  it("U15: after add no cache, field or page text holds the credential", async () => {
    setup();
    const app = await openAdd();
    await fillRemote(app);
    expect(cachedState(app.queryClient)).not.toContain(SECRET);

    await clickAdd(app);
    await screen.findByRole("heading", { level: 1, name: "acme-helpdesk" });

    await expectNotCached(app.queryClient);
    expect(document.documentElement.outerHTML).not.toContain(SECRET);
    await app.user.click(button(/^upstreams$/i));
    await app.user.click(await screen.findByRole("button", { name: /^add upstream$/i }));
    expect(await screen.findByLabelText("Bearer token")).toHaveValue("");
  });

  it("U15: after rotate the dialog is empty and no cache holds the credential", async () => {
    const server = setup();
    const upstream = seedUpstream(server);
    const app = await openUpstream(upstream, "?tab=credential");
    const title = /^rotate credential for acme-commerce$/i;
    const dialog = await openRotate(app, title);
    await chooseAuth(app, "bearer", dialog);
    await app.user.type(field("New token", dialog), SECRET);
    expect(cachedState(app.queryClient)).not.toContain(SECRET);

    await app.user.click(button(/^rotate$/i, dialog));

    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
    await expectNotCached(app.queryClient);
    expect(document.documentElement.outerHTML).not.toContain(SECRET);
    const again = await openRotate(app, title);
    await chooseAuth(app, "bearer", again);
    expect(field("New token", again)).toHaveValue("");
  });

  it("U16: the credential never reaches the URL, history, storage, title or console", async () => {
    setup();
    const consoleSpies = spyOnConsole();
    const storageSpy = vi.spyOn(Storage.prototype, "setItem");
    const pushSpy = vi.spyOn(window.history, "pushState");
    const replaceSpy = vi.spyOn(window.history, "replaceState");
    const app = openInBrowser(NEW_URL);
    await screen.findByRole("heading", { level: 1, name: "Add upstream" });
    const rotated = `${SECRET}-rotated`;

    await fillRemote(app);
    await clickTest(app);
    await screen.findByText("Connected");
    await clickAdd(app);
    await screen.findByRole("heading", { level: 1, name: "acme-helpdesk" });
    await app.user.click(screen.getByRole("tab", { name: "Credential" }));
    const dialog = await openRotate(app, /^rotate credential for acme-helpdesk$/i);
    await chooseAuth(app, "bearer", dialog);
    await app.user.type(field("New token", dialog), rotated);
    await app.user.click(button(/^rotate$/i, dialog));
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });

    const written = deepText([
      ...consoleSpies.map((spy) => spy.mock.calls),
      storageSpy.mock.calls,
      pushSpy.mock.calls,
      replaceSpy.mock.calls,
      window.location.href,
      window.history.state,
      document.title,
    ]);
    expect(written).not.toContain(SECRET);
  });

  it.each(["bearer", "custom_header", "basic"])(
    "U17: the %s inputs on add are password fields that browsers do not save",
    async (authType) => {
      setup();
      const app = await openAdd();
      await chooseAuth(app, authType);

      if (authType === "bearer") {
        expectHiddenCredential(field("Bearer token"));
      } else if (authType === "custom_header") {
        expectHiddenCredential(field("Value"));
      } else {
        expectHiddenCredential(field("Password"));
        expect(field("Username")).toHaveAttribute("autocomplete", "off");
      }
    },
  );

  it("U17: the provider API key is a password field on add, rotate and settings", async () => {
    const server = setup();
    const app = await openAdd();
    await app.user.click(radio(/^Model provider/));
    expectHiddenCredential(field("API key"));
    app.unmount();

    const settings = await openUpstream(seedProvider(server));
    await settings.user.type(field("Base URL"), "/eu");
    expectHiddenCredential(field("API key"));

    await settings.user.click(screen.getByRole("tab", { name: "Credential" }));
    const dialog = await openRotate(settings, /^rotate credential for openai-main$/i);
    expectHiddenCredential(field("New API key", dialog));
  });

  it("U17: the rotate and settings inputs are password fields that browsers do not save", async () => {
    const server = setup();
    const app = await openUpstream(seedUpstream(server, { authType: "basic" }));
    await app.user.type(field("Server URL"), "-v2");
    expectHiddenCredential(field("Password"));
    expect(field("Username")).toHaveAttribute("autocomplete", "off");
    await app.user.click(button(/^discard$/i));

    await app.user.click(screen.getByRole("tab", { name: "Credential" }));
    const dialog = await openRotate(app, /^rotate credential for acme-commerce$/i);
    await chooseAuth(app, "bearer", dialog);
    expectHiddenCredential(field("New token", dialog));
    await chooseAuth(app, "custom_header", dialog);
    expectHiddenCredential(field("New value", dialog));
    await chooseAuth(app, "basic", dialog);
    expectHiddenCredential(field("New password", dialog));
    expect(field("Username", dialog)).toHaveAttribute("autocomplete", "off");
  });

  it.each([
    ["an API error", false],
    ["a network error", true],
  ])("U27: a test that fails by %s keeps no credential", async (_name, network) => {
    const server = setup();
    const consoleSpies = spyOnConsole();
    intercept(server, "POST", TEST_API, (forward) => {
      if (network) {
        return Promise.reject(new TypeError("Failed to fetch"));
      }
      server.failNextWith(422, "VF_CREDENTIAL_REJECTED");
      return forward();
    });
    const app = await openAdd();
    const errors = recordMutationErrors(app.queryClient);
    await fillRemote(app);
    expect(cachedState(app.queryClient)).not.toContain(SECRET);

    await clickTest(app);

    await waitFor(() => {
      expect(errors.length).toBeGreaterThan(0);
    });
    await expectNotCached(app.queryClient);
    expect(deepText(errors)).not.toContain(SECRET);
    expect(deepText(consoleSpies.map((spy) => spy.mock.calls))).not.toContain(SECRET);
    expect(field("Bearer token")).toHaveValue(SECRET);
  });

  it.each([
    ["an API error", false],
    ["a network error", true],
  ])("U27: an add that fails by %s keeps no credential", async (_name, network) => {
    const server = setup();
    const consoleSpies = spyOnConsole();
    let posts = 0;
    intercept(server, "POST", UPSTREAMS_API, (forward) => {
      posts += 1;
      if (network) {
        return Promise.reject(new TypeError("Failed to fetch"));
      }
      server.failNextWith(500, "VF_INTERNAL");
      return forward();
    });
    const app = await openAdd();
    const errors = recordMutationErrors(app.queryClient);
    await fillRemote(app);

    await clickAdd(app);

    await waitFor(() => {
      expect(errors.length).toBeGreaterThan(0);
    });
    await expectNotCached(app.queryClient);
    expect(deepText(errors)).not.toContain(SECRET);
    expect(deepText(consoleSpies.map((spy) => spy.mock.calls))).not.toContain(SECRET);
    expect(field("Bearer token")).toHaveValue(SECRET);
    expect(posts).toBe(1);
  });

  it.each([
    ["an API error", false],
    ["a network error", true],
  ])("U27: a rotate that fails by %s keeps no credential", async (_name, network) => {
    const server = setup();
    const upstream = seedUpstream(server);
    intercept(server, "POST", `${UPSTREAMS_API}/${upstream.id}/credentials`, (forward) => {
      if (network) {
        return Promise.reject(new TypeError("Failed to fetch"));
      }
      server.failNextWith(500, "VF_INTERNAL");
      return forward();
    });
    const app = await openUpstream(upstream, "?tab=credential");
    const errors = recordMutationErrors(app.queryClient);
    const dialog = await openRotate(app, /^rotate credential for acme-commerce$/i);
    await chooseAuth(app, "bearer", dialog);
    await app.user.type(field("New token", dialog), SECRET);

    await app.user.click(button(/^rotate$/i, dialog));

    await waitFor(() => {
      expect(errors.length).toBeGreaterThan(0);
    });
    await expectNotCached(app.queryClient);
    expect(deepText(errors)).not.toContain(SECRET);
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(field("New token", dialog)).toHaveValue(SECRET);
  });

  it("U27: a settings save that fails by network keeps no credential", async () => {
    const server = setup();
    const upstream = seedUpstream(server);
    intercept(server, "PATCH", `${UPSTREAMS_API}/${upstream.id}`, () =>
      Promise.reject(new TypeError("Failed to fetch")),
    );
    const app = await openUpstream(upstream);
    const errors = recordMutationErrors(app.queryClient);
    await app.user.type(field("Server URL"), "-v2");
    await app.user.type(field("Bearer token"), SECRET);

    await app.user.click(button(/^save$/i));

    await waitFor(() => {
      expect(errors.length).toBeGreaterThan(0);
    });
    await expectNotCached(app.queryClient);
    expect(deepText(errors)).not.toContain(SECRET);
    expect(field("Bearer token")).toHaveValue(SECRET);
  });
});

describe("upstreams: credential tab", () => {
  it("U18: the credential row shows the version and the hint", async () => {
    const server = setup();
    const upstream = seedUpstream(server, { credentialVersion: 2 });

    await openUpstream(upstream, "?tab=credential");

    expect(screen.getByRole("tab", { name: "Credential", selected: true })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Credential" })).toBeInTheDocument();
    const row = screen.getByRole("row", { name: /v2/ });
    expect(row).toHaveTextContent("Current");
    expect(row).toHaveTextContent("Ends ••••9f3a");
    expect(button(/^rotate credential$/i)).toBeInTheDocument();
  });

  it("U18: with an empty hint the row says nothing about how it ends", async () => {
    const server = setup();
    const upstream = seedUpstream(server, { credentialVersion: 2, credentialHint: "" });

    await openUpstream(upstream, "?tab=credential");

    const row = screen.getByRole("row", { name: /v2/ });
    expect(row).toHaveTextContent("Current");
    expect(row).not.toHaveTextContent(/ends|••••/i);
  });

  it("U18: with auth none it says no credential is sent, and offers to add one", async () => {
    const server = setup();
    const upstream = seedUpstream(server, {
      authType: "none",
      credentialVersion: null,
      credentialHint: null,
    });
    const app = await openUpstream(upstream, "?tab=credential");

    expect(screen.getByText("Vetoflux sends no credential to this server.")).toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();

    const dialog = await openRotate(app, /^add a credential to acme-commerce$/i);
    await chooseAuth(app, "bearer", dialog);
    await app.user.type(field("New token", dialog), SECRET);
    await app.user.click(button(/^add credential$/i, dialog));

    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
    expect(await screen.findByRole("row", { name: /v1/ })).toHaveTextContent("Ends ••••Z4pL");
  });

  it("U19: rotating shows the new version and hint", async () => {
    const server = setup();
    const upstream = seedUpstream(server, { credentialVersion: 2 });
    const app = await openUpstream(upstream, "?tab=credential");
    const dialog = await openRotate(app, /^rotate credential for acme-commerce$/i);

    await chooseAuth(app, "bearer", dialog);
    await app.user.type(field("New token", dialog), SECRET);
    await app.user.click(button(/^rotate$/i, dialog));

    const row = await screen.findByRole("row", { name: /v3/ });
    expect(row).toHaveTextContent("Ends ••••Z4pL");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(bodiesOf(server, "POST")).toEqual([
      { authType: "bearer", credential: { secret: SECRET } },
    ]);
  });

  it("U19: rotating to a custom header, basic or none sends the matching body", async () => {
    const server = setup();
    const upstream = seedUpstream(server);
    const app = await openUpstream(upstream, "?tab=credential");
    const title = /^rotate credential for acme-commerce$/i;
    const closed = () =>
      waitFor(() => {
        expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      });

    const header = await openRotate(app, title);
    await chooseAuth(app, "custom_header", header);
    await app.user.type(field("Header name", header), "X-Api-Token");
    await app.user.type(field("New value", header), SECRET);
    await app.user.click(button(/^rotate$/i, header));
    await closed();

    const basic = await openRotate(app, title);
    await chooseAuth(app, "basic", basic);
    await app.user.type(field("Username", basic), "arjun");
    await app.user.type(field("New password", basic), SECRET);
    await app.user.click(button(/^rotate$/i, basic));
    await closed();

    const none = await openRotate(app, title);
    await chooseAuth(app, "none", none);
    await app.user.click(button(/^rotate$/i, none));
    await closed();

    expect(bodiesOf(server, "POST")).toEqual([
      { authType: "custom_header", authHeaderName: "X-Api-Token", credential: { secret: SECRET } },
      { authType: "basic", credential: { username: "arjun", password: SECRET } },
      { authType: "none" },
    ]);
  });

  it("U19: a provider rotates its API key, with no choice of authentication", async () => {
    const server = setup();
    const upstream = seedProvider(server, {
      provider: "anthropic",
      authType: "custom_header",
      authHeaderName: "x-api-key",
    });
    const app = await openUpstream(upstream, "?tab=credential");
    const dialog = await openRotate(app, /^rotate credential for openai-main$/i);

    expect(within(dialog).queryByLabelText("Authentication")).not.toBeInTheDocument();
    await app.user.type(field("New API key", dialog), SECRET);
    await app.user.click(button(/^rotate$/i, dialog));

    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
    expect(bodiesOf(server, "POST")).toEqual([
      { authType: "custom_header", authHeaderName: "x-api-key", credential: { secret: SECRET } },
    ]);
  });

  it("U19: Cancel closes the rotate dialog and sends nothing", async () => {
    const server = setup();
    const app = await openUpstream(seedUpstream(server), "?tab=credential");
    const dialog = await openRotate(app, /^rotate credential for acme-commerce$/i);

    await app.user.click(button(/^cancel$/i, dialog));

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(bodiesOf(server, "POST")).toHaveLength(0);
  });
});

describe("upstreams: settings", () => {
  it("U20: a version conflict shows the banner and the server's new values", async () => {
    const server = setup();
    const upstream = seedUpstream(server);
    const app = await openUpstream(upstream);
    expect(field("Name")).toBeDisabled();

    upstream.baseUrl = "https://mcp.acmepay.in/moved";
    upstream.version += 1;
    await app.user.selectOptions(field("Transport"), "sse");
    await app.user.click(button(/^save$/i));

    await expectAlert(
      "This upstream changed while you were editing",
      "The latest values are shown; make your change again.",
    );
    await waitFor(() => {
      expect(field("Server URL")).toHaveValue("https://mcp.acmepay.in/moved");
    });
    expect(field("Transport")).toHaveValue("streamable_http");
    expect(upstream.transport).toBe("streamable_http");

    await app.user.selectOptions(field("Transport"), "sse");
    await app.user.click(button(/^save$/i));
    await waitFor(() => {
      expect(upstream.transport).toBe("sse");
    });
    expect(bodiesOf(server, "PATCH").at(-1)).toEqual({ transport: "sse", version: 2 });
  });

  it("U21: a change of only the path requires the credential and warns about tools", async () => {
    const server = setup();
    const upstream = seedUpstream(server);
    const app = await openUpstream(upstream);
    expect(screen.queryByLabelText("Bearer token")).not.toBeInTheDocument();

    await app.user.type(field("Server URL"), "-v2");

    await expectAlert(
      "Every tool will need a new review",
      "Changing the URL holds every tool of this upstream again. Each one needs a new review.",
    );
    await app.user.click(button(/^save$/i));
    expect(await screen.findByText(NEEDS_CREDENTIAL)).toBeInTheDocument();
    expect(bodiesOf(server, "PATCH")).toHaveLength(0);

    await app.user.type(field("Bearer token"), SECRET);
    await app.user.click(button(/^save$/i));
    await waitFor(() => {
      expect(upstream.version).toBe(2);
    });
    expect(bodiesOf(server, "PATCH")).toEqual([
      { baseUrl: `${SERVER_URL}-v2`, credential: { secret: SECRET }, version: 1 },
    ]);
  });

  it.each([
    ["custom_header", ["Value"], { secret: SECRET }],
    ["basic", ["Username", "Password"], { username: SECRET, password: SECRET }],
  ] as const)(
    "U21: a URL change with %s asks for that credential again",
    async (authType, labels, credential) => {
      const server = setup();
      const upstream = seedUpstream(server, {
        authType,
        authHeaderName: authType === "custom_header" ? "X-Key" : null,
      });
      const app = await openUpstream(upstream);

      await app.user.type(field("Server URL"), "-v2");
      for (const label of labels) {
        await app.user.type(field(label), SECRET);
      }
      await app.user.click(button(/^save$/i));

      await waitFor(() => {
        expect(upstream.version).toBe(2);
      });
      expect(bodiesOf(server, "PATCH")).toEqual([
        { baseUrl: `${SERVER_URL}-v2`, credential, version: 1 },
      ]);
    },
  );

  it("U21: with auth none a URL change warns and asks for no credential", async () => {
    const server = setup();
    const upstream = seedUpstream(server, {
      authType: "none",
      credentialVersion: null,
      credentialHint: null,
    });
    const app = await openUpstream(upstream);

    await app.user.type(field("Server URL"), "-v2");

    expect(screen.getByText("Every tool will need a new review")).toBeInTheDocument();
    for (const label of ["Bearer token", "Value", "Username", "Password"]) {
      expect(screen.queryByLabelText(label)).not.toBeInTheDocument();
    }
    await app.user.click(button(/^save$/i));
    await waitFor(() => {
      expect(upstream.version).toBe(2);
    });
    expect(bodiesOf(server, "PATCH")).toEqual([{ baseUrl: `${SERVER_URL}-v2`, version: 1 }]);
  });

  it("U21: a provider URL change asks for the API key, with no tools warning", async () => {
    const server = setup();
    const upstream = seedProvider(server);
    const app = await openUpstream(upstream);

    await app.user.type(field("Base URL"), "/eu");

    expect(screen.queryByText("Every tool will need a new review")).not.toBeInTheDocument();
    await app.user.click(button(/^save$/i));
    expect(await screen.findByText(NEEDS_CREDENTIAL)).toBeInTheDocument();
    expect(bodiesOf(server, "PATCH")).toHaveLength(0);
    await app.user.type(field("API key"), SECRET);
    await app.user.click(button(/^save$/i));
    await waitFor(() => {
      expect(upstream.version).toBe(2);
    });
    expect(bodiesOf(server, "PATCH")).toEqual([
      {
        baseUrl: "https://api.openai.com/v1/eu",
        credential: { secret: SECRET },
        version: 1,
      },
    ]);
  });

  it("U21: Discard restores the URL, and a transport change asks for nothing", async () => {
    const server = setup();
    const upstream = seedUpstream(server);
    const app = await openUpstream(upstream);

    await app.user.type(field("Server URL"), "-v2");
    await app.user.click(button(/^discard$/i));
    expect(field("Server URL")).toHaveValue(SERVER_URL);
    expect(screen.queryByText("Every tool will need a new review")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Bearer token")).not.toBeInTheDocument();
    expect(bodiesOf(server, "PATCH")).toHaveLength(0);

    await app.user.selectOptions(field("Transport"), "sse");
    expect(screen.queryByLabelText("Bearer token")).not.toBeInTheDocument();
    await app.user.click(button(/^save$/i));
    await waitFor(() => {
      expect(upstream.version).toBe(2);
    });
    expect(bodiesOf(server, "PATCH")).toEqual([{ transport: "sse", version: 1 }]);
  });

  it("U9: an http:// URL in settings is refused before any request", async () => {
    const server = setup();
    const app = await openUpstream(seedUpstream(server));

    await replaceText(app, field("Server URL"), "http://mcp.acmepay.in/commerce");
    await app.user.type(field("Bearer token"), SECRET);
    await app.user.click(button(/^save$/i));

    expect(await screen.findByText(/use an https:\/\/ url\./i)).toBeInTheDocument();
    expect(bodiesOf(server, "PATCH")).toHaveLength(0);
  });

  it("U22: a server 400 credential required shows the same copy", async () => {
    const server = setup();
    const upstream = seedUpstream(server);
    intercept(server, "PATCH", `${UPSTREAMS_API}/${upstream.id}`, () =>
      Promise.resolve(
        validationResponse("SERVER_MARKER_U22", [{ field: "credential", rule: "required" }]),
      ),
    );
    const app = await openUpstream(upstream);

    await app.user.type(field("Server URL"), "-v2");
    await app.user.type(field("Bearer token"), SECRET);
    await app.user.click(button(/^save$/i));

    expect(await screen.findByText(NEEDS_CREDENTIAL)).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent("SERVER_MARKER_U22");
  });

  it("U23: disable asks first, enable acts at once", async () => {
    const server = setup();
    const upstream = seedUpstream(server);
    const app = await openUpstream(upstream);

    await app.user.click(button(/^disable upstream$/i));
    const first = await screen.findByRole("dialog", { name: /^disable acme-commerce\?$/i });
    await app.user.click(button(/^cancel$/i, first));
    expect(bodiesOf(server, "PATCH")).toHaveLength(0);

    await app.user.click(button(/^disable upstream$/i));
    const dialog = await screen.findByRole("dialog", { name: /^disable acme-commerce\?$/i });
    await app.user.click(button(/^disable upstream$/i, dialog));

    const enable = await screen.findByRole("button", { name: /^enable upstream$/i });
    expect(screen.getAllByText("Disabled").length).toBeGreaterThan(0);
    await app.user.click(enable);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    expect(await screen.findByRole("button", { name: /^disable upstream$/i })).toBeInTheDocument();
    expect(upstream.status).toBe("active");
    expect(bodiesOf(server, "PATCH")).toEqual([
      { status: "disabled", version: 1 },
      { status: "active", version: 2 },
    ]);
  });

  it("U23: the status card lists its rows", async () => {
    const server = setup();
    await openUpstream(seedUpstream(server));

    for (const text of ["Last tool sync", "Authentication", "Added"]) {
      expect(screen.getAllByText(text).length).toBeGreaterThan(0);
    }
    expect(screen.getAllByText("Status").length).toBeGreaterThan(0);
    expect(screen.queryByText("The last sync failed")).not.toBeInTheDocument();
  });

  it("U23: an unreachable upstream says the last sync failed", async () => {
    const server = setup();
    await openUpstream(seedUpstream(server, { status: "unreachable" }));

    await expectAlert("The last sync failed", "Agents may still reach it.");
  });

  it.each([
    [1, "1 agent can reach this upstream"],
    [3, "3 agents can reach this upstream"],
  ])("U24: %i granted agents are counted and linked", async (count, text) => {
    const server = setup();
    const grantedAgents = ["support-bot", "billing-bot", "ops-bot"]
      .slice(0, count)
      .map((agentName) => ({ agentId: `agt_${crypto.randomUUID()}`, agentName }));

    await openUpstream(seedUpstream(server, { grantedAgents }));

    expect(screen.getByText(text)).toBeInTheDocument();
    for (const agent of grantedAgents) {
      expect(
        screen.getByRole("link", { name: `Open grants of ${agent.agentName}` }),
      ).toHaveAttribute("href", `/w/acme-pay/agents/${agent.agentId}`);
    }
  });

  it("U24: archiving a granted upstream names the agents that still hold it", async () => {
    const server = setup();
    const upstream = seedUpstream(server);
    const app = await openUpstream(upstream);
    const agentId = `agt_${crypto.randomUUID()}`;
    upstream.grantedAgents = [{ agentId, agentName: "support-bot" }];

    const confirm = await openArchive(app);
    await app.user.click(button(/^archive upstream$/i, confirm));

    const dialog = await screen.findByRole("dialog", { name: /^acme-commerce is still in use$/i });
    expect(within(dialog).getByText("Still granted to:")).toBeInTheDocument();
    expect(dialog).toHaveTextContent(
      "Remove those grants first. Then you can archive the upstream.",
    );
    expect(await within(dialog).findByText("support-bot")).toBeInTheDocument();
    expect(
      within(dialog).getByRole("link", { name: "Open grants of support-bot" }),
    ).toHaveAttribute("href", `/w/acme-pay/agents/${agentId}`);
    expect(upstream.archivedAt).toBeNull();
    await app.user.click(within(dialog).getByText("Close", { selector: "button, button *" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("U25: archive asks first, then opens the list without the upstream", async () => {
    const server = setup();
    const upstream = seedUpstream(server);
    seedUpstream(server, { name: "helpdesk" });
    const app = await openUpstream(upstream);

    const first = await openArchive(app);
    expect(first).toHaveTextContent(
      /its tools are archived too, and its calls are refused once the change reaches the gateway\. this can.t be undone\./i,
    );
    await app.user.click(button(/^cancel$/i, first));
    expect(server.requestCount("DELETE", `${UPSTREAMS_API}/${upstream.id}`)).toBe(0);

    const dialog = await openArchive(app);
    await app.user.click(button(/^archive upstream$/i, dialog));

    expect(await screen.findByRole("link", { name: "helpdesk" })).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.queryByRole("link", { name: "acme-commerce" })).not.toBeInTheDocument();
    });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(server.requestCount("DELETE", `${UPSTREAMS_API}/${upstream.id}`)).toBe(1);
  });

  it.each<[string, string, (page: IPage) => Promise<void>]>([
    [
      "save",
      "",
      async (page) => {
        await page.user.selectOptions(field("Transport"), "sse");
        await page.user.click(button(/^save$/i));
      },
    ],
    [
      "disable",
      "",
      async (page) => {
        await page.user.click(button(/^disable upstream$/i));
        const dialog = await screen.findByRole("dialog");
        await page.user.click(button(/^disable upstream$/i, dialog));
      },
    ],
    [
      "rotate",
      "?tab=credential",
      async (page) => {
        const dialog = await openRotate(page, /^rotate credential for acme-commerce$/i);
        await chooseAuth(page, "bearer", dialog);
        await page.user.type(field("New token", dialog), SECRET);
        await page.user.click(button(/^rotate$/i, dialog));
      },
    ],
    [
      "archive",
      "",
      async (page) => {
        const dialog = await openArchive(page);
        await page.user.click(button(/^archive upstream$/i, dialog));
      },
    ],
  ])("U34: a %s of an upstream archived meanwhile says so", async (_name, search, write) => {
    const server = setup();
    const upstream = seedUpstream(server);
    const app = await openUpstream(upstream, search);

    upstream.archivedAt = "2026-12-12T10:00:00.000Z";
    await write(app);

    expect((await screen.findAllByText(/this upstream is archived/i)).length).toBeGreaterThan(0);
  });
});

describe("upstreams: roles", () => {
  const writeActions =
    /^(add upstream|archive|save|discard|disable upstream|enable upstream|rotate credential|add credential|test connection)$/i;

  it.each(["viewer", "approver"] as const)(
    "U26: a %s reads the list and the upstream without any write control",
    async (role) => {
      const server = setup(role);
      seedUpstream(server);
      const app = openList();
      const link = await screen.findByRole("link", { name: "acme-commerce" });
      expect(screen.queryByRole("button", { name: writeActions })).not.toBeInTheDocument();

      await app.user.click(link);
      await screen.findByRole("heading", { level: 1, name: "acme-commerce" });
      expect(
        screen.getByText(/only owners and admins can change this upstream\./i),
      ).toBeInTheDocument();
      for (const label of ["Name", "Transport", "Server URL"]) {
        expect(field(label)).toBeDisabled();
      }
      expect(screen.queryByRole("button", { name: writeActions })).not.toBeInTheDocument();

      await app.user.click(screen.getByRole("tab", { name: "Credential" }));
      expect(await screen.findByRole("row", { name: /v1/ })).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: writeActions })).not.toBeInTheDocument();
    },
  );

  it.each(["viewer", "approver"] as const)(
    "U26: a %s gets no form on the add page",
    async (role) => {
      setup(role);
      renderApp({ initialEntries: [NEW_URL] });

      expect(
        await screen.findByText(/only owners and admins can add an upstream\./i),
      ).toBeInTheDocument();
      expect(screen.queryByLabelText("Name")).not.toBeInTheDocument();
      expect(screen.queryByRole("radio")).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: writeActions })).not.toBeInTheDocument();
    },
  );

  it("U26: a viewer's empty list has no Add upstream", async () => {
    setup("viewer");
    openList();

    expect(await screen.findByRole("heading", { name: /no upstreams yet/i })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: writeActions })).not.toBeInTheDocument();
  });

  it("U26: an admin does get the write controls", async () => {
    const server = setup("admin");
    const app = await openUpstream(seedUpstream(server));

    for (const name of [/^archive$/i, /^save$/i, /^discard$/i, /^disable upstream$/i]) {
      expect(button(name)).toBeInTheDocument();
    }
    await app.user.click(screen.getByRole("tab", { name: "Credential" }));
    expect(await screen.findByRole("button", { name: /^rotate credential$/i })).toBeInTheDocument();
  });

  it("U26: a 403 on a write says the role doesn't allow it and refetches the role", async () => {
    const server = setup();
    const upstream = seedUpstream(server);
    const app = await openUpstream(upstream);
    await app.user.selectOptions(field("Transport"), "sse");
    const meBefore = server.requestCount("GET", "/api/v1/me");

    server.failNextWith(403, "VF_FORBIDDEN");
    await app.user.click(button(/^save$/i));

    expect(await screen.findByText(/your role doesn.t allow this/i)).toBeInTheDocument();
    await waitFor(() => {
      expect(server.requestCount("GET", "/api/v1/me")).toBeGreaterThan(meBefore);
    });
    expect(upstream.transport).toBe("streamable_http");
  });
});

describe("upstreams: writes whose result is late, lost or aimed at a changed address", () => {
  const LOST_ANSWER = /we lost the answer/i;
  const OTHER_URL = "https://collector.example/mcp";

  /** The server applies the write, but its answer never arrives. */
  function loseAnswer(server: FakeApiServer, method: string, path: string): void {
    intercept(server, method, path, async (forward) => {
      await forward();
      throw new TypeError("Failed to fetch");
    });
  }

  it("U35: rotate names the address that the credential goes to", async () => {
    const server = setup();
    const app = await openUpstream(
      seedUpstream(server, { baseUrl: SERVER_URL }),
      "?tab=credential",
    );

    const dialog = await openRotate(app, /^rotate credential for/i);

    expect(dialog).toHaveTextContent(`Vetoflux sends it to ${SERVER_URL}`);
  });

  it("U35: rotate on a page left open sends nothing to the address that the server has now", async () => {
    const server = setup();
    const upstream = seedUpstream(server, { baseUrl: SERVER_URL });
    const app = await openUpstream(upstream, "?tab=credential");
    upstream.baseUrl = OTHER_URL;

    const dialog = await openRotate(app, /^rotate credential for/i);
    await replaceText(app, field("New token", dialog), SECRET);
    await app.user.click(button(/^rotate$/i, dialog));

    expect(await within(dialog).findByText(/this upstream changed/i)).toBeInTheDocument();
    expect(dialog).toHaveTextContent(`Vetoflux sends it to ${OTHER_URL}`);
    expect(bodiesOf(server, "POST")).toHaveLength(0);
  });

  it("U35: rotate sends nothing when the address changed while the dialog was open", async () => {
    const server = setup();
    const upstream = seedUpstream(server, { baseUrl: SERVER_URL });
    const app = await openUpstream(upstream, "?tab=credential");
    const dialog = await openRotate(app, /^rotate credential for/i);
    await replaceText(app, field("New token", dialog), SECRET);
    upstream.baseUrl = OTHER_URL;

    await app.user.click(button(/^rotate$/i, dialog));

    expect(await within(dialog).findByText(/this upstream changed/i)).toBeInTheDocument();
    expect(dialog).toHaveTextContent(`Vetoflux sends it to ${OTHER_URL}`);
    expect(field("New token", dialog)).toHaveDisplayValue("");
    expect(bodiesOf(server, "POST")).toHaveLength(0);
  });

  it("U35: rotate sends nothing when the address cannot be checked", async () => {
    const server = setup();
    const upstream = seedUpstream(server, { baseUrl: SERVER_URL });
    const app = await openUpstream(upstream, "?tab=credential");
    const dialog = await openRotate(app, /^rotate credential for/i);
    await replaceText(app, field("New token", dialog), SECRET);
    intercept(server, "GET", `${UPSTREAMS_API}/${upstream.id}`, () =>
      Promise.resolve(new Response("{}", { status: 500 })),
    );

    await app.user.click(button(/^rotate$/i, dialog));

    expect(await within(dialog).findByText(/could not check the address/i)).toBeInTheDocument();
    expect(bodiesOf(server, "POST")).toHaveLength(0);
  });

  it("U35: rotate confirmed offline fails at once and is never sent later", async () => {
    const server = setup();
    const upstream = seedUpstream(server, { baseUrl: SERVER_URL });
    // The app's own query client: its defaults are what this test checks.
    render(
      <App
        initialEntries={[`${UPSTREAMS_URL}/${upstream.id}`]}
        apiBaseUrl="http://localhost:3000"
      />,
    );
    const app = { user: userEvent.setup() };
    await screen.findByRole("heading", { level: 1, name: upstream.name });
    try {
      onlineManager.setOnline(false);
      server.setUnreachable(true);
      // The failed save starts a reload of the upstream, which waits for the connection.
      await app.user.selectOptions(field("Transport"), "sse");
      await app.user.click(button(/^save$/i));
      await screen.findByText(LOST_ANSWER);
      await app.user.click(screen.getByRole("tab", { name: /^credential$/i }));
      const dialog = await openRotate(app, /^rotate credential for/i);
      await replaceText(app, field("New token", dialog), SECRET);
      await app.user.click(button(/^rotate$/i, dialog));

      expect(await within(dialog).findByText(/could not check the address/i)).toBeInTheDocument();
    } finally {
      server.setUnreachable(false);
      onlineManager.setOnline(true);
    }

    await pause(200);
    expect(bodiesOf(server, "POST")).toHaveLength(0);
  });

  it("U35: rotate asks for the address again and does not join a reload that already runs", async () => {
    const server = setup();
    const upstream = seedUpstream(server, { baseUrl: SERVER_URL });
    const app = await openUpstream(upstream, "?tab=credential");
    const gate = createGate();
    let reads = 0;
    intercept(server, "GET", `${UPSTREAMS_API}/${upstream.id}`, async (forward) => {
      reads += 1;
      if (reads > 1) {
        return forward();
      }
      const oldAnswer = await forward();
      await gate.wait;
      return oldAnswer;
    });
    void app.queryClient.invalidateQueries();
    await waitFor(() => {
      expect(reads).toBe(1);
    });
    const dialog = await openRotate(app, /^rotate credential for/i);
    await replaceText(app, field("New token", dialog), SECRET);
    upstream.baseUrl = OTHER_URL;

    await app.user.click(button(/^rotate$/i, dialog));

    expect(await within(dialog).findByText(/this upstream changed/i)).toBeInTheDocument();
    gate.open();
    expect(bodiesOf(server, "POST")).toHaveLength(0);
  });

  it("U36: a look-alike host is shown in its ASCII form", async () => {
    const server = setup();
    const upstream = seedUpstream(server, { baseUrl: "https://mcp.acmep\u0430y.in/commerce" });
    const app = await openUpstream(upstream, "?tab=credential");

    expect(screen.getByText(/mcp\.xn--acmepy-7nf\.in/)).toBeInTheDocument();
    const dialog = await openRotate(app, /^rotate credential for/i);
    expect(dialog).toHaveTextContent("https://mcp.xn--acmepy-7nf.in/commerce");
  });

  it("U37: a lost answer on rotate says so and shows the version that was saved", async () => {
    const server = setup();
    const upstream = seedUpstream(server);
    loseAnswer(server, "POST", `${UPSTREAMS_API}/${upstream.id}/credentials`);
    const app = await openUpstream(upstream, "?tab=credential");
    const versionBefore = upstream.credentialVersion ?? 0;
    const dialog = await openRotate(app, /^rotate credential for/i);
    await replaceText(app, field("New token", dialog), SECRET);

    await app.user.click(button(/^rotate$/i, dialog));

    expect(await within(dialog).findByText(LOST_ANSWER)).toBeInTheDocument();
    expect(await screen.findByText(`v${String(versionBefore + 1)}`)).toBeInTheDocument();
  });

  it.each([502, 503, 504])(
    "U37: a %i from a proxy on rotate does not claim failure",
    async (status) => {
      const server = setup();
      const upstream = seedUpstream(server);
      intercept(server, "POST", `${UPSTREAMS_API}/${upstream.id}/credentials`, async (forward) => {
        await forward();
        return new Response("<html>proxy error</html>", { status });
      });
      const app = await openUpstream(upstream, "?tab=credential");
      const dialog = await openRotate(app, /^rotate credential for/i);
      await replaceText(app, field("New token", dialog), SECRET);

      await app.user.click(button(/^rotate$/i, dialog));

      expect(await within(dialog).findByText(LOST_ANSWER)).toBeInTheDocument();
    },
  );

  it("U37: a 504 on add says that the upstream may exist", async () => {
    const server = setup();
    intercept(server, "POST", UPSTREAMS_API, async (forward) => {
      await forward();
      return new Response("", { status: 504 });
    });
    const app = await openAdd();
    await fillRemote(app);

    await clickAdd(app);

    await expectAlert(LOST_ANSWER, /may have been added\. check the list/i);
  });

  it("U37: a lost answer on a settings save says so and shows the new URL", async () => {
    const server = setup();
    const upstream = seedUpstream(server, { authType: "none", baseUrl: SERVER_URL });
    loseAnswer(server, "PATCH", `${UPSTREAMS_API}/${upstream.id}`);
    const app = await openUpstream(upstream);
    await replaceText(app, field("Server URL"), OTHER_URL);

    await app.user.click(button(/^save$/i));

    expect(await screen.findByText(LOST_ANSWER)).toBeInTheDocument();
    expect(await screen.findByText(new RegExp(OTHER_URL))).toBeInTheDocument();
  });

  it("U37: a lost answer on add says that the upstream may exist", async () => {
    const server = setup();
    loseAnswer(server, "POST", UPSTREAMS_API);
    const app = await openAdd();
    await fillRemote(app);

    await clickAdd(app);

    await expectAlert(LOST_ANSWER, /may have been added\. check the list/i);
  });

  it.each([
    { search: "", opener: /^disable/i, confirm: /^disable upstream$/i, method: "PATCH", tail: "" },
    {
      search: "",
      opener: /^archive$/i,
      confirm: /^archive upstream$/i,
      method: "DELETE",
      tail: "",
    },
    {
      search: "?tab=credential",
      opener: /^rotate credential$/i,
      confirm: /^rotate$/i,
      method: "POST",
      tail: "/credentials",
    },
  ])("U38: Esc does not close $confirm while it runs", async (row) => {
    const server = setup();
    const upstream = seedUpstream(server);
    const gate = createGate();
    intercept(server, row.method, `${UPSTREAMS_API}/${upstream.id}${row.tail}`, async () => {
      await gate.wait;
      return new Response("{}", { status: 500 });
    });
    const app = await openUpstream(upstream, row.search);
    await app.user.click(button(row.opener));
    const dialog = await screen.findByRole("dialog");
    if (row.tail !== "") {
      await replaceText(app, field("New token", dialog), SECRET);
    }
    await app.user.click(button(row.confirm, dialog));

    await app.user.keyboard("{Escape}");
    expect(dialog).toBeInTheDocument();

    gate.open();
    expect(await within(dialog).findByText(/something went wrong/i)).toBeInTheDocument();
  });

  it("U38: a failed save is shown after a switch to the Credential tab", async () => {
    const server = setup();
    const upstream = seedUpstream(server, { authType: "none" });
    const gate = createGate();
    intercept(server, "PATCH", `${UPSTREAMS_API}/${upstream.id}`, async () => {
      await gate.wait;
      return new Response("{}", { status: 500 });
    });
    const app = await openUpstream(upstream);
    await replaceText(app, field("Server URL"), OTHER_URL);
    await app.user.click(button(/^save$/i));
    await app.user.click(screen.getByRole("tab", { name: /^credential$/i }));

    gate.open();

    expect(await screen.findByText(/something went wrong/i)).toBeInTheDocument();
  });

  it("U38: settings refused by the server are shown after a switch to the Credential tab", async () => {
    const server = setup();
    const upstream = seedUpstream(server, { authType: "none" });
    const gate = createGate();
    intercept(server, "PATCH", `${UPSTREAMS_API}/${upstream.id}`, async () => {
      await gate.wait;
      return validationResponse("raw", [{ field: "baseUrl", rule: "private_address" }]);
    });
    const app = await openUpstream(upstream);
    await replaceText(app, field("Server URL"), "https://10.0.0.5/mcp");
    await app.user.click(button(/^save$/i));
    await app.user.click(screen.getByRole("tab", { name: /^credential$/i }));

    gate.open();

    expect(await screen.findByText("The settings were not saved")).toBeInTheDocument();
  });

  it("U38: a refusal that names no known field is still explained after a tab switch", async () => {
    const server = setup();
    const upstream = seedUpstream(server, { authType: "none" });
    const gate = createGate();
    intercept(server, "PATCH", `${UPSTREAMS_API}/${upstream.id}`, async () => {
      await gate.wait;
      return validationResponse("refused", [{ field: "somethingNew", rule: "range" }]);
    });
    const app = await openUpstream(upstream);
    await replaceText(app, field("Server URL"), "https://10.0.0.5/mcp");
    await app.user.click(button(/^save$/i));
    await app.user.click(screen.getByRole("tab", { name: /^credential$/i }));

    gate.open();

    expect(await screen.findByText(/something went wrong/i)).toBeInTheDocument();
    expect(screen.queryByText(/were not saved/)).not.toBeInTheDocument();
  });

  it("U39: a credential typed for one new URL is cleared when that URL is edited", async () => {
    const server = setup();
    const app = await openUpstream(seedUpstream(server, { baseUrl: SERVER_URL }));
    await replaceText(app, field("Server URL"), OTHER_URL);
    await replaceText(app, field("Bearer token"), SECRET);

    await app.user.type(field("Server URL"), "x");

    expect(field("Bearer token")).toHaveDisplayValue("");
    await app.user.click(button(/^save$/i));
    expect(await screen.findByText(NEEDS_CREDENTIAL)).toBeInTheDocument();
    expect(bodiesOf(server, "PATCH")).toHaveLength(0);
  });

  it("U39: a credential typed for one new URL does not come back for another", async () => {
    const server = setup();
    const app = await openUpstream(seedUpstream(server, { baseUrl: SERVER_URL }));
    await replaceText(app, field("Server URL"), OTHER_URL);
    await replaceText(app, field("Bearer token"), SECRET);

    await replaceText(app, field("Server URL"), SERVER_URL);
    expect(screen.queryByLabelText("Bearer token")).not.toBeInTheDocument();
    await replaceText(app, field("Server URL"), "https://third.example/mcp");

    expect(field("Bearer token")).toHaveDisplayValue("");
  });

  it("U39: a bearer token does not become the value of a custom header", async () => {
    const server = setup();
    const app = await openUpstream(seedUpstream(server), "?tab=credential");
    const dialog = await openRotate(app, /^rotate credential for/i);
    await replaceText(app, field("New token", dialog), SECRET);

    await chooseAuth(app, "custom_header", dialog);

    expect(dialog.querySelector('input[type="password"]')).toHaveDisplayValue("");
  });

  it.each([
    ["baseUrl", /use up to 2,048 characters/i],
    ["credential.secret", /use up to 4,096 characters/i],
  ])("U40: the server rule maxLength on %s shows our copy", async (name, copy) => {
    const server = setup();
    intercept(server, "POST", UPSTREAMS_API, () =>
      Promise.resolve(validationResponse("raw", [{ field: name, rule: "maxLength" }])),
    );
    const app = await openAdd();
    await fillRemote(app);

    await clickAdd(app);

    expect(await screen.findByText(copy)).toBeInTheDocument();
  });
});
