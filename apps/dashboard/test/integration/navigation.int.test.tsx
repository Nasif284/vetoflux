import { render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ErrorBoundary } from "../../src/app/error-boundary.tsx";
import { ApiError } from "../../src/shared/api-client/api-error.ts";
import { FakeApiServer } from "../fakes/fake-api-server.ts";
import { renderApp } from "../support/render-app.tsx";

function ThrowingChild({ error }: { readonly error: Error }): never {
  throw error;
}

describe("navigation and system pages", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("an unknown route shows Not found; a render error shows Something went wrong with the request id and no stack trace", () => {
    renderApp({ initialEntries: ["/does-not-exist"] });
    expect(
      screen.getByRole("heading", { name: /not found|can’t find that page/i }),
    ).toBeInTheDocument();

    const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const boom = new ApiError({
        status: 500,
        code: "UNKNOWN_ERROR",
        requestId: "req_0193f2f9c4e1",
        retryable: true,
        retryAfterSeconds: null,
        details: [],
      });

      render(
        <ErrorBoundary>
          <ThrowingChild error={boom} />
        </ErrorBoundary>,
      );

      expect(screen.getByRole("heading", { name: /something went wrong/i })).toBeInTheDocument();
      expect(screen.getByText("req_0193f2f9c4e1")).toBeInTheDocument();
      expect(screen.queryByText(/ThrowingChild/i)).not.toBeInTheDocument();
    } finally {
      consoleErrorSpy.mockRestore();
    }
  });

  it("sign out calls /auth/logout, clears the session and the query cache, and goes to /login", async () => {
    const server = new FakeApiServer({ delayMs: 10 });
    vi.stubGlobal("fetch", server.fetch);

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
      ],
    });
    server.seedSession(user);

    const app = renderApp({ initialEntries: ["/w/acme-pay/settings/members"] });

    expect(await screen.findByRole("heading", { name: /^settings$/i })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /^members$/i, selected: true })).toBeInTheDocument();
    expect(app.queryClient.getQueryCache().getAll().length).toBeGreaterThan(0);

    await app.user.click(screen.getByRole("button", { name: /arjun menon/i }));
    await app.user.click(await screen.findByRole("menuitem", { name: /sign out/i }));

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: /welcome back/i })).toBeInTheDocument();
    });
    expect(server.requestCount("POST", "/api/v1/auth/logout")).toBe(1);
    expect(app.queryClient.getQueryCache().getAll()).toHaveLength(0);
  });

  it("logout 503 shows 'Sign-out didn't finish' banner, and Retry with 204 signs out", async () => {
    const server = new FakeApiServer({ delayMs: 10 });
    vi.stubGlobal("fetch", server.fetch);

    const user = server.seedUser({
      email: "arjun@acmepay.in",
      display_name: "Arjun Menon",
    });
    server.seedSession(user);

    const app = renderApp({ initialEntries: ["/app"] });
    expect(
      await screen.findByRole("heading", { name: /create your workspace/i }),
    ).toBeInTheDocument();

    server.failNextWith(503, "VF_DEPENDENCY_UNAVAILABLE", "req_logout_503");
    await app.user.click(screen.getByRole("button", { name: /sign out/i }));

    expect(await screen.findByText(/sign-out didn't finish/i)).toBeInTheDocument();
    expect(
      screen.getByText(/something went wrong\. request id: req_logout_503/i),
    ).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /create your workspace/i })).toBeInTheDocument();

    await app.user.click(screen.getByRole("button", { name: /retry/i }));

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: /^welcome back$/i })).toBeInTheDocument();
    });
  });
});
