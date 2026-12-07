import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { POSTGRES_IMAGE, RYUK_IMAGE } from "./postgres-image.ts";
import { DOCKER_COMPOSE_FILE } from "./repo-paths.ts";

describe("POSTGRES_IMAGE", () => {
  it("has a tag and a sha256 digest", () => {
    expect(POSTGRES_IMAGE).toMatch(/^postgres:[0-9A-Za-z._-]+@sha256:[0-9a-f]{64}$/);
  });

  it("equals the postgres image in docker-compose.yml", () => {
    const compose = readFileSync(DOCKER_COMPOSE_FILE, "utf8");
    const matches = [...compose.matchAll(/^\s*image:\s*(postgres:\S+)\s*$/gm)];

    // Exactly one Postgres image, so the TS copy cannot drift from a second, different one.
    expect(matches).toHaveLength(1);
    expect(matches[0]?.[1]).toBe(POSTGRES_IMAGE);
  });
});

describe("RYUK_IMAGE", () => {
  it("has a tag and a sha256 digest", () => {
    expect(RYUK_IMAGE).toMatch(/^testcontainers\/ryuk:[0-9A-Za-z._-]+@sha256:[0-9a-f]{64}$/);
  });
});
