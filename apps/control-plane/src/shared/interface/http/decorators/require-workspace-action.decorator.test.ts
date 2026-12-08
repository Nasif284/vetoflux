import { Reflector } from "@nestjs/core";
import { describe, expect, it } from "vitest";
import {
  RequireWorkspaceAction,
  WORKSPACE_ACTION_KEY,
} from "./require-workspace-action.decorator.ts";

class Fixture {
  @RequireWorkspaceAction("read")
  guarded(): void {}

  plain(): void {}
}

@RequireWorkspaceAction("manage_agents")
class GuardedClass {}

// The target type Reflector.get accepts for a handler.
type Handler = Parameters<Reflector["get"]>[1];

function methodOf(name: string): Handler {
  const method: unknown = Object.getOwnPropertyDescriptor(Fixture.prototype, name)?.value;
  if (typeof method !== "function") {
    throw new Error(`no method ${name}`);
  }
  return method;
}

describe("RequireWorkspaceAction", () => {
  it("uses the documented metadata key", () => {
    expect(WORKSPACE_ACTION_KEY).toBe("vetoflux:workspaceAction");
  });

  it("stores the action on a decorated method", () => {
    expect(new Reflector().get(WORKSPACE_ACTION_KEY, methodOf("guarded"))).toBe("read");
  });

  it("leaves an undecorated method without an action", () => {
    expect(new Reflector().get(WORKSPACE_ACTION_KEY, methodOf("plain"))).toBeUndefined();
  });

  it("stores the action on a class", () => {
    expect(new Reflector().get(WORKSPACE_ACTION_KEY, GuardedClass)).toBe("manage_agents");
  });
});
