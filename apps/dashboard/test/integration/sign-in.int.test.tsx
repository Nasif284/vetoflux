import { screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeApiServer } from "../fakes/fake-api-server.ts";
import { renderApp } from "../support/render-app.tsx";

describe("P01 Sign in", () => {
  let server: FakeApiServer;

  beforeEach(() => {
    server = new FakeApiServer({ delayMs: 10 });
    vi.stubGlobal("fetch", server.fetch);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("ignores an unknown ?error= value and never shows text from the URL", async () => {
    renderApp({ initialEntries: ["/login?error=%3Cb%3Einjected%3C%2Fb%3E"] });

    expect(await screen.findByRole("heading", { name: /^welcome back$/i })).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.queryByText(/injected/i)).not.toBeInTheDocument();
  });

  it("after sign-in goes to return_to only when it is a same-site path", async () => {
    const user = server.seedUser({
      email: "arjun@acmepay.in",
      display_name: "Arjun Menon",
      password: "correct-horse-battery-staple",
    });

    const unsafeTargets = [
      "//evil.example",
      "https://evil.example",
      "/\\evil.example",
      "javascript:alert(1)",
      "/.//evil.example",
      "/..//evil.example",
      "/%2e//evil.example",
      "/a/..//evil.example/x",
    ];

    for (const unsafe of unsafeTargets) {
      const app = renderApp({
        initialEntries: [`/login?return_to=${encodeURIComponent(unsafe)}`],
      });

      await app.user.type(screen.getByLabelText(/work email/i), user.email);
      await app.user.type(screen.getByLabelText(/^password$/i), "correct-horse-battery-staple");
      await app.user.click(screen.getByRole("button", { name: /^sign in$/i }));

      expect(await screen.findByRole("heading", { name: /hi, arjun menon/i })).toBeInTheDocument();
      app.unmount();
      server.clearRefreshCookie();
    }

    const safeApp = renderApp({
      initialEntries: [`/login?return_to=${encodeURIComponent("/does-not-exist?tab=1")}`],
    });
    await safeApp.user.type(screen.getByLabelText(/work email/i), user.email);
    await safeApp.user.type(screen.getByLabelText(/^password$/i), "correct-horse-battery-staple");
    await safeApp.user.click(screen.getByRole("button", { name: /^sign in$/i }));

    expect(
      await screen.findByRole("heading", { name: /not found|can’t find that page/i }),
    ).toBeInTheDocument();
  });

  it("Continue with Google navigates to /auth/google/start with the cleaned return_to", async () => {
    const assignSpy = vi.fn();
    const originalLocation = window.location;
    Object.defineProperty(window, "location", {
      configurable: true,
      value: { assign: assignSpy },
    });

    try {
      const app = renderApp({
        initialEntries: ["/login?return_to=%2F%2Fevil.example"],
      });

      await app.user.click(screen.getByRole("button", { name: /continue with google/i }));

      expect(assignSpy).toHaveBeenCalledWith(
        "http://localhost:3000/api/v1/auth/google/start?return_to=%2Fapp",
      );
    } finally {
      Object.defineProperty(window, "location", {
        configurable: true,
        value: originalLocation,
      });
    }
  });

  it("a wrong password shows one generic message; VF_ACCOUNT_LOCKED shows the wait from Retry-After and VF_OAUTH_EMAIL_UNVERIFIED from ?error= shows its message", async () => {
    const user = server.seedUser({
      email: "arjun@acmepay.in",
      display_name: "Arjun Menon",
      password: "correct-horse-battery-staple",
    });

    const oauthCases = [
      {
        code: "VF_OAUTH_EMAIL_UNVERIFIED",
        message: /your google email isn't verified yet/i,
      },
      {
        code: "VF_OAUTH_STATE_INVALID",
        message: /the sign-in took too long or started in another tab/i,
      },
      {
        code: "VF_DEPENDENCY_UNAVAILABLE",
        message: /google isn't answering right now/i,
      },
      {
        code: "VF_UNAUTHENTICATED",
        message: /google didn't confirm the sign-in/i,
      },
    ] as const;

    for (const oauthCase of oauthCases) {
      const oauthApp = renderApp({
        initialEntries: [`/login?error=${oauthCase.code}`],
      });
      const alert = await screen.findByRole("alert");
      expect(alert).toHaveTextContent(/google sign-in didn't work/i);
      expect(alert).toHaveTextContent(oauthCase.message);
      oauthApp.unmount();
    }

    const app = renderApp({
      initialEntries: ["/login?error=VF_OAUTH_EMAIL_UNVERIFIED"],
    });

    expect(await screen.findByRole("alert")).toHaveTextContent(
      /google sign-in didn't work/i,
    );

    await app.user.type(screen.getByLabelText(/work email/i), user.email);
    await app.user.type(screen.getByLabelText(/^password$/i), "wrong-password-123");
    await app.user.click(screen.getByRole("button", { name: /^sign in$/i }));

    expect(await screen.findByText(/email or password is wrong/i)).toBeInTheDocument();
    expect(screen.getByText(/check both and try again\./i)).toBeInTheDocument();

    server.lockAccount(user.email, 180);
    await app.user.click(screen.getByRole("button", { name: /^sign in$/i }));

    expect(await screen.findByText(/too many attempts/i)).toBeInTheDocument();
    expect(screen.getByText(/sign-in is paused\. try again in 3 minutes\./i)).toBeInTheDocument();
  });

  it("after sign-in getMutationCache() holds no password", async () => {
    const user = server.seedUser({
      email: "arjun@acmepay.in",
      display_name: "Arjun Menon",
      password: "correct-horse-battery-staple",
    });

    const app = renderApp({ initialEntries: ["/login"] });
    await app.user.type(screen.getByLabelText(/work email/i), user.email);
    await app.user.type(screen.getByLabelText(/^password$/i), "correct-horse-battery-staple");
    await app.user.click(screen.getByRole("button", { name: /^sign in$/i }));

    expect(await screen.findByRole("heading", { name: /hi, arjun menon/i })).toBeInTheDocument();

    const serializedCache = JSON.stringify(
      app.queryClient.getMutationCache().getAll().map((m) => m.state),
    );
    expect(serializedCache).not.toContain("correct-horse-battery-staple");
  });
});
