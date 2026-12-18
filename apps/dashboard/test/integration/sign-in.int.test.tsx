import { screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { components } from "../../src/shared/api-client/schema.gen.ts";
import { FakeApiServer } from "../fakes/fake-api-server.ts";
import { renderApp } from "../support/render-app.tsx";

type ErrorResponse = components["schemas"]["ErrorResponse"];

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

  it.each([
    "//evil.example",
    "https://evil.example",
    "/\\evil.example",
    "javascript:alert(1)",
    "/.//evil.example",
    "/..//evil.example",
    "/%2e//evil.example",
    "/a/..//evil.example/x",
  ])("after sign-in rejects unsafe return_to %s and lands on /app", async (unsafeTarget) => {
    const user = server.seedUser({
      email: "arjun@acmepay.in",
      display_name: "Arjun Menon",
      password: "correct-horse-battery-staple",
    });

    const app = renderApp({
      initialEntries: [`/login?return_to=${encodeURIComponent(unsafeTarget)}`],
    });

    await app.user.type(screen.getByLabelText(/work email/i), user.email);
    await app.user.type(screen.getByLabelText(/^password$/i), "correct-horse-battery-staple");
    await app.user.click(screen.getByRole("button", { name: /^sign in$/i }));

    expect(
      await screen.findByRole("heading", { name: /create your workspace/i }),
    ).toBeInTheDocument();
  });

  it.each(["/does-not-exist?tab=1"])(
    "after sign-in goes to safe same-site return_to %s",
    async (safeTarget) => {
      const user = server.seedUser({
        email: "arjun@acmepay.in",
        display_name: "Arjun Menon",
        password: "correct-horse-battery-staple",
      });

      const app = renderApp({
        initialEntries: [`/login?return_to=${encodeURIComponent(safeTarget)}`],
      });

      await app.user.type(screen.getByLabelText(/work email/i), user.email);
      await app.user.type(screen.getByLabelText(/^password$/i), "correct-horse-battery-staple");
      await app.user.click(screen.getByRole("button", { name: /^sign in$/i }));

      expect(
        await screen.findByRole("heading", { name: /not found|can’t find that page/i }),
      ).toBeInTheDocument();
    },
  );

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
        "http://localhost:3000/api/v1/auth/google/start?returnTo=%2Fapp",
      );
    } finally {
      Object.defineProperty(window, "location", {
        configurable: true,
        value: originalLocation,
      });
    }
  });

  it("a wrong password shows one generic message", async () => {
    const user = server.seedUser({
      email: "arjun@acmepay.in",
      display_name: "Arjun Menon",
      password: "correct-horse-battery-staple",
    });

    const app = renderApp({ initialEntries: ["/login"] });
    await app.user.type(screen.getByLabelText(/work email/i), user.email);
    await app.user.type(screen.getByLabelText(/^password$/i), "wrong-password-123");
    await app.user.click(screen.getByRole("button", { name: /^sign in$/i }));

    expect(await screen.findByText(/email or password is wrong/i)).toBeInTheDocument();
    expect(screen.getByText(/check both and try again\./i)).toBeInTheDocument();
  });

  it("VF_ACCOUNT_LOCKED shows the wait from Retry-After", async () => {
    const user = server.seedUser({
      email: "arjun@acmepay.in",
      display_name: "Arjun Menon",
      password: "correct-horse-battery-staple",
    });
    server.lockAccount(user.email, 180);

    const app = renderApp({ initialEntries: ["/login"] });
    await app.user.type(screen.getByLabelText(/work email/i), user.email);
    await app.user.type(screen.getByLabelText(/^password$/i), "wrong-password-123");
    await app.user.click(screen.getByRole("button", { name: /^sign in$/i }));

    expect(await screen.findByText(/too many attempts/i)).toBeInTheDocument();
    expect(screen.getByText(/sign-in is paused\. try again in 3 minutes\./i)).toBeInTheDocument();
  });

  it.each([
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
  ] as const)("Google ?error=$code shows its message", async ({ code, message }) => {
    renderApp({ initialEntries: [`/login?error=${code}`] });

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(/google sign-in didn't work/i);
    expect(alert).toHaveTextContent(message);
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

    expect(
      await screen.findByRole("heading", { name: /create your workspace/i }),
    ).toBeInTheDocument();

    const serializedCache = JSON.stringify(
      app.queryClient.getMutationCache().getAll().map((m) => m.state),
    );
    expect(serializedCache).not.toContain("correct-horse-battery-staple");
  });

  it("after a failed sign-in the form stays and the mutation cache holds no password", async () => {
    const baseFetch = server.fetch;
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const url =
        typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.endsWith("/api/v1/auth/login")) {
        return new Response(
          JSON.stringify({
            statusCode: 500,
            message: "Internal error",
            error: {
              code: "VF_INTERNAL",
              ruleId: null,
              requestId: "req_login_500_33",
              retryable: true,
              details: [],
            },
          } satisfies ErrorResponse),
          {
            status: 500,
            headers: {
              "content-type": "application/json",
              "x-request-id": "req_login_500_33",
            },
          },
        );
      }
      return baseFetch(input, init);
    });

    const app = renderApp({ initialEntries: ["/login"] });
    await app.user.type(screen.getByLabelText(/work email/i), "arjun@acmepay.in");
    await app.user.type(screen.getByLabelText(/^password$/i), "correct-horse-battery-staple");
    await app.user.click(screen.getByRole("button", { name: /^sign in$/i }));

    expect(await screen.findByText(/something went wrong\. try again\./i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^sign in$/i })).toBeInTheDocument();

    const serializedCache = JSON.stringify(
      app.queryClient.getMutationCache().getAll().map((m) => m.state),
    );
    expect(serializedCache).not.toContain("correct-horse-battery-staple");
  });
});
