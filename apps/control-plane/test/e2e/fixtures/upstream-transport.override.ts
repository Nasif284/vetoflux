import { isPublicAddress } from "../../../src/modules/upstreams/domain/services/address-classifier.ts";
import type { IGuardedHttpsTransportDeps } from "../../../src/modules/upstreams/infrastructure/services/http/guarded-https-transport.ts";
import type { ResolveHost } from "../../../src/modules/upstreams/infrastructure/services/http/pinned-lookup.ts";
import {
  UPSTREAM_TRANSPORT_SETTINGS,
  UpstreamsModule,
} from "../../../src/modules/upstreams/upstreams.module.ts";

const LOOPBACK = "127.0.0.1";

export const MCP_HOST = "mcp.test";
export const PRIVATE_HOST = "private.test";
export const PRIVATE_ADDRESS = "10.20.30.40";

const HOSTS: Readonly<Record<string, string>> = {
  [MCP_HOST]: LOOPBACK,
  [PRIVATE_HOST]: PRIVATE_ADDRESS,
};

const resolveHost: ResolveHost = (hostname, _options, callback) => {
  const address = HOSTS[hostname];
  if (address === undefined) {
    process.nextTick(callback, new Error("unknown test host"), []);
    return;
  }
  process.nextTick(callback, null, [{ address, family: 4 }]);
};

const SETTINGS: IGuardedHttpsTransportDeps = {
  resolveHost,
  // Security: the real policy plus the loopback address, where the fake MCP server listens.
  isAllowedAddress: (ip) => ip === LOOPBACK || isPublicAddress(ip),
  limits: { connectMs: 2_000, operationMs: 5_000, maxResponseBytes: 1024 * 1024 },
};

/** Builds an app whose tests and syncs can reach `FakeMcpServer` on `MCP_HOST`. */
export async function withFakeUpstreamNetwork<T>(build: () => Promise<T>): Promise<T> {
  const original = Reflect.getMetadata("providers", UpstreamsModule) as { provide: symbol }[];
  const replaced = original.map((provider) =>
    provider.provide === UPSTREAM_TRANSPORT_SETTINGS
      ? { provide: UPSTREAM_TRANSPORT_SETTINGS, useValue: SETTINGS }
      : provider,
  );
  // createApp has no override for this provider, so the module's own list changes while it builds.
  Reflect.defineMetadata("providers", replaced, UpstreamsModule);
  try {
    return await build();
  } finally {
    Reflect.defineMetadata("providers", original, UpstreamsModule);
  }
}
