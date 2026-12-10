import { render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ErrorBoundary } from "../../src/app/error-boundary.tsx";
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
      const boom = Object.assign(new Error("boom secret internal detail"), {
        requestId: "req_0193f2f9c4e1",
        stack: "Error: boom secret internal detail\n    at ThrowingChild (secret-file.tsx:10:5)",
      });

      render(
        <ErrorBoundary>
          <ThrowingChild error={boom} />
        </ErrorBoundary>,
      );

      expect(screen.getByRole("heading", { name: /something went wrong/i })).toBeInTheDocument();
      expect(screen.getByText("req_0193f2f9c4e1")).toBeInTheDocument();
      expect(screen.queryByText(/secret-file\.tsx/i)).not.toBeInTheDocument();
      expect(screen.queryByText(/boom secret internal detail/i)).not.toBeInTheDocument();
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
      workspaces: [{ id: "ws_1", slug: "acme-pay", name: "Acme Pay", role: "owner" }],
    });
    server.seedSession(user);

    const app = renderApp({ initialEntries: ["/app"] });

    expect(await screen.findByRole("heading", { name: /hi, arjun menon/i })).toBeInTheDocument();
    expect(app.queryClient.getQueryCache().getAll().length).toBeGreaterThan(0);

    await app.user.click(screen.getByRole("button", { name: /sign out/i }));

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: /welcome back/i })).toBeInTheDocument();
    });
    expect(server.requestCount("POST", "/api/v1/auth/logout")).toBe(1);
    expect(app.queryClient.getQueryCache().getAll()).toHaveLength(0);
  });
});
