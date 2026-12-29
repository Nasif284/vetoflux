import { screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NetworkError } from "../../src/shared/api-client/api-error.ts";
import { FakeApiServer } from "../fakes/fake-api-server.ts";
import { renderApp } from "../support/render-app.tsx";

const PASSWORD = "request-error-marker-password-41";

// Walks every own property, because `cause` is non-enumerable and JSON.stringify would skip it.
function carriesText(value: unknown, text: string, seen = new Set<object>()): boolean {
  if (typeof value === "string") {
    return value.includes(text);
  }
  if ((typeof value !== "object" && typeof value !== "function") || value === null) {
    return false;
  }
  if (seen.has(value)) {
    return false;
  }
  seen.add(value);
  return Object.getOwnPropertyNames(value).some((name) =>
    carriesText(readProperty(value, name), text, seen),
  );
}

function readProperty(target: object, name: string): unknown {
  try {
    return Reflect.get(target, name);
  } catch {
    // Some platform getters throw when read; they hold nothing that can be read back.
    return undefined;
  }
}

describe("errors for requests that got no response", () => {
  let server: FakeApiServer;

  beforeEach(() => {
    server = new FakeApiServer({ delayMs: 10 });
    vi.stubGlobal("fetch", server.fetch);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("a sign-in with no response throws a NetworkError that carries no request data, so the password is nowhere in the error", async () => {
    server.setUnreachable(true);
    const app = renderApp({ initialEntries: ["/login"] });
    // The mutation is reset after settling, so its error is recorded while it exists.
    const seenErrors: unknown[] = [];
    const unsubscribe = app.queryClient.getMutationCache().subscribe((event) => {
      const error: unknown = event.mutation?.state.error;
      if (error !== undefined && error !== null) {
        seenErrors.push(error);
      }
    });

    await app.user.type(screen.getByLabelText(/work email/i), "arjun@acmepay.in");
    await app.user.type(screen.getByLabelText(/^password$/i), PASSWORD);
    await app.user.click(screen.getByRole("button", { name: /^sign in$/i }));
    expect(await screen.findByText(/can't reach vetoflux/i)).toBeInTheDocument();
    unsubscribe();

    const networkError = seenErrors.find((error) => error instanceof NetworkError);
    expect(networkError).toBeInstanceOf(NetworkError);
    // Soft, so that one run reports both the kept cause and the password reachable through it.
    expect.soft(networkError?.cause, "NetworkError.cause").toBeUndefined();
    expect
      .soft(carriesText(networkError, PASSWORD), "password reachable from the error")
      .toBe(false);
  });
});
