import { DomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { FakeGoogleIdentity } from "../../../../../test/fakes/identity/services/fake-google-identity.ts";
import { FakeOAuthStateSealer } from "../../../../../test/fakes/identity/services/fake-oauth-state-sealer.ts";
import { FakeOpaqueTokenFactory } from "../../../../../test/fakes/shared/services/fake-opaque-token-factory.ts";
import { FakePkceGenerator } from "../../../../../test/fakes/identity/services/fake-pkce-generator.ts";
import { FixedClock } from "../../../../../test/fakes/shared/services/fixed-clock.ts";
import { StartGoogleSignInUseCase } from "./start-google-sign-in.use-case.ts";
import { OAUTH_STATE_LIFETIME_MINUTES } from "../ports/use-cases/start-google-sign-in.use-case.port.ts";

const T0 = new Date("2026-12-08T10:00:00Z");
const MS_PER_MINUTE = 60_000;

function setup() {
  const google = new FakeGoogleIdentity();
  const pkce = new FakePkceGenerator();
  const sealer = new FakeOAuthStateSealer();
  const tokens = new FakeOpaqueTokenFactory();
  const clock = new FixedClock(T0);
  const startGoogleSignIn = new StartGoogleSignInUseCase({ google, pkce, sealer, tokens, clock });
  return { startGoogleSignIn, google, pkce, sealer, tokens };
}

describe("StartGoogleSignIn", () => {
  it.each(["https://evil.com/x", "//evil.com", "/\\evil.com", "evil", ""])(
    "rejects a return_to that is not a same-site path: %j",
    async (returnTo) => {
      const { startGoogleSignIn, google, pkce, sealer, tokens } = setup();

      const error = await startGoogleSignIn.execute({ returnTo }).catch((e: unknown) => e);

      expect(error).toBeInstanceOf(DomainError);
      expect(error).toMatchObject({
        code: "VF_VALIDATION_FAILED",
        details: [{ field: "return_to", rule: "return_path" }],
      });
      expect(sealer.sealedStates).toEqual([]);
      expect(google.authorizationRequests).toEqual([]);
      expect(pkce.issued).toEqual([]);
      expect(tokens.issued).toEqual([]);
    },
  );

  it("seals state, nonce, verifier and return_to with a 10-minute expiry", async () => {
    const { startGoogleSignIn, sealer } = setup();
    const expiresAt = new Date(T0.getTime() + OAUTH_STATE_LIFETIME_MINUTES * MS_PER_MINUTE);

    const result = await startGoogleSignIn.execute({ returnTo: "/w/abc?tab=agents" });

    expect(OAUTH_STATE_LIFETIME_MINUTES).toBe(10);
    expect(sealer.sealedStates).toEqual([
      {
        state: "opaque-token-1",
        nonce: "opaque-token-2",
        codeVerifier: "pkce-verifier-1",
        returnTo: "/w/abc?tab=agents",
        expiresAt,
      },
    ]);
    expect(result.sealedState).toBe("sealed-state-1");
    expect(result.expiresAt).toEqual(expiresAt);
  });

  it("sends Google the state, nonce and S256 challenge, never the verifier", async () => {
    const { startGoogleSignIn, google } = setup();

    const result = await startGoogleSignIn.execute({ returnTo: "/" });

    expect(google.authorizationRequests).toEqual([
      { state: "opaque-token-1", nonce: "opaque-token-2", codeChallenge: "pkce-challenge-1" },
    ]);
    expect(result.authorizationUrl).toBe(
      "https://accounts.google.test/auth?state=opaque-token-1&nonce=opaque-token-2&code_challenge=pkce-challenge-1",
    );
    expect(JSON.stringify(google.authorizationRequests)).not.toContain("pkce-verifier");
    expect(result.authorizationUrl).not.toContain("pkce-verifier");
  });

  it("uses fresh state, nonce and verifier on every start", async () => {
    const { startGoogleSignIn, sealer } = setup();

    await startGoogleSignIn.execute({ returnTo: "/" });
    await startGoogleSignIn.execute({ returnTo: "/" });

    const [first, second] = sealer.sealedStates;
    expect(first?.state).not.toBe(second?.state);
    expect(first?.nonce).not.toBe(second?.nonce);
    expect(first?.codeVerifier).not.toBe(second?.codeVerifier);
    expect(first?.state).not.toBe(first?.nonce);
  });
});
