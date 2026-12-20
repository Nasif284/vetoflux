import { screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeApiServer } from "../fakes/fake-api-server.ts";
import { renderApp } from "../support/render-app.tsx";

describe("P00 Landing page", () => {
  let server: FakeApiServer;

  beforeEach(() => {
    server = new FakeApiServer({ delayMs: 10 });
    vi.stubGlobal("fetch", server.fetch);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("shows the landing page at / without any API request; CTAs navigate to /signup and /login; signed-in Sign in lands on /app", async () => {
    server.setUnreachable(true);

    const app = renderApp({ initialEntries: ["/"] });

    expect(
      await screen.findByRole("heading", { name: /every agent call/i }),
    ).toBeInTheDocument();
    expect(server.requests).toHaveLength(0);

    await app.user.click(screen.getByRole("link", { name: /get started/i }));
    expect(await screen.findByRole("button", { name: /continue with email/i })).toBeInTheDocument();
    app.unmount();

    const startFreeApp = renderApp({ initialEntries: ["/"] });
    const startFreeLinks = screen.getAllByRole("link", { name: /start free/i });
    expect(startFreeLinks.length).toBeGreaterThanOrEqual(2);
    const firstStartFree = startFreeLinks[0];
    if (firstStartFree === undefined) {
      throw new Error("Expected at least one Start free link");
    }
    await startFreeApp.user.click(firstStartFree);
    expect(await screen.findByRole("button", { name: /continue with email/i })).toBeInTheDocument();
    startFreeApp.unmount();

    const guestSignInApp = renderApp({ initialEntries: ["/"] });
    await guestSignInApp.user.click(screen.getByRole("link", { name: /sign in/i }));
    expect(await screen.findByRole("heading", { name: /^welcome back$/i })).toBeInTheDocument();
    guestSignInApp.unmount();

    server.setUnreachable(false);
    const user = server.seedUser({
      email: "arjun@acmepay.in",
      display_name: "Arjun Menon",
    });
    server.seedSession(user);

    const requestsBefore = server.requests.length;
    const signedInApp = renderApp({ initialEntries: ["/"] });
    expect(
      await screen.findByRole("heading", { name: /every agent call/i }),
    ).toBeInTheDocument();
    expect(server.requests).toHaveLength(requestsBefore);

    await signedInApp.user.click(screen.getByRole("link", { name: /sign in/i }));
    expect(
      await screen.findByRole("heading", { name: /create your workspace/i }),
    ).toBeInTheDocument();
  });

  it("the default place after sign-in, sign-up and a cleaned-away return_to is /app, not /", async () => {
    const existingUser = server.seedUser({
      email: "arjun@acmepay.in",
      display_name: "Arjun Menon",
      password: "correct-horse-battery-staple",
    });

    const signInApp = renderApp({ initialEntries: ["/login"] });
    await signInApp.user.type(screen.getByLabelText(/work email/i), existingUser.email);
    await signInApp.user.type(screen.getByLabelText(/^password$/i), "correct-horse-battery-staple");
    await signInApp.user.click(screen.getByRole("button", { name: /^sign in$/i }));

    expect(
      await screen.findByRole("heading", { name: /create your workspace/i }),
    ).toBeInTheDocument();
    signInApp.unmount();

    const unsafeReturnApp = renderApp({ initialEntries: ["/login?return_to=%2F%2Fevil.example"] });
    expect(
      await screen.findByRole("heading", { name: /create your workspace/i }),
    ).toBeInTheDocument();
    unsafeReturnApp.unmount();

    const newServer = new FakeApiServer({ delayMs: 10 });
    vi.stubGlobal("fetch", newServer.fetch);

    const signUpApp = renderApp({ initialEntries: ["/signup"] });
    await signUpApp.user.type(screen.getByLabelText(/work email/i), "priya@acmepay.in");
    await signUpApp.user.click(screen.getByRole("button", { name: /continue with email/i }));
    expect(await screen.findByRole("heading", { name: /check your email/i })).toBeInTheDocument();
    signUpApp.unmount();

    const message = newServer.inbox[0];
    if (message === undefined) {
      throw new Error("Expected fake inbox email");
    }

    const completeApp = renderApp({ initialEntries: [message.link] });
    await completeApp.user.type(screen.getByLabelText(/your name/i), "Priya Nair");
    await completeApp.user.type(screen.getByLabelText(/^password$/i), "another-strong-passphrase");
    await completeApp.user.type(
      screen.getByLabelText(/confirm password/i),
      "another-strong-passphrase",
    );
    await completeApp.user.click(screen.getByRole("button", { name: /create account/i }));

    expect(
      await screen.findByRole("heading", { name: /create your workspace/i }),
    ).toBeInTheDocument();
  });
});
