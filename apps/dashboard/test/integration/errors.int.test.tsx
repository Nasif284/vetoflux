import { screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { components } from "../../src/shared/api-client/schema.gen.ts";
import { FakeApiServer } from "../fakes/fake-api-server.ts";
import { renderApp } from "../support/render-app.tsx";

type ErrorResponse = components["schemas"]["ErrorResponse"];

describe("S4 envelope and error handling", () => {
  let server: FakeApiServer;

  beforeEach(() => {
    server = new FakeApiServer({ delayMs: 10 });
    vi.stubGlobal("fetch", server.fetch);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("never shows the server's message: a 401 VF_INVALID_CREDENTIALS whose message is a marker string shows 'Email or password is wrong', and the marker is nowhere in the document", async () => {
    const marker = "LEAKED_SERVER_MESSAGE_MARKER_27";
    const baseFetch = server.fetch;
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const url =
        typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.endsWith("/api/v1/auth/login")) {
        return new Response(
          JSON.stringify({
            statusCode: 401,
            message: marker,
            error: {
              code: "VF_INVALID_CREDENTIALS",
              ruleId: null,
              requestId: "req_marker_27",
              retryable: false,
              details: [],
            },
          } satisfies ErrorResponse),
          {
            status: 401,
            headers: {
              "content-type": "application/json",
              "x-request-id": "req_marker_27",
            },
          },
        );
      }
      return baseFetch(input, init);
    });

    const app = renderApp({ initialEntries: ["/login"] });
    await app.user.type(screen.getByLabelText(/work email/i), "arjun@acmepay.in");
    await app.user.type(screen.getByLabelText(/^password$/i), "wrong-password-123");
    await app.user.click(screen.getByRole("button", { name: /^sign in$/i }));

    expect(await screen.findByText(/email or password is wrong/i)).toBeInTheDocument();
    expect(screen.queryByText(new RegExp(marker))).not.toBeInTheDocument();
    expect(document.body.textContent).not.toContain(marker);
  });

  it("an unreachable API on sign-in shows 'Can't reach Vetoflux'; a 200 sign-in answer with no data shows 'Something went wrong. Try again.' and not 'Can't reach Vetoflux'", async () => {
    server.setUnreachable(true);

    const unreachableApp = renderApp({ initialEntries: ["/login"] });
    await unreachableApp.user.type(screen.getByLabelText(/work email/i), "arjun@acmepay.in");
    await unreachableApp.user.type(screen.getByLabelText(/^password$/i), "correct-horse-battery-staple");
    await unreachableApp.user.click(screen.getByRole("button", { name: /^sign in$/i }));

    expect(await screen.findByText(/can't reach vetoflux/i)).toBeInTheDocument();
    unreachableApp.unmount();

    server.setUnreachable(false);
    const baseFetch = server.fetch;
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const url =
        typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.endsWith("/api/v1/auth/login")) {
        // Deliberately malformed on purpose: 200 login response missing `data`.
        return new Response(JSON.stringify({ statusCode: 200, message: "OK" }), {
          status: 200,
          headers: {
            "content-type": "application/json",
            "x-request-id": "req_empty_200",
          },
        });
      }
      return baseFetch(input, init);
    });

    const badBodyApp = renderApp({ initialEntries: ["/login"] });
    await badBodyApp.user.type(screen.getByLabelText(/work email/i), "arjun@acmepay.in");
    await badBodyApp.user.type(screen.getByLabelText(/^password$/i), "correct-horse-battery-staple");
    await badBodyApp.user.click(screen.getByRole("button", { name: /^sign in$/i }));

    expect(await screen.findByText(/something went wrong\. try again\./i)).toBeInTheDocument();
    expect(screen.queryByText(/can't reach vetoflux/i)).not.toBeInTheDocument();
  });

  it("a 500 on sign-up shows 'Something went wrong. Try again.' with the request id from error.requestId; a 502 with an HTML body shows the request id from the x-request-id header", async () => {
    const baseFetch = server.fetch;
    let call = 0;
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const url =
        typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.endsWith("/api/v1/auth/signup/start")) {
        call += 1;
        if (call === 1) {
          return new Response(
            JSON.stringify({
              statusCode: 500,
              message: "Internal failure",
              error: {
                code: "VF_INTERNAL",
                ruleId: null,
                requestId: "req_err_body_500",
                retryable: true,
                details: [],
              },
            } satisfies ErrorResponse),
            {
              status: 500,
              headers: {
                "content-type": "application/json",
                "x-request-id": "req_header_ignored_500",
              },
            },
          );
        }
        // Deliberately malformed on purpose: HTML proxy 502 body without JSON ErrorResponse.
        return new Response("<html><body>Bad Gateway</body></html>", {
          status: 502,
          headers: {
            "content-type": "text/html",
            "x-request-id": "req_proxy_502",
          },
        });
      }
      return baseFetch(input, init);
    });

    const app = renderApp({ initialEntries: ["/signup"] });
    await app.user.type(screen.getByLabelText(/work email/i), "arjun@acmepay.in");
    await app.user.click(screen.getByRole("button", { name: /continue with email/i }));

    expect(await screen.findByText(/something went wrong\. try again\./i)).toBeInTheDocument();
    expect(screen.getByText(/req_err_body_500/)).toBeInTheDocument();

    await app.user.click(screen.getByRole("button", { name: /continue with email/i }));
    expect(await screen.findByText(/something went wrong\. try again\./i)).toBeInTheDocument();
    expect(screen.getByText(/req_proxy_502/)).toBeInTheDocument();
  });

  it("VF_VALIDATION_FAILED on displayName (camelCase) shows 'Enter your name.' under the name field and moves focus to it; a detail for an unknown field also shows the form banner", async () => {
    const baseFetch = server.fetch;
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const url =
        typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.endsWith("/api/v1/auth/signup/complete")) {
        return new Response(
          JSON.stringify({
            statusCode: 400,
            message: "Validation failed",
            error: {
              code: "VF_VALIDATION_FAILED",
              ruleId: null,
              requestId: "req_val_complete_30",
              retryable: false,
              details: [
                { field: "displayName", rule: "display_name" },
                { field: "inviteCode", rule: "isString" },
              ],
            },
          } satisfies ErrorResponse),
          {
            status: 400,
            headers: {
              "content-type": "application/json",
              "x-request-id": "req_val_complete_30",
            },
          },
        );
      }
      return baseFetch(input, init);
    });

    const app = renderApp({ initialEntries: ["/signup/complete#token=su_valid_30"] });
    const nameInput = screen.getByLabelText(/your name/i);
    await app.user.type(nameInput, "Arjun Menon");
    await app.user.type(screen.getByLabelText(/^password$/i), "correct-horse-battery-staple");
    await app.user.type(
      screen.getByLabelText(/confirm password/i),
      "correct-horse-battery-staple",
    );
    await app.user.click(screen.getByRole("button", { name: /create account/i }));

    expect(await screen.findByText(/enter your name\./i)).toBeInTheDocument();
    expect(nameInput).toHaveAttribute("aria-invalid", "true");
    expect(await screen.findByText(/something went wrong\. try again\./i)).toBeInTheDocument();
    expect(screen.getByText(/req_val_complete_30/)).toBeInTheDocument();
    expect(nameInput).toHaveFocus();
  });

  it("/app: GET /me failing with 500 shows 'Could not load workspaces' with the request id; failing with no response shows the connection message; Retry loads the workspaces", async () => {
    server.seedUser({
      email: "arjun@acmepay.in",
      display_name: "Arjun Menon",
      password: "correct-horse-battery-staple",
    });
    const baseFetch = server.fetch;
    let meCall = 0;
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const url =
        typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.endsWith("/api/v1/me")) {
        meCall += 1;
        if (meCall === 1) {
          return new Response(
            JSON.stringify({
              statusCode: 500,
              message: "Internal error",
              error: {
                code: "VF_INTERNAL",
                ruleId: null,
                requestId: "req_me_500_31",
                retryable: true,
                details: [],
              },
            } satisfies ErrorResponse),
            {
              status: 500,
              headers: {
                "content-type": "application/json",
                "x-request-id": "req_me_500_31",
              },
            },
          );
        }
        if (meCall === 2) {
          throw new TypeError("Failed to fetch");
        }
      }
      return baseFetch(input, init);
    });

    const app = renderApp({ initialEntries: ["/login"] });
    await app.user.type(screen.getByLabelText(/work email/i), "arjun@acmepay.in");
    await app.user.type(screen.getByLabelText(/^password$/i), "correct-horse-battery-staple");
    await app.user.click(screen.getByRole("button", { name: /^sign in$/i }));

    expect(await screen.findByText(/could not load workspaces/i)).toBeInTheDocument();
    expect(screen.getByText(/Something went wrong\. Request ID: req_me_500_31/)).toBeInTheDocument();

    await app.user.click(screen.getByRole("button", { name: /retry/i }));
    expect(await screen.findByText(/could not load workspaces/i)).toBeInTheDocument();
    expect(screen.getByText(/Check your connection, then try again\./i)).toBeInTheDocument();

    await app.user.click(screen.getByRole("button", { name: /retry/i }));
    expect(
      await screen.findByRole("heading", { name: /create your workspace/i }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/could not load workspaces/i)).not.toBeInTheDocument();
  });

  it("a sign-out that fails with 500 shows 'Sign-out didn't finish' with the request id and keeps the user signed in", async () => {
    server.seedUser({
      email: "arjun@acmepay.in",
      display_name: "Arjun Menon",
      password: "correct-horse-battery-staple",
    });
    const baseFetch = server.fetch;
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const url =
        typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.endsWith("/api/v1/auth/logout")) {
        return new Response(
          JSON.stringify({
            statusCode: 500,
            message: "Internal error",
            error: {
              code: "VF_INTERNAL",
              ruleId: null,
              requestId: "req_logout_500_32",
              retryable: true,
              details: [],
            },
          } satisfies ErrorResponse),
          {
            status: 500,
            headers: {
              "content-type": "application/json",
              "x-request-id": "req_logout_500_32",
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

    const signOutButton = await screen.findByRole("button", { name: /sign out/i });
    await app.user.click(signOutButton);

    expect(await screen.findByText(/sign-out didn't finish/i)).toBeInTheDocument();
    expect(
      screen.getByText(/Something went wrong\. Request ID: req_logout_500_32/),
    ).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /create your workspace/i })).toBeInTheDocument();
  });
});
