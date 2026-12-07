import { Reflector } from "@nestjs/core";
import { describe, expect, it } from "vitest";
import { IS_PUBLIC_KEY, Public } from "./public.decorator.ts";

class Fixture {
  @Public()
  open(): void {}

  closed(): void {}
}

// The target type Reflector.get accepts for a handler.
type Handler = Parameters<Reflector["get"]>[1];

function methodOf(name: string): Handler {
  const method: unknown = Object.getOwnPropertyDescriptor(Fixture.prototype, name)?.value;
  if (typeof method !== "function") {
    throw new Error(`no method ${name}`);
  }
  return method;
}

describe("Public", () => {
  it("marks a decorated method with IS_PUBLIC_KEY = true", () => {
    expect(new Reflector().get(IS_PUBLIC_KEY, methodOf("open"))).toBe(true);
  });

  it("leaves an undecorated method without the marker", () => {
    expect(new Reflector().get(IS_PUBLIC_KEY, methodOf("closed"))).toBeUndefined();
  });
});
