import { describe, expect, it } from "vitest";
import { FakeMembershipReader } from "./fake-membership-reader.ts";

describe("FakeMembershipReader", () => {
  it("returns null when no role is set", async () => {
    expect(await new FakeMembershipReader().findRole("user-1", "ws-1")).toBeNull();
  });

  it("returns the stored role", async () => {
    const reader = new FakeMembershipReader();
    reader.setRole("user-1", "ws-1", "admin");
    expect(await reader.findRole("user-1", "ws-1")).toBe("admin");
  });

  it("returns an unknown role string exactly as stored", async () => {
    const reader = new FakeMembershipReader();
    reader.setRole("user-1", "ws-1", "superadmin");
    expect(await reader.findRole("user-1", "ws-1")).toBe("superadmin");
  });

  it("is scoped per workspace", async () => {
    const reader = new FakeMembershipReader();
    reader.setRole("user-1", "ws-1", "admin");
    expect(await reader.findRole("user-1", "ws-2")).toBeNull();
  });

  it("is scoped per user", async () => {
    const reader = new FakeMembershipReader();
    reader.setRole("user-1", "ws-1", "admin");
    expect(await reader.findRole("user-2", "ws-1")).toBeNull();
  });

  it("does not mix up ids that join to the same text", async () => {
    const reader = new FakeMembershipReader();
    reader.setRole("a:b", "c", "admin");
    expect(await reader.findRole("a", "b:c")).toBeNull();
  });
});
