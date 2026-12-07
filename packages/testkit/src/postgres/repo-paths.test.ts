import { existsSync, readFileSync, statSync } from "node:fs";
import { isAbsolute } from "node:path";
import { describe, expect, it } from "vitest";
import { DATABASES_INIT_FILE, DOCKER_COMPOSE_FILE, REPO_ROOT } from "./repo-paths.ts";

describe("repo paths", () => {
  it.each([
    ["DOCKER_COMPOSE_FILE", DOCKER_COMPOSE_FILE],
    ["DATABASES_INIT_FILE", DATABASES_INIT_FILE],
  ])("%s is an absolute path to an existing file", (_name, path) => {
    expect(isAbsolute(path)).toBe(true);
    expect(existsSync(path)).toBe(true);
    expect(statSync(path).isFile()).toBe(true);
  });

  it("DATABASES_INIT_FILE is the init file that creates the vf_control database", () => {
    expect(readFileSync(DATABASES_INIT_FILE, "utf8")).toContain("CREATE DATABASE vf_control");
  });

  it("does not depend on the working directory", () => {
    // Paths come from the file location, not process.cwd(), so they hold from any folder.
    expect(existsSync(`${REPO_ROOT}/pnpm-workspace.yaml`)).toBe(true);
    expect(DOCKER_COMPOSE_FILE.startsWith(REPO_ROOT)).toBe(true);
    expect(DATABASES_INIT_FILE.startsWith(REPO_ROOT)).toBe(true);
  });
});
