import { describe, expect, it } from "vitest";
import { S256PkceGenerator, s256Challenge } from "./s256-pkce-generator.ts";

describe("s256Challenge", () => {
  it("matches the RFC 7636 Appendix B example", () => {
    expect(s256Challenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk")).toBe(
      "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
    );
  });
});

describe("S256PkceGenerator", () => {
  const generator = new S256PkceGenerator();

  it("creates a verifier of unreserved characters, 43 to 128 long", () => {
    expect(generator.create().verifier).toMatch(/^[A-Za-z0-9_-]{43,128}$/);
  });

  it("creates a padding-free challenge that is the S256 of its verifier", () => {
    const { verifier, challenge } = generator.create();
    expect(challenge).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(challenge).toBe(s256Challenge(verifier));
  });

  it("creates a different verifier each time", () => {
    expect(generator.create().verifier).not.toBe(generator.create().verifier);
  });
});
