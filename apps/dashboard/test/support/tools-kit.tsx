import type { QueryClient } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { expect, vi } from "vitest";
import { App } from "../../src/app/app.tsx";
import {
  FakeApiServer,
  type IFakeToolRecord,
  type FakeUpstreamRecord,
  type ISeedToolOptions,
  type SeedUpstreamOptions,
} from "../fakes/fake-api-server.ts";
import { createTestQueryClient, renderApp, type IRenderedApp } from "./render-app.tsx";

export const WS_ID = "ws_00000000-0000-4000-8000-000000000001";
export const WORKSPACE_API = `/api/v1/workspaces/${WS_ID}`;
export const TOOLS_API = `${WORKSPACE_API}/tools`;
export const UPSTREAMS_API = `${WORKSPACE_API}/upstreams`;
export const TOOLS_URL = "/w/acme-pay/tools";
export const UPSTREAMS_URL = "/w/acme-pay/upstreams";

export type Role = "owner" | "admin" | "approver" | "viewer";

export interface IToolsWorld {
  readonly server: FakeApiServer;
  readonly upstream: FakeUpstreamRecord;
  readonly userId: string;
}

/** A signed-in member of Acme Pay, and one remote MCP upstream named acme-commerce. */
export function setupTools(role: Role = "owner", upstream: SeedUpstreamOptions = {}): IToolsWorld {
  const server = new FakeApiServer({ delayMs: 5 });
  vi.stubGlobal("fetch", server.fetch);
  const member = server.seedUser({
    email: "arjun@acmepay.in",
    display_name: "Arjun Menon",
    workspaces: [{ id: WS_ID, slug: "acme-pay", name: "Acme Pay", role }],
  });
  server.seedSession(member);
  return { server, upstream: server.seedUpstream(WS_ID, upstream), userId: member.id };
}

export function seedTool(
  { server, upstream }: IToolsWorld,
  options: Partial<ISeedToolOptions> = {},
): IFakeToolRecord {
  return server.seedTool(WS_ID, { upstreamId: upstream.id, ...options });
}

/** Sends one method and path to `handler`; every other request reaches the fake as usual. */
export function intercept(
  server: FakeApiServer,
  matches: (method: string, url: URL) => boolean,
  handler: (forward: () => Promise<Response>) => Promise<Response>,
): void {
  vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => {
    const request = input instanceof Request ? input : null;
    const url = new URL(
      typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url,
    );
    const method = (init?.method ?? request?.method ?? "GET").toUpperCase();
    const forward = () => server.fetch(input, init);
    return matches(method, url) ? handler(forward) : forward();
  });
}

export function createGate(): { readonly wait: Promise<void>; readonly open: () => void } {
  let open: () => void = () => {};
  const wait = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { wait, open };
}

export function errorResponse(status: number, code: string): Response {
  return new Response(
    JSON.stringify({
      statusCode: status,
      message: "SERVER MESSAGE",
      error: { code, ruleId: null, requestId: "req_test", retryable: false },
    }),
    { status, headers: { "content-type": "application/json" } },
  );
}

export async function openTool(tool: IFakeToolRecord): Promise<IRenderedApp> {
  const app = renderApp({ initialEntries: [`${TOOLS_URL}/${tool.id}`] });
  await screen.findByRole("heading", { level: 1, name: tool.name });
  return app;
}

/** Uses the real address bar, which renderApp's MemoryRouter never touches. */
export function openInBrowser(path: string): { user: UserEvent; queryClient: QueryClient } {
  window.history.replaceState(null, "", path);
  const queryClient = createTestQueryClient();
  const user = userEvent.setup();
  render(<App apiBaseUrl="http://localhost:3000" queryClient={queryClient} />);
  return { user, queryClient };
}

export function button(name: RegExp | string, scope?: HTMLElement): HTMLElement {
  const queries = scope === undefined ? screen : within(scope);
  return queries.getByRole("button", { name });
}

export function card(name: RegExp | string): Promise<HTMLElement> {
  return screen.findByRole("region", { name });
}

/** The text of the diff lines of one kind, in the order of the page. */
export function diffLines(kind: "added" | "removed" | "same"): string[] {
  return [...document.querySelectorAll(`[data-diff="${kind}"] pre`)].map(
    (line) => line.textContent,
  );
}

export async function expectAlert(title: RegExp | string, message: RegExp | string): Promise<void> {
  const heading = await screen.findByText(title);
  expect(heading.closest('[role="alert"], [role="status"]')).toHaveTextContent(message);
}

export function requestsTo(server: FakeApiServer, method: string, ending: string): number {
  return server.requests.filter((req) => req.method === method && req.path.endsWith(ending)).length;
}
