import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../../src/app/app.tsx";
import { createTestQueryClient } from "../support/render-app.tsx";

let shouldCrash = false;

function CrashingPage() {
  if (shouldCrash) {
    throw Object.assign(new Error("boom"), { requestId: "req_crash_42" });
  }
  return <div>Recovered page</div>;
}

describe("App data router error boundary", () => {
  afterEach(() => {
    shouldCrash = false;
    vi.restoreAllMocks();
  });

  it("shows our error page when a page crashes", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const user = userEvent.setup();

    shouldCrash = true;
    render(
      <App
        initialEntries={["/"]}
        apiBaseUrl="http://localhost:3000"
        queryClient={createTestQueryClient()}
      >
        <CrashingPage />
      </App>,
    );

    expect(
      await screen.findByRole("heading", { name: /something went wrong/i }),
    ).toBeInTheDocument();
    expect(screen.getByText(/500 · Error/)).toBeInTheDocument();
    expect(screen.getByText(/req_crash_42/)).toBeInTheDocument();
    expect(screen.queryByText(/unexpected application error/i)).not.toBeInTheDocument();

    shouldCrash = false;
    await user.click(screen.getByRole("button", { name: /try again/i }));
    expect(await screen.findByText("Recovered page")).toBeInTheDocument();
  });
});
