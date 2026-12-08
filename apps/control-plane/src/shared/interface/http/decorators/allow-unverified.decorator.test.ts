import { Reflector } from "@nestjs/core";
import { describe, expect, it } from "vitest";
import { ALLOW_UNVERIFIED_KEY, AllowUnverified } from "./allow-unverified.decorator.ts";

class Fixture {
  @AllowUnverified()
  allowed(): void {}

  gated(): void {}
}

@AllowUnverified()
class AllowedClassFixture {}

// The target type Reflector.get accepts for a handler.
type Handler = Parameters<Reflector["get"]>[1];

function methodOf(name: string): Handler {
  const method: unknown = Object.getOwnPropertyDescriptor(Fixture.prototype, name)?.value;
  if (typeof method !== "function") {
    throw new Error(`no method ${name}`);
  }
  return method;
}

describe("AllowUnverified", () => {
  it("uses the metadata key vetoflux:allowUnverified", () => {
    expect(ALLOW_UNVERIFIED_KEY).toBe("vetoflux:allowUnverified");
  });

  it("marks a decorated method with ALLOW_UNVERIFIED_KEY = true", () => {
    expect(new Reflector().get(ALLOW_UNVERIFIED_KEY, methodOf("allowed"))).toBe(true);
  });

  it("marks a decorated class with ALLOW_UNVERIFIED_KEY = true", () => {
    expect(new Reflector().get(ALLOW_UNVERIFIED_KEY, AllowedClassFixture)).toBe(true);
  });

  it("leaves an undecorated method without the marker", () => {
    expect(new Reflector().get(ALLOW_UNVERIFIED_KEY, methodOf("gated"))).toBeUndefined();
  });
});
