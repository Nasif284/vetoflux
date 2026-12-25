import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DOCKER_COMPOSE_FILE } from "../postgres/repo-paths.ts";
import { REDIS_IMAGE } from "./redis-image.ts";

describe("REDIS_IMAGE", () => {
  it("has a tag and a sha256 digest", () => {
    expect(REDIS_IMAGE).toMatch(/^redis:[0-9A-Za-z._-]+@sha256:[0-9a-f]{64}$/);
  });

  it("equals the redis image in docker-compose.yml", () => {
    const compose = readFileSync(DOCKER_COMPOSE_FILE, "utf8");
    const matches = [...compose.matchAll(/^\s*image:\s*(redis:\S+)\s*$/gm)];

    expect(matches).toHaveLength(1);
    expect(matches[0]?.[1]).toBe(REDIS_IMAGE);
  });
});
