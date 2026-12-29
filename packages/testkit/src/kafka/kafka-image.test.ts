import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DOCKER_COMPOSE_FILE } from "../postgres/repo-paths.ts";
import { KAFKA_IMAGE } from "./kafka-image.ts";

describe("KAFKA_IMAGE", () => {
  it("has a tag and a sha256 digest", () => {
    expect(KAFKA_IMAGE).toMatch(/^apache\/kafka:4\.4\.0@sha256:[0-9a-f]{64}$/);
  });

  it("equals the kafka image in docker-compose.yml", () => {
    const compose = readFileSync(DOCKER_COMPOSE_FILE, "utf8");
    const matches = [...compose.matchAll(/^\s*image:\s*(apache\/kafka\S*)\s*$/gm)];

    expect(matches).toHaveLength(1);
    expect(matches[0]?.[1]).toBe(KAFKA_IMAGE);
  });
});
