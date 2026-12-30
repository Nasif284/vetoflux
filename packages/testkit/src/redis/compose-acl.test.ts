import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { DOCKER_COMPOSE_FILE } from "../postgres/repo-paths.ts";
import { buildAclFile } from "./acl-file.ts";

const START_SCRIPT = join(dirname(DOCKER_COMPOSE_FILE), "docker/redis/start-with-acl.sh");

/** Each user's rules, without the password. */
function rulesByUser(text: string): Map<string, string> {
  const lines = [...text.matchAll(/^user (\S+) on (?:>\S+|#\$\(.*?\)) (.+)$/gm)];
  return new Map(lines.map(([, user = "", rules = ""]) => [user, rules]));
}

describe("the local stack's Redis users", () => {
  it("have exactly the rights that tests run with", () => {
    const tested = rulesByUser(
      buildAclFile({
        admin: "a1".repeat(32),
        s4Control: "b2".repeat(32),
        s1Gateway: "d3".repeat(32),
      }),
    );
    const local = rulesByUser(readFileSync(START_SCRIPT, "utf8"));

    expect([...tested.keys()]).toEqual(["default", "s4_control", "s1_gateway"]);
    expect(local).toEqual(tested);
  });
});
