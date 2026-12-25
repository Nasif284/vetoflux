import { describe, expect, it } from "vitest";
import { buildAclFile } from "./acl-file.ts";

const ADMIN = "a1".repeat(32);
const S4_CONTROL = "b2".repeat(32);

const INVALID_PASSWORDS: [string, string][] = [
  ["empty", ""],
  ["63 characters", "c".repeat(63)],
  ["65 characters", "c".repeat(65)],
  ["upper-case hex", "C".repeat(64)],
  ["not hex", "g".repeat(64)],
  ["containing a space", `${"c".repeat(64)} ~*`],
  ["ending in a newline", `${"c".repeat(64)}\n`],
  ["adding a second ACL line", `${"c".repeat(64)}\nuser intruder on nopass ~* +@all`],
];

function errorFrom(passwords: { admin: string; s4Control: string }): Error {
  try {
    buildAclFile(passwords);
  } catch (error) {
    if (error instanceof Error) {
      return error;
    }
  }
  throw new Error("expected buildAclFile to throw an Error");
}

describe("buildAclFile", () => {
  it("writes exactly the default and s4_control users, newline-terminated", () => {
    const file = buildAclFile({ admin: ADMIN, s4Control: S4_CONTROL });

    expect(file).toBe(
      `user default on >${ADMIN} ~* &* +@all\n` +
        `user s4_control on >${S4_CONTROL} resetchannels -@all ~cfg:* &cfg:v1:changed ` +
        "+set +hset +hget +hmget +exists +del +expire +persist +evalsha +script|load +publish +ping\n",
    );
  });

  it.each(INVALID_PASSWORDS)("refuses an admin password that is %s", (_case, password) => {
    const error = errorFrom({ admin: password, s4Control: S4_CONTROL });

    expect(error.message).not.toContain(S4_CONTROL);
    if (password !== "") {
      expect(error.message).not.toContain(password.slice(0, 63));
    }
  });

  it.each(INVALID_PASSWORDS)("refuses an s4_control password that is %s", (_case, password) => {
    const error = errorFrom({ admin: ADMIN, s4Control: password });

    expect(error.message).not.toContain(ADMIN);
    if (password !== "") {
      expect(error.message).not.toContain(password.slice(0, 63));
    }
  });
});
