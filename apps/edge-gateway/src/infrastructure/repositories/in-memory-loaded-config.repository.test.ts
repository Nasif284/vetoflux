import { describe, expect, it } from "vitest";
import { aWorkspaceConfig } from "../../../test/builders/workspace-config.builder.ts";
import type { ILoadedConfig } from "../../application/ports/repositories/loaded-config.repository.port.ts";
import { WorkspaceId } from "../../domain/value-objects/workspace-id.value-object.ts";
import { InMemoryLoadedConfigRepository } from "./in-memory-loaded-config.repository.ts";

const CAPACITY = 200;

function workspace(index: number): WorkspaceId {
  return WorkspaceId.create(`11111111-1111-4111-8111-${String(index).padStart(12, "0")}`);
}

function aLoadedConfig(index: number, bundleHash = "hash-1"): ILoadedConfig {
  return {
    config: aWorkspaceConfig({ workspaceId: workspace(index) }),
    bundleHash,
    confirmedAt: new Date("2030-01-01T00:00:00Z"),
    newerFailedSince: null,
  };
}

function aFullRepository(): InMemoryLoadedConfigRepository {
  const repository = new InMemoryLoadedConfigRepository();
  for (let index = 0; index < CAPACITY; index += 1) {
    repository.save(aLoadedConfig(index));
  }
  return repository;
}

function heldIds(repository: InMemoryLoadedConfigRepository): string[] {
  return repository
    .workspaceIds()
    .map((id) => id.value)
    .sort();
}

function ids(from: number, to: number): string[] {
  return Array.from({ length: to - from }, (_, offset) => workspace(from + offset).value);
}

describe("InMemoryLoadedConfigRepository", () => {
  it("gives null for a workspace it does not hold, also when it holds another one", () => {
    const repository = new InMemoryLoadedConfigRepository();
    repository.save(aLoadedConfig(1));

    expect(repository.find(workspace(2))).toBeNull();
    expect(repository.peek(workspace(2))).toBeNull();
  });

  it("gives each workspace its own config and lists what it holds", () => {
    const repository = new InMemoryLoadedConfigRepository();
    const first = aLoadedConfig(1);
    const second = aLoadedConfig(2);
    repository.save(first);
    repository.save(second);

    expect(repository.find(workspace(1))).toBe(first);
    expect(repository.peek(workspace(2))).toBe(second);
    expect(heldIds(repository)).toEqual(ids(1, 3));
  });

  it("keeps at most 200 workspaces and drops the least recently used one", () => {
    const repository = aFullRepository();

    repository.save(aLoadedConfig(CAPACITY));

    expect(repository.peek(workspace(0))).toBeNull();
    expect(heldIds(repository)).toEqual(ids(1, CAPACITY + 1));
  });

  it("counts find as a use", () => {
    const repository = aFullRepository();

    repository.find(workspace(0));
    repository.save(aLoadedConfig(CAPACITY));

    expect(repository.peek(workspace(0))).not.toBeNull();
    expect(repository.peek(workspace(1))).toBeNull();
  });

  it("does not count peek as a use", () => {
    const repository = aFullRepository();

    repository.peek(workspace(0));
    repository.save(aLoadedConfig(CAPACITY));

    expect(repository.peek(workspace(0))).toBeNull();
    expect(repository.peek(workspace(1))).not.toBeNull();
  });

  it("does not count listing the workspace ids as a use", () => {
    const repository = aFullRepository();

    repository.workspaceIds();
    repository.save(aLoadedConfig(CAPACITY));

    expect(repository.peek(workspace(0))).toBeNull();
    expect(repository.peek(workspace(1))).not.toBeNull();
  });

  it("replaces a held workspace without dropping any other", () => {
    const repository = aFullRepository();
    const newer = aLoadedConfig(100, "hash-2");

    repository.save(newer);

    expect(repository.peek(workspace(100))).toBe(newer);
    expect(heldIds(repository)).toEqual(ids(0, CAPACITY));
  });

  it("does not count saving a held workspace as a use, so an idle one still ages out", () => {
    const repository = aFullRepository();

    repository.save(aLoadedConfig(0, "hash-2"));
    repository.save(aLoadedConfig(CAPACITY));

    expect(repository.peek(workspace(0))).toBeNull();
    expect(repository.peek(workspace(1))).not.toBeNull();
  });
});
