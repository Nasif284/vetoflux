import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ErrorBoundary } from "../../src/app/error-boundary.tsx";
import { renderApp } from "../support/render-app.tsx";

function ThrowingChild({ error }: { readonly error: Error }): never {
  throw error;
}

describe("navigation and system pages", () => {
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
});
