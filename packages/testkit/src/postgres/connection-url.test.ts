import { describe, expect, it } from "vitest";
import { buildConnectionUrl } from "./connection-url.ts";

const baseParts = {
  host: "127.0.0.1",
  port: 54_329,
  database: "vf_control",
  user: "s4_app",
  password: "secret",
};

describe("buildConnectionUrl", () => {
  it("round-trips a password with reserved characters", () => {
    const password = "p@ss:w/rd?#%";

    const result = buildConnectionUrl({ ...baseParts, password });
    const url = new URL(result);

    expect(url.protocol).toBe("postgresql:");
    expect(url.hostname).toBe("127.0.0.1");
    expect(url.port).toBe("54329");
    expect(url.pathname).toBe("/vf_control");
    expect(url.username).toBe("s4_app");
    expect(decodeURIComponent(url.password)).toBe(password);
    // Reserved characters must be encoded, never pasted raw into the URL.
    expect(result).not.toContain(password);
  });

  it("round-trips a user with a special character", () => {
    const user = "app@team:x/y";

    const url = new URL(buildConnectionUrl({ ...baseParts, user }));

    expect(decodeURIComponent(url.username)).toBe(user);
    expect(url.hostname).toBe("127.0.0.1");
    expect(url.pathname).toBe("/vf_control");
  });

  it.each([
    ["password", { password: "" }],
    ["user", { user: "" }],
    ["database", { database: "" }],
    ["host", { host: "" }],
  ])("throws on an empty %s", (_name, override) => {
    expect(() => buildConnectionUrl({ ...baseParts, ...override })).toThrow();
  });
});
