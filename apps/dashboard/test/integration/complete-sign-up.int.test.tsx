import { screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeApiServer } from "../fakes/fake-api-server.ts";
import { renderApp } from "../support/render-app.tsx";

describe("P33 Create your account", () => {
  let server: FakeApiServer;

  beforeEach(() => {
    server = new FakeApiServer({ delayMs: 10 });
    vi.stubGlobal("fetch", server.fetch);
  });

  afterEach(() => {
    window.history.replaceState(null, "", "/");
    vi.unstubAllGlobals();
  });

  it("removes #token from the address bar on first render and sends no request when the page opens", async () => {
    window.history.replaceState(null, "", "/signup/complete#token=su_secret_123");

    renderApp({ initialEntries: ["/signup/complete#token=su_secret_123"] });

    expect(await screen.findByRole("heading", { name: /create your account/i })).toBeInTheDocument();
    expect(window.location.hash).toBe("");
    expect(server.requests).toHaveLength(0);
  });

  it("a password shorter than 12 characters is refused before anything is sent", async () => {
    const app = renderApp({ initialEntries: ["/signup/complete#token=su_secret_123"] });

    await app.user.type(screen.getByLabelText(/your name/i), "Arjun Menon");
    await app.user.type(screen.getByLabelText(/^password$/i), "short-pass");
    await app.user.type(screen.getByLabelText(/confirm password/i), "short-pass");
    await app.user.click(screen.getByRole("button", { name: /create account/i }));

    expect(await screen.findByText(/use at least 12 characters\./i)).toBeInTheDocument();
    expect(server.requests).toHaveLength(0);
  });

  it("an expired or used link shows 'Request a new link'; a URL with no token shows the same view", async () => {
    const noTokenApp = renderApp({ initialEntries: ["/signup/complete"] });
    expect(
      await screen.findByRole("heading", { name: /this link has expired or was already used/i }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /request a new link/i })).toHaveAttribute(
      "href",
      "/signup",
    );
    noTokenApp.unmount();

    const expiredApp = renderApp({ initialEntries: ["/signup/complete#token=unknown_token"] });
    await expiredApp.user.type(screen.getByLabelText(/your name/i), "Arjun Menon");
    await expiredApp.user.type(screen.getByLabelText(/^password$/i), "correct-horse-battery-staple");
    await expiredApp.user.type(
      screen.getByLabelText(/confirm password/i),
      "correct-horse-battery-staple",
    );
    await expiredApp.user.click(screen.getByRole("button", { name: /create account/i }));

    expect(
      await screen.findByRole("heading", { name: /this link has expired or was already used/i }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /request a new link/i })).toHaveAttribute(
      "href",
      "/signup",
    );
  });

  it("VF_CONFLICT shows 'You already have an account' with Sign in", async () => {
    server.seedUser({
      email: "arjun@acmepay.in",
      display_name: "Arjun Menon",
    });

    const signUpApp = renderApp({ initialEntries: ["/signup"] });
    await signUpApp.user.type(screen.getByLabelText(/work email/i), "arjun@acmepay.in");
    await signUpApp.user.click(screen.getByRole("button", { name: /continue with email/i }));
    expect(await screen.findByRole("heading", { name: /check your email/i })).toBeInTheDocument();
    signUpApp.unmount();

    const link = server.inbox[0]?.link;
    if (link === undefined) {
      throw new Error("Expected sign-up link in fake inbox");
    }

    const completeApp = renderApp({ initialEntries: [link] });
    await completeApp.user.type(screen.getByLabelText(/your name/i), "Arjun Menon");
    await completeApp.user.type(
      screen.getByLabelText(/^password$/i),
      "correct-horse-battery-staple",
    );
    await completeApp.user.type(
      screen.getByLabelText(/confirm password/i),
      "correct-horse-battery-staple",
    );
    await completeApp.user.click(screen.getByRole("button", { name: /create account/i }));

    expect(
      await screen.findByRole("heading", { name: /you already have an account/i }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /sign in/i })).toHaveAttribute("href", "/login");
  });

  it("full sign-up: /signup -> email -> link from the fake inbox -> create account -> home page", async () => {
    const signUpApp = renderApp({ initialEntries: ["/signup"] });
    await signUpApp.user.type(screen.getByLabelText(/work email/i), "arjun@acmepay.in");
    await signUpApp.user.click(screen.getByRole("button", { name: /continue with email/i }));
    expect(await screen.findByRole("heading", { name: /check your email/i })).toBeInTheDocument();
    signUpApp.unmount();

    const link = server.inbox[0]?.link;
    if (link === undefined) {
      throw new Error("Expected sign-up link in fake inbox");
    }

    const completeApp = renderApp({ initialEntries: [link] });
    await completeApp.user.type(screen.getByLabelText(/your name/i), "Arjun Menon");
    await completeApp.user.type(
      screen.getByLabelText(/^password$/i),
      "correct-horse-battery-staple",
    );
    await completeApp.user.type(
      screen.getByLabelText(/confirm password/i),
      "correct-horse-battery-staple",
    );
    await completeApp.user.click(screen.getByRole("button", { name: /create account/i }));

    expect(await screen.findByRole("heading", { name: /hi, arjun menon/i })).toBeInTheDocument();
    expect(await screen.findByText(/you have no workspaces yet/i)).toBeInTheDocument();
  });

  it("after create account the mutation cache holds no password", async () => {
    const signUpApp = renderApp({ initialEntries: ["/signup"] });
    await signUpApp.user.type(screen.getByLabelText(/work email/i), "arjun@acmepay.in");
    await signUpApp.user.click(screen.getByRole("button", { name: /continue with email/i }));
    expect(await screen.findByRole("heading", { name: /check your email/i })).toBeInTheDocument();
    signUpApp.unmount();

    const link = server.inbox[0]?.link;
    if (link === undefined) {
      throw new Error("Expected sign-up link in fake inbox");
    }

    const completeApp = renderApp({ initialEntries: [link] });
    await completeApp.user.type(screen.getByLabelText(/your name/i), "Arjun Menon");
    await completeApp.user.type(
      screen.getByLabelText(/^password$/i),
      "correct-horse-battery-staple",
    );
    await completeApp.user.type(
      screen.getByLabelText(/confirm password/i),
      "correct-horse-battery-staple",
    );
    await completeApp.user.click(screen.getByRole("button", { name: /create account/i }));

    expect(await screen.findByRole("heading", { name: /hi, arjun menon/i })).toBeInTheDocument();

    const serializedCache = JSON.stringify(
      completeApp.queryClient.getMutationCache().getAll().map((m) => m.state),
    );
    expect(serializedCache).not.toContain("correct-horse-battery-staple");
  });
});
