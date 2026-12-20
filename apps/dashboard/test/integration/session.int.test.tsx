import { screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSessionRuntime } from "../../src/features/auth/session/session-runtime.ts";
import { FakeApiServer } from "../fakes/fake-api-server.ts";
import { FakeBroadcastChannelHub } from "../fakes/fake-broadcast-channel.ts";
import { FakeWebLocks } from "../fakes/fake-web-locks.ts";
import { createTestQueryClient, renderApp } from "../support/render-app.tsx";

describe("session lifecycle", () => {
  let server: FakeApiServer;
  let locks: FakeWebLocks;
  let channelHub: FakeBroadcastChannelHub;

  beforeEach(() => {
    server = new FakeApiServer({ delayMs: 10 });
    locks = new FakeWebLocks();
    channelHub = new FakeBroadcastChannelHub();

    vi.stubGlobal("fetch", server.fetch);
    Object.defineProperty(navigator, "locks", {
      configurable: true,
      value: locks,
    });
    vi.stubGlobal(
      "BroadcastChannel",
      class {
        readonly #inner: ReturnType<FakeBroadcastChannelHub["createChannel"]>;
        constructor(name: string) {
          this.#inner = channelHub.createChannel(name);
        }
        get name() {
          return this.#inner.name;
        }
        get onmessage() {
          return this.#inner.onmessage;
        }
        set onmessage(handler) {
          this.#inner.onmessage = handler;
        }
        postMessage(data: unknown) {
          this.#inner.postMessage(data);
        }
        addEventListener(type: string, listener: (event: MessageEvent<unknown>) => void) {
          this.#inner.addEventListener(type, listener);
        }
        removeEventListener(type: string, listener: (event: MessageEvent<unknown>) => void) {
          this.#inner.removeEventListener(type, listener);
        }
        close() {
          this.#inner.close();
        }
      },
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("keeps the access token out of localStorage, sessionStorage and document.cookie after sign-in", async () => {
    const storageSetSpy = vi.spyOn(Storage.prototype, "setItem");
    const cookieSetSpy = vi.spyOn(Document.prototype, "cookie", "set");
    const user = server.seedUser({
      email: "arjun@acmepay.in",
      display_name: "Arjun Menon",
      password: "correct-horse-battery-staple",
    });

    const app = renderApp({ initialEntries: ["/login"] });
    await app.user.type(screen.getByLabelText(/work email/i), user.email);
    await app.user.type(screen.getByLabelText(/^password$/i), "correct-horse-battery-staple");
    await app.user.click(screen.getByRole("button", { name: /^sign in$/i }));

    expect(
      await screen.findByRole("heading", { name: /create your workspace/i }),
    ).toBeInTheDocument();
    expect(storageSetSpy).not.toHaveBeenCalled();
    expect(cookieSetSpy).not.toHaveBeenCalled();
    storageSetSpy.mockRestore();
    cookieSetSpy.mockRestore();
  });

  it("two tabs that load at the same time both stay signed in (one refresh at a time across tabs)", async () => {
    const user = server.seedUser({
      email: "arjun@acmepay.in",
      display_name: "Arjun Menon",
    });
    server.seedSession(user);

    const tab1 = renderApp({ initialEntries: ["/app"] });
    renderApp({ initialEntries: ["/app"] });

    await waitFor(() => {
      expect(tab1.getAllByRole("heading", { name: /create your workspace/i })).toHaveLength(2);
    });
    expect(locks.requestCount).toBe(2);
    expect(server.requestCount("POST", "/api/v1/auth/refresh")).toBe(2);
    expect(screen.queryByText(/your session ended/i)).not.toBeInTheDocument();
  });

  it("many requests that get VF_TOKEN_EXPIRED at once cause exactly one refresh, then each retries once", async () => {
    const user = server.seedUser({
      email: "arjun@acmepay.in",
      display_name: "Arjun Menon",
    });
    server.seedSession(user);

    const runtime = createSessionRuntime({
      apiBaseUrl: "http://localhost:3000",
      queryClient: createTestQueryClient(),
    });
    await runtime.boot();
    server.expireActiveAccessToken();

    const results = await Promise.all([
      runtime.httpClient.request<{ user: { email: string } }>("/api/v1/me"),
      runtime.httpClient.request<{ user: { email: string } }>("/api/v1/me"),
      runtime.httpClient.request<{ user: { email: string } }>("/api/v1/me"),
      runtime.httpClient.request<{ user: { email: string } }>("/api/v1/me"),
      runtime.httpClient.request<{ user: { email: string } }>("/api/v1/me"),
    ]);

    expect(results).toHaveLength(5);
    for (const res of results) {
      expect(res.user.email).toBe("arjun@acmepay.in");
    }
    expect(server.requestCount("POST", "/api/v1/auth/refresh")).toBe(2);
    expect(server.requestCount("GET", "/api/v1/me")).toBe(10);
  });

  it("VF_REFRESH_REUSED during a refresh signs out and shows 'Your session ended'", async () => {
    const user = server.seedUser({
      email: "arjun@acmepay.in",
      display_name: "Arjun Menon",
    });
    server.seedSession(user);
    server.failNextWith(401, "VF_REFRESH_REUSED", "req_reused_1");

    renderApp({ initialEntries: ["/app"] });

    expect(await screen.findByText(/your session ended/i)).toBeInTheDocument();
    expect(screen.getByText(/please sign in again/i)).toBeInTheDocument();
  });

  it("signing out in one tab signs out the other tab", async () => {
    const user = server.seedUser({
      email: "arjun@acmepay.in",
      display_name: "Arjun Menon",
    });
    server.seedSession(user);

    const tab1 = renderApp({ initialEntries: ["/app"] });
    renderApp({ initialEntries: ["/app"] });

    let signOutButtons: HTMLElement[] = [];
    await waitFor(() => {
      signOutButtons = screen.getAllByRole("button", { name: /sign out/i });
      expect(signOutButtons).toHaveLength(2);
    });
    const firstSignOut = signOutButtons[0];
    if (firstSignOut === undefined) {
      throw new Error("Expected first Sign out button");
    }

    await tab1.user.click(firstSignOut);

    await waitFor(() => {
      expect(screen.getAllByRole("heading", { name: /welcome back/i })).toHaveLength(2);
    });
  });

  it("loading with no session cookie goes to /login and keeps return_to", async () => {
    const assignSpy = vi.fn();
    const originalLocation = window.location;
    Object.defineProperty(window, "location", {
      configurable: true,
      value: { assign: assignSpy },
    });

    try {
      const app = renderApp({ initialEntries: ["/app?view=overview"] });

      expect(await screen.findByRole("heading", { name: /^welcome back$/i })).toBeInTheDocument();
      await app.user.click(screen.getByRole("button", { name: /continue with google/i }));

      expect(assignSpy).toHaveBeenCalledWith(
        "http://localhost:3000/api/v1/auth/google/start?returnTo=%2Fapp%3Fview%3Doverview",
      );
    } finally {
      Object.defineProperty(window, "location", {
        configurable: true,
        value: originalLocation,
      });
    }
  });

  it("loading with a valid cookie restores the session and shows the user's workspace", async () => {
    const user = server.seedUser({
      email: "arjun@acmepay.in",
      display_name: "Arjun Menon",
      workspaces: [
        {
          id: "ws_00000000-0000-4000-8000-000000000001",
          slug: "acme-pay",
          name: "Acme Pay",
          role: "owner",
        },
        {
          id: "ws_00000000-0000-4000-8000-000000000002",
          slug: "acme-staging",
          name: "Acme Pay · staging",
          role: "viewer",
        },
      ],
    });
    server.seedSession(user);

    renderApp({ initialEntries: ["/app"] });

    expect(await screen.findByRole("heading", { name: /^settings$/i })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /^members$/i, selected: true })).toBeInTheDocument();
    expect(screen.getByText(/arjun@acmepay\.in/)).toBeInTheDocument();
    expect(await screen.findByText("Acme Pay")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /arjun menon/i })).toBeInTheDocument();
  });

  it("an unreachable API at load shows Retry, not the sign-in page", async () => {
    server.setUnreachable(true);

    const app = renderApp({ initialEntries: ["/app"] });

    expect(await screen.findByText(/can't reach vetoflux/i)).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: /welcome back/i })).not.toBeInTheDocument();

    const user = server.seedUser({
      email: "arjun@acmepay.in",
      display_name: "Arjun Menon",
    });
    server.seedSession(user);
    server.setUnreachable(false);

    await app.user.click(screen.getByRole("button", { name: /retry/i }));

    expect(
      await screen.findByRole("heading", { name: /create your workspace/i }),
    ).toBeInTheDocument();
  });

  it("expired access token + refresh 401 lands on /login with an empty cache", async () => {
    const user = server.seedUser({
      email: "arjun@acmepay.in",
      display_name: "Arjun Menon",
    });
    server.seedSession(user);

    const app = renderApp({ initialEntries: ["/app"] });
    expect(
      await screen.findByRole("heading", { name: /create your workspace/i }),
    ).toBeInTheDocument();
    expect(app.queryClient.getQueryCache().getAll().length).toBeGreaterThan(0);

    server.expireActiveAccessToken();
    server.clearRefreshCookie();

    await app.queryClient.refetchQueries();

    expect(await screen.findByRole("heading", { name: /^welcome back$/i })).toBeInTheDocument();
    expect(app.queryClient.getQueryCache().getAll()).toHaveLength(0);
  });

  it("sign-out while a refresh is in flight stays signed out", async () => {
    const user = server.seedUser({
      email: "arjun@acmepay.in",
      display_name: "Arjun Menon",
    });
    server.seedSession(user);

    const app = renderApp({ initialEntries: ["/app"] });
    expect(
      await screen.findByRole("heading", { name: /create your workspace/i }),
    ).toBeInTheDocument();

    let releaseRefresh: () => void = () => {};
    let resolveRefreshStarted: () => void = () => {};
    const refreshStarted = new Promise<void>((resolve) => {
      resolveRefreshStarted = resolve;
    });

    const baseFetch = server.fetch;
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const url =
        typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      const response = await baseFetch(input, init);
      if (url.endsWith("/api/v1/auth/refresh")) {
        resolveRefreshStarted();
        await new Promise<void>((resolve) => {
          releaseRefresh = resolve;
        });
      }
      return response;
    });

    server.expireActiveAccessToken();
    const refetchPromise = app.queryClient.refetchQueries();

    await refreshStarted;
    await app.user.click(screen.getByRole("button", { name: /sign out/i }));

    expect(await screen.findByRole("heading", { name: /^welcome back$/i })).toBeInTheDocument();

    releaseRefresh();
    await refetchPromise;

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: /^welcome back$/i })).toBeInTheDocument();
      expect(
        screen.queryByRole("heading", { name: /create your workspace/i }),
      ).not.toBeInTheDocument();
    });
    expect(app.queryClient.getQueryCache().getAll()).toHaveLength(0);
  });

  it("hung boot refresh times out and shows 'Can't reach Vetoflux'", async () => {
    const timeoutSpy = vi.spyOn(AbortSignal, "timeout").mockImplementation(() => {
      const controller = new AbortController();
      setTimeout(() => {
        controller.abort(new DOMException("The operation timed out.", "TimeoutError"));
      }, 20);
      return controller.signal;
    });

    vi.stubGlobal(
      "fetch",
      (input: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          const signal = input instanceof Request ? input.signal : init?.signal;
          signal?.addEventListener("abort", () => {
            const reason: unknown = signal.reason;
            reject(
              reason instanceof Error ? reason : new DOMException("Timed out", "TimeoutError"),
            );
          });
        }),
    );

    renderApp({ initialEntries: ["/app"] });

    expect(await screen.findByText(/can't reach vetoflux/i)).toBeInTheDocument();
    expect(timeoutSpy).toHaveBeenCalledWith(15_000);
    timeoutSpy.mockRestore();
  });

  it("RequireGuest boots the session: a signed-in user opening /login lands on /app", async () => {
    const user = server.seedUser({
      email: "arjun@acmepay.in",
      display_name: "Arjun Menon",
    });
    server.seedSession(user);

    renderApp({ initialEntries: ["/login"] });

    expect(
      await screen.findByRole("heading", { name: /create your workspace/i }),
    ).toBeInTheDocument();
  });
});
