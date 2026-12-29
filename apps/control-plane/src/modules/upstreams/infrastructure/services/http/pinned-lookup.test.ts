import type { LookupAddress, LookupOptions } from "node:dns";
import { describe, expect, it } from "vitest";
import {
  UpstreamSyncFailures,
  type UpstreamSyncFailure,
} from "../../../domain/enums/upstream-sync-failure.enum.ts";
import { createPinnedLookup, type AddressPolicy, type ResolveHost } from "./pinned-lookup.ts";
import { UpstreamRequestError } from "./upstream-request-error.ts";

const PUBLIC_V4: LookupAddress = { address: "93.184.215.14", family: 4 };
const PUBLIC_V6: LookupAddress = { address: "2606:2800:21f:cb07::1", family: 6 };
const PRIVATE_V4: LookupAddress = { address: "10.0.0.1", family: 4 };

const allowNotPrivate: AddressPolicy = (ip) => ip !== PRIVATE_V4.address;

function fakeResolver(addresses: LookupAddress[], error: NodeJS.ErrnoException | null = null) {
  const calls: { hostname: string; options: { all: true } }[] = [];
  const resolveHost: ResolveHost = (hostname, options, callback) => {
    calls.push({ hostname, options });
    callback(error, addresses);
  };
  return { resolveHost, calls };
}

interface ILookupResult {
  error: NodeJS.ErrnoException | null;
  address: string | LookupAddress[] | undefined;
  family: number | undefined;
}

function lookUp(resolveHost: ResolveHost, options: LookupOptions): Promise<ILookupResult> {
  const lookup = createPinnedLookup(resolveHost, allowNotPrivate);
  return new Promise((resolve) => {
    lookup("mcp.test", options, (error, address, family) => {
      resolve({ error, address, family });
    });
  });
}

function expectRefused(result: ILookupResult, failure: UpstreamSyncFailure): void {
  expect(result.error).toBeInstanceOf(UpstreamRequestError);
  expect(result.error).toMatchObject({ failure });
  expect(result.error?.cause).toBeUndefined();
  expect(result.address ?? []).toHaveLength(0);
}

describe("createPinnedLookup", () => {
  it.each([
    { name: "only a private address", addresses: [PRIVATE_V4] },
    { name: "a private address after a public one", addresses: [PUBLIC_V4, PRIVATE_V4] },
    { name: "a private address before a public one", addresses: [PRIVATE_V4, PUBLIC_V4] },
  ])("refuses the host when it resolves to $name", async ({ addresses }) => {
    for (const all of [true, false]) {
      const result = await lookUp(fakeResolver(addresses).resolveHost, { all });

      expectRefused(result, UpstreamSyncFailures.BLOCKED_ADDRESS);
    }
  });

  it("reports unreachable when the host has no address", async () => {
    const result = await lookUp(fakeResolver([]).resolveHost, { all: true });

    expectRefused(result, UpstreamSyncFailures.UNREACHABLE);
  });

  it("reports unreachable, without the cause, when the resolver fails", async () => {
    const failed = Object.assign(new Error("getaddrinfo ENOTFOUND"), { code: "ENOTFOUND" });

    const result = await lookUp(fakeResolver([], failed).resolveHost, { all: true });

    expectRefused(result, UpstreamSyncFailures.UNREACHABLE);
  });

  it("asks the resolver once for every address of the host", async () => {
    const resolver = fakeResolver([PUBLIC_V4]);

    await lookUp(resolver.resolveHost, { all: false });

    expect(resolver.calls).toEqual([{ hostname: "mcp.test", options: { all: true } }]);
  });

  it("hands back exactly the checked list when all addresses are asked for", async () => {
    const result = await lookUp(fakeResolver([PUBLIC_V6, PUBLIC_V4]).resolveHost, { all: true });

    expect(result.error).toBeNull();
    expect(result.address).toEqual([PUBLIC_V6, PUBLIC_V4]);
  });

  it("hands back the first checked address and its family otherwise", async () => {
    const result = await lookUp(fakeResolver([PUBLIC_V6, PUBLIC_V4]).resolveHost, {});

    expect(result).toEqual({ error: null, address: PUBLIC_V6.address, family: 6 });
  });
});
