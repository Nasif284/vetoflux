import { screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeApiServer } from "../fakes/fake-api-server.ts";
import { renderApp } from "../support/render-app.tsx";

describe("P02 Sign up", () => {
  let server: FakeApiServer;

  beforeEach(() => {
    server = new FakeApiServer({ delayMs: 10 });
    vi.stubGlobal("fetch", server.fetch);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("shows the same 'Check your email' view whether or not the email has an account", async () => {
    server.seedUser({
      email: "existing@acmepay.in",
      display_name: "Existing User",
    });

    const newApp = renderApp({ initialEntries: ["/signup"] });
    await newApp.user.type(screen.getByLabelText(/work email/i), "new@acmepay.in");
    await newApp.user.click(screen.getByRole("button", { name: /continue with email/i }));

    expect(await screen.findByRole("heading", { name: /check your email/i })).toBeInTheDocument();
    expect(screen.getByText(/new@acmepay\.in/i)).toBeInTheDocument();
    newApp.unmount();

    const existingApp = renderApp({ initialEntries: ["/signup"] });
    await existingApp.user.type(screen.getByLabelText(/work email/i), "existing@acmepay.in");
    await existingApp.user.click(screen.getByRole("button", { name: /continue with email/i }));

    expect(await screen.findByRole("heading", { name: /check your email/i })).toBeInTheDocument();
    expect(screen.getByText(/existing@acmepay\.in/i)).toBeInTheDocument();
  });

  it("VF_RATE_LIMITED shows the wait time; VF_VALIDATION_FAILED shows the error under the email field", async () => {
    const app = renderApp({ initialEntries: ["/signup"] });

    server.rateLimitNext(120);
    await app.user.type(screen.getByLabelText(/work email/i), "arjun@acmepay.in");
    await app.user.click(screen.getByRole("button", { name: /continue with email/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/try again in 2 minutes/i);

    server.failNextWith(400, "VF_VALIDATION_FAILED", "req_val_1");
    await app.user.click(screen.getByRole("button", { name: /continue with email/i }));
    expect(await screen.findByText(/check the highlighted fields/i)).toBeInTheDocument();

    await app.user.clear(screen.getByLabelText(/work email/i));
    await app.user.type(screen.getByLabelText(/work email/i), "not-an-email");
    await app.user.click(screen.getByRole("button", { name: /continue with email/i }));

    const emailInput = screen.getByLabelText(/work email/i);
    expect(emailInput).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByText(/enter a valid work email/i)).toBeInTheDocument();
  });
});
