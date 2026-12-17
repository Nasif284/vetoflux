import { screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeApiServer } from "../fakes/fake-api-server.ts";
import { renderApp } from "../support/render-app.tsx";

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
          }),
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
});
